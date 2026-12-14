from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from . import transfer
from .auth import bootstrap, router as auth_router
from .catalogue import admin, public
from .db import ROOT, initialize


class SecurityMiddleware:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        path = scope["path"]

        async def secured_send(message):
            if message["type"] == "http.response.start":
                headers = message.setdefault("headers", [])
                headers.extend([
                    (b"x-content-type-options", b"nosniff"),
                    (b"x-frame-options", b"DENY"),
                    (b"referrer-policy", b"same-origin"),
                    (b"content-security-policy",
                     b"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob:; "
                     b"font-src 'self'; connect-src 'self'; frame-ancestors 'none'; "
                     b"form-action 'self'; object-src 'none'; base-uri 'none'"),
                ])
                if path.startswith("/api/") and not path.endswith("/cover"):
                    headers.append((b"cache-control", b"no-store"))
            await send(message)

        if scope["method"] in {"POST", "PUT", "PATCH", "DELETE"} and path.startswith("/api/"):
            headers = dict(scope["headers"])
            if headers.get(b"sec-fetch-site") in {b"cross-site", b"same-site"}:
                await JSONResponse({"detail": "Use the catalogue website to submit changes."}, 403)(scope, receive, secured_send)
                return
            cap = (transfer.BACKUP_SIZE + 131072 if path == "/api/admin/restore" else
                   6 * 1024 * 1024 if path.endswith(("/cover", "/import")) else 64 * 1024)
            try:
                size = int(headers.get(b"content-length", b"0"))
            except ValueError:
                size = cap + 1
            if size < 0 or size > cap:
                await JSONResponse({"detail": "This request exceeds the upload limit."}, 413)(scope, receive, secured_send)
                return
            buffered = bytearray()
            while True:
                message = await receive()
                if message["type"] == "http.disconnect":
                    return
                buffered.extend(message.get("body", b""))
                if len(buffered) > cap:
                    await JSONResponse({"detail": "This request exceeds the upload limit."}, 413)(scope, receive, secured_send)
                    return
                if not message.get("more_body"):
                    break
            delivered = False

            async def replay():
                nonlocal delivered
                if delivered:
                    return await receive()
                delivered = True
                return {"type": "http.request", "body": bytes(buffered), "more_body": False}

            await self.app(scope, replay, secured_send)
        else:
            await self.app(scope, receive, secured_send)


@asynccontextmanager
async def lifespan(app):
    initialize()
    bootstrap()
    yield


app = FastAPI(title="Gyanodya e-Library", lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(SecurityMiddleware)
app.include_router(auth_router)
app.include_router(public)
app.include_router(admin)


@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    error = exc.errors()[0]
    field = " ".join(str(part).replace("_", " ") for part in error["loc"][1:])
    return JSONResponse({"detail": f"{field.capitalize()}: {error['msg']}" if field else error["msg"]}, 422)


static = ROOT / "frontend" / "dist"
if (static / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=static / "assets"), name="assets")


@app.get("/library.webp")
def library_image():
    image = static / "library.webp"
    if not image.is_file():
        raise HTTPException(404)
    return FileResponse(image)


@app.get("/{path:path}")
def frontend(path: str):
    if path == "api" or path.startswith("api/"):
        raise HTTPException(404, "This API endpoint could not be found.")
    entry = static / "index.html"
    if not entry.is_file():
        return JSONResponse({"detail": "Build the frontend with npm run build before starting the server."}, 503)
    return FileResponse(entry, headers={"Cache-Control": "no-cache"})

