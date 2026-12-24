import { localLlmModels } from './modelCatalog.js'

const SYSTEM_MEMORY_RESERVE_GIB = 4
const MODEL_RUNTIME_MEMORY_GIB = 2.5
const GPU_RUNTIME_MEMORY_GIB = 0.75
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
  const acceleratedGPUs = hardware.accelerated_gpus ?? []
  const gpuMemory = Math.max(0, ...acceleratedGPUs
    .map(gpu => Number(gpu?.free_vram_gib ?? gpu?.total_vram_gib))
    .filter(Number.isFinite))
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

    // Keep an OS/app reserve in system RAM. Any model memory beyond VRAM is
    // treated as CPU-offloaded memory, which can run but is usually slower.
    const gpuMemoryNeed = workingMemory + GPU_RUNTIME_MEMORY_GIB
    const gpuOffload = gpuMemory > 0 ? Math.min(1, gpuMemory / gpuMemoryNeed) : 0
    const hybridMemoryNeed = workingMemory - Math.min(gpuMemory, gpuMemoryNeed)
    const gpuMemoryMargin = availableRam - Math.max(1.5, hybridMemoryNeed)
    const gpuRamHeadroom = Math.max(0, gpuMemoryMargin) / ram
    const gpuRamScore = Math.min(1, gpuRamHeadroom / 0.25)
    const gpuScore = gpuMemory > 0 && gpuMemoryMargin >= 0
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
      gpu: gpuMemory >= gpuMemoryNeed + 1 ? 'enough'
        : gpuOffload >= 0.7 ? 'tight'
        : gpuMemory > 0 ? 'low'
        : acceleratedGPUs.length > 0 ? 'shared'
        : hardware.accelerated_gpus == null ? 'unverified' : 'noAcceleration',
      ram: availableRam >= workingMemory + 2 ? 'enough'
        : availableRam >= workingMemory ? 'tight' : 'low',
    }
  })
}
