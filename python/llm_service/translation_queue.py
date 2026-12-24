import asyncio
from functools import partial
from threading import Event

from fastapi import HTTPException


TRANSLATION_TIMEOUT_SECONDS = 600


class TranslationJob:
    def __init__(self, translate):
        self.translate = translate
        self.result = asyncio.get_running_loop().create_future()
        self.stopped = Event()

    def cancel(self):
        if self.stopped.is_set():
            return
        self.stopped.set()
        if not self.result.done():
            self.result.set_result(None)

    def check(self):
        if self.stopped.is_set():
            raise HTTPException(409, "Translation cancelled.")

    async def watch_disconnect(self, request):
        # FastAPI has already consumed the request body.
        while True:
            if (await request.receive())["type"] == "http.disconnect":
                self.cancel()
                return


class TranslationQueue:
    """One running translation and at most one replacement per capture stream."""

    def __init__(self):
        self._active = None
        self._pending = None
        self._worker = None

    async def submit(self, request, translate, *args, **kwargs):
        job = TranslationJob(partial(translate, *args, **kwargs))
        if self._active:
            self._active.cancel()
        if self._pending:
            self._pending.cancel()
        self._pending = job
        if self._worker is None:
            self._worker = asyncio.create_task(self._drain())

        watcher = None
        if request is not None:
            watcher = asyncio.create_task(job.watch_disconnect(request))
        try:
            # Set the stop flag before notifying callbacks on the result future.
            result = await asyncio.wait_for(asyncio.shield(job.result), TRANSLATION_TIMEOUT_SECONDS)
            job.check()
            return result
        except asyncio.TimeoutError as error:
            job.cancel()
            raise HTTPException(504, "Translation timed out.") from error
        except asyncio.CancelledError:
            job.cancel()
            raise
        finally:
            if watcher:
                watcher.cancel()

    async def _drain(self):
        # Keep ownership until the thread exits, even if the HTTP caller has gone.
        try:
            while self._pending:
                job = self._pending
                self._pending = None
                if job.stopped.is_set():
                    continue
                self._active = job
                try:
                    result = await asyncio.to_thread(job.translate, job=job)
                except Exception as error:
                    if not job.result.done():
                        job.result.set_exception(error)
                else:
                    if not job.result.done():
                        job.result.set_result(result)
                finally:
                    self._active = None
        finally:
            self._worker = None
