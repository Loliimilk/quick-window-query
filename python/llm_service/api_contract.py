from typing import Annotated

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.routing import APIRoute
from pydantic import StringConstraints


MAX_TEXT_CHARACTERS = 8000
TRANSLATION_JSON_LIMIT = 128 * 1024
CONTROL_JSON_LIMIT = 4 * 1024
LanguageTag = Annotated[str, StringConstraints(
    pattern=r"^[a-zA-Z]{2,3}(?:-[a-zA-Z0-9]{2,8})*$", max_length=35, to_lower=True,
)]


class ModelRoute(APIRoute):
    def get_route_handler(self):
        handler = super().get_route_handler()

        async def bounded_request(request: Request):
            if request.method != "POST":
                return await handler(request)
            media_type = request.headers.get("content-type", "").partition(";")[0].strip().lower()
            if media_type != "application/json":
                raise HTTPException(415, "Expected application/json.")
            limit = TRANSLATION_JSON_LIMIT if self.path.endswith("/translate") else CONTROL_JSON_LIMIT
            receive = request.receive
            received = 0

            async def limited_receive():
                nonlocal received
                message = await receive()
                received += len(message.get("body", b""))
                if received > limit:
                    raise HTTPException(413, "Request body too large.")
                return message

            # Forward disconnect events unchanged so cancellation still reaches the worker.
            return await handler(Request(request.scope, limited_receive))

        return bounded_request


async def invalid_request(_request: Request, error: RequestValidationError):
    # Validation details may include the original OCR text.
    for issue in error.errors():
        if issue["loc"] == ("body", "text") and issue["type"] == "string_too_long":
            return JSONResponse({"detail": f"Text exceeds {MAX_TEXT_CHARACTERS} characters."}, status_code=413)
    return JSONResponse({"detail": "Invalid request parameters."}, status_code=400)


def create_app(title, lifespan):
    app = FastAPI(title=title, lifespan=lifespan)
    app.router.route_class = ModelRoute
    app.add_exception_handler(RequestValidationError, invalid_request)
    return app
