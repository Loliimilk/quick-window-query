// Q4_K_M file sizes; runtime estimate covers context and inference buffers.
export const localLlmModels = [
  { value: 'qwen2.5', label: 'Qwen 2.5', tier: 'simple', size: '7B', minMemoryGiB: 4.68, cpuCapacity: 8, rank: 1 },
  { value: 'llama3.1', label: 'Llama 3.1', tier: 'medium', size: '8B', minMemoryGiB: 4.92, cpuCapacity: 10, rank: 2 },
  { value: 'gemma2', label: 'Gemma 2', tier: 'advanced', size: '9B', minMemoryGiB: 5.76, cpuCapacity: 12, rank: 3 }
]

export function modelDisplayName(model, t) {
  return model.tier ? t(`pages.settings.hardware.modelTiers.${model.tier}`) : model.label
}
