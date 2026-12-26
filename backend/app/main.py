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

from starlette.middleware.gzip import DEFAULT_EXCLUDED_CONTENT_TYPES, GZipMiddleware

from .db import connect, init_db, optimize
from .routers import admin, auth_routes, bundles, cards, content, courses, groups, highlights, importer, notifs, quiz, reports, social, study, timing, together

STATIC_DIR = os.environ.get("STATIC_DIR", os.path.join(os.path.dirname(__file__), "..", "static"))


@asynccontextmanager
async def lifespan(_app):
    init_db()
    optimize(full=True)
    tasks = [asyncio.create_task(_notification_loop()), asyncio.create_task(_maintenance_loop())]
    yield
    for t in tasks:
        t.cancel()


async def _maintenance_loop():
    """Every 6 hours: refresh the query planner's statistics."""
    while True:
        await asyncio.sleep(6 * 3600)
        try:
            await asyncio.to_thread(optimize)
        except Exception:  # noqa: BLE001
            pass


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


# The interactive API docs are off unless COMED_API_DOCS=1 (no need to publish the API map).
_DOCS = os.environ.get("COMED_API_DOCS") == "1"
app = FastAPI(title="CoMed", version="1.11.0", docs_url="/api/docs" if _DOCS else None, redoc_url=None,
              openapi_url="/api/openapi.json" if _DOCS else None, lifespan=lifespan)
# JSON and the app's JS/CSS shrink 5-10x; PDFs, pictures and partial (range) responses are left alone.
app.add_middleware(GZipMiddleware, minimum_size=1024, compresslevel=5,
                   exclude_content_types=(*DEFAULT_EXCLUDED_CONTENT_TYPES, "application/pdf", "application/octet-stream",
                                          "image/svg+xml", "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                                          "application/vnd.openxmlformats-officedocument.presentationml.presentation"))


@app.middleware("http")
async def security_headers(request: Request, call_next):
    """Headers every response gets: no MIME sniffing, no framing by other sites, no referrer leaks,
    and HSTS when the site is reached over HTTPS."""
    resp = await call_next(request)
    h = resp.headers
    h.setdefault("X-Content-Type-Options", "nosniff")
    h.setdefault("X-Frame-Options", "SAMEORIGIN")
    h.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    h.setdefault("Permissions-Policy", "camera=(), microphone=(), geolocation=(), payment=()")
    if request.url.scheme == "https" or request.headers.get("x-forwarded-proto", "").split(",")[0].strip() == "https":
        h.setdefault("Strict-Transport-Security", "max-age=15552000")
    if request.url.path.startswith("/api/"):
        h.setdefault("Cache-Control", "no-store")  # personal data: never kept by shared caches
    return resp


class ImmutableStatic(StaticFiles):
    """Built files have a content hash in their name, so browsers can keep them for a year."""
    async def get_response(self, path, scope):
        resp = await super().get_response(path, scope)
        if resp.status_code == 200:
            resp.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        return resp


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
app.include_router(groups.router)
app.include_router(together.router)


APP_VERSION = "1.11.0"


@app.get("/api/health")
def health():
    """For the container health check and for checking which version is running."""
    return {"ok": True, "version": APP_VERSION}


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


def _csp(html_src: str) -> str:
    """Content-Security-Policy for the app page. The one inline script (theme before first paint) is
    allowed by its hash, so injected scripts can't run even if some text slipped past sanitising."""
    import base64
    import hashlib
    hashes = " ".join(f"'sha256-{base64.b64encode(hashlib.sha256(m.encode()).digest()).decode()}'"
                      for m in re.findall(r"<script>(.*?)</script>", html_src, re.S))
    return ("default-src 'self'; "
            f"script-src 'self' {hashes} 'wasm-unsafe-eval'; "
            "style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; media-src 'self' data: blob:; "
            "font-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; manifest-src 'self'; "
            "frame-src https://www.youtube-nocookie.com https://www.youtube.com; "
            "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'self'")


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
        app.mount("/assets", ImmutableStatic(directory=assets), name="assets")

    @app.get("/{full_path:path}", include_in_schema=False)
    def spa(full_path: str, request: Request):
        if full_path.startswith(("api/", "media/")):
            raise HTTPException(404, "not_found")
        candidate = os.path.normpath(os.path.join(STATIC_DIR, full_path))
        if full_path and candidate.startswith(os.path.normpath(STATIC_DIR)) and os.path.isfile(candidate):
            if full_path == "og-image.jpg":
                return FileResponse(candidate, headers={"Cache-Control": "public, max-age=86400"})
            if full_path in ("sw.js", "manifest.webmanifest"):
                return FileResponse(candidate, headers={"Cache-Control": "no-cache"})
            return FileResponse(candidate, headers={"Cache-Control": "public, max-age=3600"})
        page = render_index(request, full_path)
        return HTMLResponse(page, headers={"Cache-Control": "no-cache", "Content-Security-Policy": _csp(page)})
