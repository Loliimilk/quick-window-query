"""Cancellable GGUF transfers and disk reservations for the local model directory."""

import asyncio
import errno
import logging
import shutil
import ssl
from dataclasses import dataclass
from pathlib import Path
from tempfile import NamedTemporaryFile
from threading import Lock

import httpx
from fastapi import HTTPException


logger = logging.getLogger(__name__)
SPACE_RESERVE = 512 * 1024**2
CHUNK_SIZE = 256 * 1024
SPACE_CHECK_INTERVAL = 16 * 1024**2


@dataclass
class DownloadJob:
    total: int
    written: int = 0
    status: str | None = "downloading"
    error_status: int | None = None
    task: asyncio.Task | None = None
    partial: Path | None = None

    @property
    def remaining(self):
        return max(0, self.total - self.written) + SPACE_RESERVE if self.task else 0


class DownloadManager:
    def __init__(self, directory, files, sources, expected_bytes, file_locks):
        self.directory = directory
        self.files = files
        self.sources = sources
        self.expected_bytes = expected_bytes
        self.file_locks = file_locks
        self.jobs = {}
        self.lock = Lock()

    def cleanup(self):
        with self.lock:
            active = {job.partial for job in self.jobs.values() if job.task}
            for path in self.directory.glob("qwq-model-*.part"):
                if path not in active:
                    self._remove_partial(path)

    @staticmethod
    def _remove_partial(path):
        try:
            path.unlink(missing_ok=True)
        except OSError as error:
            logger.warning("Could not remove temporary model file %s: %s", path.name, error)

    async def shutdown(self):
        with self.lock:
            tasks = [self._cancel(job) for job in self.jobs.values() if job.task]
        await asyncio.gather(*tasks, return_exceptions=True)

    def _free_bytes(self):
        path = self.directory if self.directory.exists() else self.directory.parent
        free = shutil.disk_usage(path).free
        return free - sum(job.remaining for job in self.jobs.values())

    def inventory(self):
        with self.lock:
            models = []
            for name, filename in self.files.items():
                job = self.jobs.get(name)
                models.append({
                    "id": name,
                    "available": (self.directory / filename).is_file(),
                    "job": job.status if job else None,
                    "progress": min(100, job.written * 100 / job.total) if job and job.task else None,
                    "error_status": job.error_status if job else None,
                })
            free = self._free_bytes()
        return {
            "models": models,
            "default_model": next((m["id"] for m in models if m["available"]), None),
            "free_bytes": max(0, free),
            "storage_drive": self.directory.drive,
            "required_bytes": {name: size + SPACE_RESERVE for name, size in self.expected_bytes.items()},
        }

    async def manage(self, model, action):
        destination = self.directory / self.files[model]
        with self.lock:
            job = self.jobs.get(model)
            if action == "cancel":
                if not job or not job.task or job.task.done():
                    raise HTTPException(409, "No model download is running.")
                task = self._cancel(job)
            elif job and job.task:
                raise HTTPException(409, "Model download is already running.")
            elif action == "download":
                if not destination.is_file():
                    self.directory.mkdir(parents=True, exist_ok=True)
                    size = self.expected_bytes[model]
                    if self._free_bytes() < size + SPACE_RESERVE:
                        raise HTTPException(507, "Not enough free disk space for the model download.")
                    job = DownloadJob(size)
                    task = asyncio.create_task(self._download(model, destination, job))
                    job.task = task
                    self.jobs[model] = job
                    # A task cancelled before its first instruction never enters its finally block.
                    task.add_done_callback(lambda done: self._finished(job, done))
                return
            elif action == "delete":
                file_lock = self.file_locks[model]
                if not file_lock.acquire(blocking=False):
                    raise HTTPException(409, "Model in use. Try again after translation finishes.")
                try:
                    destination.unlink(missing_ok=True)
                except OSError as error:
                    raise HTTPException(409, "Could not delete the model file.") from error
                finally:
                    file_lock.release()
                self.jobs.pop(model, None)
                return
            else:
                raise HTTPException(400, "Invalid model action.")
        await asyncio.shield(asyncio.gather(task, return_exceptions=True))

    @staticmethod
    def _cancel(job):
        if job.status != "cancelling":
            job.status = "cancelling"
            job.task.cancel()
        return job.task

    def _finished(self, job, task):
        with self.lock:
            job.task = None
            if task.cancelled():
                job.status = "cancelled"
            elif error := task.exception():
                job.status = "failed"
                if isinstance(error, httpx.HTTPError) and not job.written:
                    job.error_status = 503
                elif isinstance(error, ValueError) and not job.written:
                    job.error_status = 502
                elif isinstance(error, OSError) and error.errno == errno.ENOSPC:
                    job.error_status = 507
                logger.warning("Model download failed (%s)", type(error).__name__)
            else:
                job.status = None

    def _reserve(self, job, total):
        with self.lock:
            available = self._free_bytes() + job.remaining
            if available < total - job.written + SPACE_RESERVE:
                raise OSError(errno.ENOSPC, "Not enough free disk space")
            job.total = total

    async def _download(self, model, destination, job):
        name = self.sources[model]
        url = f"https://huggingface.co/bartowski/{name}-GGUF/resolve/main/{name}-Q4_K_M.gguf"
        context = await asyncio.to_thread(ssl.create_default_context)
        try:
            async with httpx.AsyncClient(verify=context, follow_redirects=True, timeout=30) as client:
                # Check the final GET headers before writing, without a separate blocking HEAD.
                async with client.stream("GET", url, headers={"Accept-Encoding": "identity"}) as response:
                    response.raise_for_status()
                    if response.status_code != 200:
                        raise ValueError("Unexpected response status")
                    await self._receive(model, job, response)
            if job.status == "cancelling":
                raise asyncio.CancelledError
            if not destination.exists():
                job.partial.replace(destination)
        finally:
            if job.partial is not None:
                self._remove_partial(job.partial)

    async def _receive(self, model, job, response):
        expected = self.expected_bytes[model]
        length = response.headers.get("Content-Length")
        total = int(length) if length is not None else expected
        if not expected * 0.9 <= total <= expected * 1.25:
            raise ValueError("Unexpected model file size")
        self._reserve(job, total)
        next_check = SPACE_CHECK_INTERVAL
        with NamedTemporaryFile(dir=self.directory, prefix="qwq-model-", suffix=".part", delete=False, buffering=0) as output:
            job.partial = Path(output.name)
            async for chunk in response.aiter_raw(CHUNK_SIZE):
                if not job.written and not chunk.startswith(b"GGUF"):
                    raise ValueError("Invalid GGUF header")
                end = job.written + len(chunk)
                if end > total:
                    raise ValueError("Model exceeds the expected size")
                if end >= next_check or end == total:
                    self._reserve(job, total)
                    next_check = end + SPACE_CHECK_INTERVAL
                write = asyncio.create_task(asyncio.to_thread(output.write, chunk))
                try:
                    if await asyncio.shield(write) != len(chunk):
                        raise OSError("Incomplete disk write")
                except asyncio.CancelledError:
                    # Do not close or unlink a file while a worker is still writing it.
                    await write
                    raise
                with self.lock:
                    job.written = end
            if job.written != total:
                raise ValueError("Incomplete download")
