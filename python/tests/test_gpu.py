import ctypes
import os
import unittest
from unittest.mock import Mock, patch

from python.llm_service import gpu, llm_server as service


class GPUPlanTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(os.environ, {"QWQ_LLM_GPU_LAYERS": ""}))
        self.devices = self.enterContext(patch.object(gpu, "_probe_devices"))
        self.devices.return_value = [gpu.Device("AMD", 8 * gpu.GIB, 12 * gpu.GIB)]
        self.runtime = Mock(LLAMA_SPLIT_MODE_NONE=0)

    def load(self, context=4096, job=None):
        service._load_model(self.runtime, "qwen2.5", "test.gguf", context, job)
        return self.runtime.Llama.call_args.kwargs

    def test_inventory_and_loader_use_same_device_and_layer_counts(self):
        self.devices.return_value.insert(0, gpu.Device("Busy GPU", gpu.GIB, 24 * gpu.GIB))
        plan = service.list_models()["accelerated_gpus"][0]
        self.assertEqual((plan["index"], plan["name"]), (1, "AMD"))
        for model, count in [("qwen2.5", 29), ("llama3.1", 33), ("gemma2", 43)]:
            service._load_model(self.runtime, model, "test.gguf", 4096, None)
            opts = self.runtime.Llama.call_args.kwargs
            self.assertEqual(opts["main_gpu"], 1)
            self.assertEqual(opts["split_mode"], 0)
            self.assertEqual(opts["n_gpu_layers"], plan["offload"][model]["layers"])
            self.assertEqual(opts["n_gpu_layers"], count)

    def test_partial_offload_accounts_for_context_and_rechecks_before_load(self):
        device = gpu.Device("GPU", 4 * gpu.GIB, 12 * gpu.GIB)
        self.devices.return_value = [device]
        plan = service.list_models()["accelerated_gpus"][0]["offload"]["qwen2.5"]
        layers = self.load()["n_gpu_layers"]
        self.assertEqual(layers, plan["layers"])
        self.assertTrue(0 < layers < plan["total_layers"])
        self.assertLess(self.load(8192)["n_gpu_layers"], layers)
        self.devices.return_value = [gpu.Device("GPU", 0, device.total)]
        self.assertEqual(self.load()["n_gpu_layers"], 0)

    def test_disabled_invalid_and_manual_limits(self):
        for value in ("0", "bad", "-2"):
            os.environ["QWQ_LLM_GPU_LAYERS"] = value
            self.assertEqual(service.list_models()["accelerated_gpus"], [])
            self.assertEqual(self.load()["n_gpu_layers"], 0)
        self.devices.assert_not_called()
        for value, expected in [("7", 7), ("-1", 29), ("auto", 29)]:
            os.environ["QWQ_LLM_GPU_LAYERS"] = value
            self.assertEqual(self.load()["n_gpu_layers"], expected)
        self.devices.return_value = []
        self.assertEqual(self.load()["n_gpu_layers"], 0)

    def test_integrated_gpu_does_not_claim_dedicated_memory(self):
        self.devices.return_value = [gpu.Device("Integrated", 4 * gpu.GIB, 8 * gpu.GIB, shared=True)]
        plan = service.list_models()["accelerated_gpus"][0]
        self.assertTrue(plan["shared"])
        self.assertIsNone(plan["total_vram_gib"])
        self.assertTrue(0 < self.load()["n_gpu_layers"] < 29)
        self.devices.return_value = [gpu.Device("Integrated", gpu.GIB, 8 * gpu.GIB, shared=True)]
        self.assertEqual(self.load()["n_gpu_layers"], 0)

    def test_initialization_failure_retries_once_on_cpu(self):
        self.runtime.Llama.side_effect = [RuntimeError("GPU unavailable"), Mock()]
        with self.assertLogs(service.logger, level="WARNING"):
            opts = self.load()
        self.assertEqual(self.runtime.Llama.call_count, 2)
        self.assertEqual(opts["n_gpu_layers"], 0)
        self.assertFalse(opts["offload_kqv"])
        self.assertFalse(opts["op_offload"])

    def test_cancelled_load_does_not_retry_on_cpu(self):
        job = Mock()
        job.check.side_effect = [None, service.HTTPException(409)]
        self.runtime.Llama.side_effect = MemoryError()
        with self.assertRaises(service.HTTPException):
            self.load(job=job)
        self.runtime.Llama.assert_called_once()


class RegistryTests(unittest.TestCase):
    def test_free_memory_is_not_cached(self):
        free_bytes = iter([8 * gpu.GIB, gpu.GIB])

        def read_memory(_handle, free, total):
            ctypes.cast(free, ctypes.POINTER(ctypes.c_size_t))[0] = next(free_bytes)
            ctypes.cast(total, ctypes.POINTER(ctypes.c_size_t))[0] = 8 * gpu.GIB

        with patch.object(gpu, "_device_readers", return_value=[("GPU", 1, read_memory, False)]):
            self.assertEqual(gpu._probe_devices()[0].free, 8 * gpu.GIB)
            self.assertEqual(gpu._probe_devices()[0].free, gpu.GIB)

    def test_missing_native_api_does_not_break_inventory(self):
        with patch.dict(os.environ, {"QWQ_LLM_GPU_LAYERS": "auto"}), patch.object(
            gpu, "_device_readers", side_effect=AttributeError("missing function"),
        ):
            inventory = service.list_models()
            self.assertIsNone(inventory["accelerated_gpus"])
            self.assertEqual(len(inventory["models"]), 3)
