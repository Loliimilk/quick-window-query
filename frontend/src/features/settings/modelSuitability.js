import { localLlmModels } from './modelCatalog.js'

const SYSTEM_MEMORY_RESERVE_GIB = 4
const MODEL_RUNTIME_MEMORY_GIB = 2.5
const SCORE_WEIGHTS = { ram: 0.5, gpu: 0.35, cpu: 0.15, cpuOnlyRam: 0.7, cpuOnlyCpu: 0.3 }
const SUITABILITY_SCORE = { ideal: 80, borderline: 70 }
const CPU_REFERENCE_CLOCK_MHZ = 3500
const CPU_SMT_THREAD_WEIGHT = 0.5

export function getModelFits(hardware) {
  const ram = Number(hardware?.total_ram_gib)
  if (!Number.isFinite(ram) || ram <= 0) return []
  const threads = Number(hardware.cpu_threads)
  const cores = Number(hardware.cpu_cores)
  const maxClockMHz = Number(hardware.cpu_max_clock_mhz)
  const gpu = hardware.accelerated_gpus?.[0]
  const availableRam = Math.max(0, ram - SYSTEM_MEMORY_RESERVE_GIB)
  const cpuKnown = Number.isFinite(threads) && threads > 0
  const physicalCores = Number.isFinite(cores) && cores > 0
    ? Math.min(threads, cores) : threads
  // Count physical cores fully and SMT siblings partially; use the reported
  // maximum clock to distinguish CPUs that have the same logical thread count.
  const effectiveCpuCapacity = cpuKnown
    ? (physicalCores + Math.max(0, threads - physicalCores) * CPU_SMT_THREAD_WEIGHT)
      * (Number.isFinite(maxClockMHz) && maxClockMHz > 0 ? maxClockMHz / CPU_REFERENCE_CLOCK_MHZ : 1)
    : 0

  return localLlmModels.map(model => {
    const workingMemory = model.minMemoryGiB + MODEL_RUNTIME_MEMORY_GIB
    const cpuMemoryMargin = availableRam - workingMemory
    const cpuSpeedRatio = cpuKnown ? effectiveCpuCapacity / model.cpuCapacity : 0
    const cpuRamHeadroom = Math.max(0, cpuMemoryMargin) / ram
    const ramScore = Math.min(1, cpuRamHeadroom / 0.4)
    const cpuScore = Math.min(1, cpuSpeedRatio)
    const cpuOnlyScore = (ramScore * SCORE_WEIGHTS.cpuOnlyRam + cpuScore * SCORE_WEIGHTS.cpuOnlyCpu) * 100

    // Only the layers assigned to dedicated VRAM reduce system memory pressure.
    const plan = gpu?.offload?.[model.value]
    const gpuOffload = !gpu?.shared && plan?.total_layers > 0 && plan.layers > 0
      ? Math.min(1, plan.layers / plan.total_layers) : 0
    const ramNeeded = Math.max(1.5, workingMemory * (1 - gpuOffload))
    const gpuRamHeadroom = Math.max(0, availableRam - ramNeeded) / ram
    const gpuRamScore = Math.min(1, gpuRamHeadroom / 0.25)
    const gpuScore = gpuOffload > 0 && availableRam >= ramNeeded
      ? (gpuRamScore * SCORE_WEIGHTS.ram + gpuOffload * SCORE_WEIGHTS.gpu + cpuScore * SCORE_WEIGHTS.cpu) * 100
      : 0
    const score = Math.max(cpuMemoryMargin >= 0 ? cpuOnlyScore : 0, gpuScore)
    const fit = score >= SUITABILITY_SCORE.ideal ? 'ideal'
      : score >= SUITABILITY_SCORE.borderline ? 'borderline' : 'insufficient'
    const coverage = score / SUITABILITY_SCORE.ideal

    return {
      ...model,
      fit,
      coverage,
      cpu: !cpuKnown ? 'unknown' : cpuSpeedRatio >= 1 ? 'enough' : cpuSpeedRatio >= 0.6 ? 'tight' : 'low',
      gpu: hardware.accelerated_gpus == null ? 'unverified'
        : !gpu ? 'noAcceleration'
        : !plan ? 'unverified'
        : gpu.shared ? (plan.layers > 0 ? 'shared' : 'noAcceleration')
        : gpuOffload === 1 ? 'enough'
        : gpuOffload > 0 ? 'partial' : 'low',
      ram: availableRam >= ramNeeded + 2 ? 'enough'
        : availableRam >= ramNeeded ? 'tight' : 'low',
    }
  })
}
