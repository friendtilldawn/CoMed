"""CoMed: FastAPI application entry point."""
import asyncio
import html
import mimetypes
import os

# PDF.js ships its worker as .mjs and decoders as .wasm; slim images may not know these types.
mimetypes.add_type('text/javascript', '.mjs')
mimetypes.add_type('application/wasm', '.wasm')
import re
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from .db import connect, init_db
from .routers import admin, auth_routes, bundles, cards, content, courses, highlights, importer, notifs, quiz, reports, social, study, timing

STATIC_DIR = os.environ.get("STATIC_DIR", os.path.join(os.path.dirname(__file__), "..", "static"))


@asynccontextmanager
async def lifespan(_app):
    init_db()
    task = asyncio.create_task(_notification_loop())
    yield
    task.cancel()


async def _notification_loop():
    """Study reminders and streak alerts: checked once a minute in each person's time zone."""
    from .notify import tick
    if os.environ.get("COMED_NOTIFY", "1") == "0":
        return
    await asyncio.sleep(5)
    while True:
        try:
            await asyncio.to_thread(tick)
        except Exception:  # noqa: BLE001 — keep the loop alive
            pass
        await asyncio.sleep(60)


app = FastAPI(title="CoMed", version="1.0.0", docs_url="/api/docs", openapi_url="/api/openapi.json", lifespan=lifespan)


app.include_router(auth_routes.router)
app.include_router(content.router)
app.include_router(cards.router)
app.include_router(study.router)
app.include_router(importer.router)
app.include_router(courses.router)
app.include_router(admin.router)
app.include_router(social.router)
app.include_router(notifs.router)
app.include_router(bundles.router)
app.include_router(reports.router)
app.include_router(quiz.router)
app.include_router(timing.router)
app.include_router(highlights.router)


@app.get("/api/health")
def health():
    return {"ok": True}


@app.exception_handler(HTTPException)
async def http_error(request: Request, exc: HTTPException):
    return JSONResponse({"detail": exc.detail}, status_code=exc.status_code, headers=getattr(exc, "headers", None))


# ---------------------------------------------------------------- SPA
HOST_RE = re.compile(r"^[A-Za-z0-9.-]+(:\d{1,5})?$")
OG_RE = re.compile(r"<!--og-->.*?<!--/og-->", re.S)
OG_IMAGE_VERSION = "5"
_index_cache: dict = {}


def request_origin(request: Request, site: dict) -> str:
    """Absolute origin for link previews. Uses the admin's public address if set, otherwise the
    address the visitor used (so both comed.… and study.… subdomains preview correctly)."""
    if site.get("public_url"):
        return site["public_url"]
    host = (request.headers.get("x-forwarded-host") or request.headers.get("host") or "").split(",")[0].strip()
    proto = (request.headers.get("x-forwarded-proto") or request.url.scheme or "http").split(",")[0].strip()
    if not HOST_RE.match(host) or proto not in ("http", "https"):
        return ""
    return f"{proto}://{host}"


def render_index(request: Request, full_path: str) -> str:
    path = os.path.join(STATIC_DIR, "index.html")
    mtime = os.path.getmtime(path)
    if _index_cache.get("mtime") != mtime:
        with open(path, encoding="utf-8") as f:
            _index_cache.update(mtime=mtime, html=f.read())
    html_src = _index_cache["html"]
    con = connect()
    try:
        site = auth_routes.site_settings(con)
    finally:
        con.close()
    name = site["site_name"] or "CoMed"
    origin = request_origin(request, site)
    lang = site["default_lang"]
    invited = full_path.startswith("join/")
    if lang == "en":
        desc = "Flashcards, notes and guidelines for clinical rotations. Study by system, review on time."
        title = f"You’re invited to {name}" if invited else name
        if invited:
            desc = f"Create your {name} account and study together: flashcards, notes and guidelines for clinical rotations."
        alt = f"{name}: study dashboard on desktop"
    else:
        desc = "Flashcard, catatan, dan guideline untuk koas. Belajar per sistem, ulang tepat waktu."
        title = f"Kamu diundang ke {name}" if invited else name
        if invited:
            desc = f"Buat akun {name} dan belajar bareng: flashcard, catatan, dan guideline untuk koas."
        alt = f"{name}: tampilan dasbor belajar di desktop"
    e = lambda v: html.escape(v, quote=True)  # noqa: E731
    url = f"{origin}/{full_path}" if origin else ""
    image = f"{origin}/og-image.jpg?v={OG_IMAGE_VERSION}"
    tags = [
        f'<meta name="description" content="{e(desc)}" />',
        '<meta property="og:type" content="website" />',
        f'<meta property="og:site_name" content="{e(name)}" />',
        f'<meta property="og:title" content="{e(title)}" />',
        f'<meta property="og:description" content="{e(desc)}" />',
        f'<meta property="og:locale" content="{"en_US" if lang == "en" else "id_ID"}" />',
        f'<meta property="og:image" content="{e(image)}" />',
        '<meta property="og:image:type" content="image/jpeg" />',
        '<meta property="og:image:width" content="1200" />',
        '<meta property="og:image:height" content="630" />',
        f'<meta property="og:image:alt" content="{e(alt)}" />',
        '<meta name="twitter:card" content="summary_large_image" />',
        f'<meta name="twitter:title" content="{e(title)}" />',
        f'<meta name="twitter:description" content="{e(desc)}" />',
        f'<meta name="twitter:image" content="{e(image)}" />',
    ]
    if url:
        tags.insert(5, f'<meta property="og:url" content="{e(url)}" />')
    out = OG_RE.sub(lambda _m: "\n    ".join(tags), html_src, count=1)
    out = out.replace("<title>CoMed</title>", f"<title>{e(name)}</title>", 1)
    out = re.sub(r'<html lang="[a-z]+"', f'<html lang="{lang}" data-default-theme="{site["default_theme"]}"', out, count=1)
    return out


if os.path.isdir(STATIC_DIR):
    assets = os.path.join(STATIC_DIR, "assets")
    if os.path.isdir(assets):
        app.mount("/assets", StaticFiles(directory=assets), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str, request: Request):
        if full_path.startswith(("api/", "media/")):
            raise HTTPException(404, "not_found")
        candidate = os.path.normpath(os.path.join(STATIC_DIR, full_path))
        if full_path and candidate.startswith(os.path.normpath(STATIC_DIR)) and os.path.isfile(candidate):
            if full_path == "og-image.jpg":
                return FileResponse(candidate, headers={"Cache-Control": "public, max-age=86400"})
            return FileResponse(candidate)
        return HTMLResponse(render_index(request, full_path), headers={"Cache-Control": "no-cache"})
