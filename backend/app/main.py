"""FastAPI application entrypoint for ZVG-Map NRW."""

from __future__ import annotations

from urllib.parse import unquote

from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import FileResponse

from .config import Settings, load_settings
from .routes import documents, geocode, health, listings, stats, sync, tiles


def _get_settings(request: Request) -> Settings:
    return getattr(request.app.state, "settings", None) or load_settings()


def create_app(settings: Settings | None = None) -> FastAPI:
    """Create and configure the FastAPI application instance."""
    app = FastAPI(
        title="ZVG-Map NRW API",
        description="DSGVO-konforme REST-API für Zwangsversteigerungstermine in NRW.",
        version="1.0.0",
    )
    app.state.settings = settings
    app.state.tile_transport = None
    app.state.doc_transport = None
    app.state.geocode_transport = None

    @app.middleware("http")
    async def add_privacy_security_headers(request: Request, call_next) -> Response:
        response: Response = await call_next(request)
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        return response

    app.include_router(health.router)
    app.include_router(listings.router)
    app.include_router(stats.router)
    app.include_router(documents.router)
    app.include_router(geocode.router)
    app.include_router(sync.router)
    app.include_router(tiles.router)

    @app.get("/{full_path:path}", include_in_schema=False)
    def serve_spa(request: Request, full_path: str) -> FileResponse:
        """Serve built frontend assets and fall back to index.html for SPA routes."""
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(status_code=404, detail="Not found")

        decoded = unquote(full_path)
        if "\x00" in decoded or "\\" in decoded or "\x00" in full_path or "\\" in full_path:
            raise HTTPException(status_code=400, detail="Invalid path")

        cfg = _get_settings(request)
        static_root = cfg.static_dir.resolve()
        if not static_root.is_dir():
            raise HTTPException(status_code=404, detail="Frontend assets not found")

        if full_path:
            candidate = (static_root / full_path).resolve(strict=False)
            if not candidate.is_relative_to(static_root):
                raise HTTPException(status_code=403, detail="Access denied")
            if candidate.is_file():
                return FileResponse(path=candidate)

        index_file = (static_root / "index.html").resolve(strict=False)
        if not index_file.is_relative_to(static_root) or not index_file.is_file():
            raise HTTPException(status_code=404, detail="Frontend index.html not found")

        return FileResponse(path=index_file, media_type="text/html; charset=utf-8")

    return app


app = create_app()
