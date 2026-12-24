"""Discover usable llama.cpp devices and budget layers for one GPU at a time."""

import ctypes
import os
from dataclasses import dataclass
from functools import lru_cache
from threading import Lock


GIB = 1024**3
GPU_RESERVE = 768 * 1024**2
SHARED_MEMORY_RESERVE = GPU_RESERVE + GIB
# GGUF block count and key/value width per block (KV heads x head dimension).
MODEL_LAYOUTS = {
    "qwen2.5": (28, 4 * 128),
    "llama3.1": (32, 8 * 128),
    "gemma2": (42, 8 * 256),
}
_probe_lock = Lock()


class _MemoryStatus(ctypes.Structure):
    _fields_ = [
        ("length", ctypes.c_uint32), ("load", ctypes.c_uint32),
        ("physical", ctypes.c_uint64), ("available", ctypes.c_uint64),
        ("commit", ctypes.c_uint64), ("available_commit", ctypes.c_uint64),
        ("virtual", ctypes.c_uint64), ("available_virtual", ctypes.c_uint64),
        ("extended", ctypes.c_uint64),
    ]


def _shared_budget(driver_free):
    # On Windows the Vulkan heap can exceed both available RAM and the commit limit.
    if os.name != "nt":
        return driver_free
    status = _MemoryStatus()
    status.length = ctypes.sizeof(status)
    if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(status)):
        return 0
    return min(driver_free, status.available, status.available_commit)


@dataclass(frozen=True)
class Device:
    name: str
    free: int
    total: int
    shared: bool = False


@lru_cache(maxsize=1)
def _device_readers():
    """Cache registry handles, never free memory. No model is opened here."""
    from llama_cpp import llama_cpp
    from llama_cpp._ctypes_extensions import load_shared_library

    llama_cpp.llama_backend_init()
    if not llama_cpp.llama_supports_gpu_offload():
        return ()

    registry = load_shared_library("ggml", llama_cpp._base_path)
    base = load_shared_library("ggml-base", llama_cpp._base_path)
    registry.ggml_backend_dev_count.argtypes = []
    registry.ggml_backend_dev_count.restype = ctypes.c_size_t
    registry.ggml_backend_dev_get.argtypes = [ctypes.c_size_t]
    registry.ggml_backend_dev_get.restype = ctypes.c_void_p
    base.ggml_backend_dev_type.argtypes = [ctypes.c_void_p]
    base.ggml_backend_dev_type.restype = ctypes.c_int
    base.ggml_backend_dev_description.argtypes = [ctypes.c_void_p]
    base.ggml_backend_dev_description.restype = ctypes.c_char_p
    base.ggml_backend_dev_memory.argtypes = [
        ctypes.c_void_p, ctypes.POINTER(ctypes.c_size_t), ctypes.POINTER(ctypes.c_size_t)
    ]
    base.ggml_backend_dev_memory.restype = None

    dedicated, integrated = [], []
    for index in range(registry.ggml_backend_dev_count()):
        handle = registry.ggml_backend_dev_get(index)
        if not handle:
            continue
        kind = base.ggml_backend_dev_type(handle)
        if kind not in (1, 2):  # GGML_BACKEND_DEVICE_TYPE_GPU, IGPU
            continue
        name = base.ggml_backend_dev_description(handle) or b"GPU"
        entry = (name.decode("utf-8", errors="replace"), handle, base.ggml_backend_dev_memory, kind == 2)
        (integrated if kind == 2 else dedicated).append(entry)
    # llama.cpp indexes GPUs separately from CPUs and uses iGPUs only without a discrete GPU.
    return tuple(dedicated or integrated)


def _probe_devices():
    try:
        with _probe_lock:
            devices = []
            for name, handle, read_memory, shared in _device_readers():
                free, total = ctypes.c_size_t(), ctypes.c_size_t()
                read_memory(handle, ctypes.byref(free), ctypes.byref(total))
                available = min(free.value, total.value)
                if shared:
                    available = _shared_budget(available)
                devices.append(Device(name, available, total.value, shared))
            return devices
    except (AttributeError, ImportError, OSError, RuntimeError, ValueError, ctypes.ArgumentError):
        return None


def _layer_limit():
    value = os.getenv("QWQ_LLM_GPU_LAYERS", "").strip().lower()
    if value in ("", "auto"):
        return None
    try:
        limit = int(value)
        return limit if limit >= -1 else 0
    except ValueError:
        return 0


def list_offload_devices(model_sizes, context_size):
    """Report the selected GPU and the layer counts used by the loader."""
    limit = _layer_limit()
    if limit == 0:
        return []
    devices = _probe_devices()
    if not devices:
        return devices

    index, device = max(enumerate(devices), key=lambda pair: pair[1].free)
    reserve = SHARED_MEMORY_RESERVE if device.shared else GPU_RESERVE
    budget = max(0, device.free - reserve)
    plans = {}
    for model, size in model_sizes.items():
        blocks, kv_width = MODEL_LAYOUTS[model]
        layers = blocks + 1  # llama.cpp also counts the output layer.
        # FP16 keys and values, plus room for compute buffers and the display.
        memory = size + blocks * context_size * kv_width * 2 * 2
        count = min(layers, budget * layers // memory)
        if limit is not None and limit > 0:
            count = min(count, limit)
        plans[model] = {"layers": count, "total_layers": layers}
    return [{
        "index": index,
        "name": device.name,
        "shared": device.shared,
        "free_vram_gib": None if device.shared else round(device.free / GIB, 2),
        "total_vram_gib": None if device.shared else round(device.total / GIB, 2),
        "offload": plans,
    }]
