"""FastAPI entry points for the drawing game and its local engine worker."""

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, Response

from .shared_ai import PUBLIC_ROOT, ai_asset, request_provider


router = APIRouter()

OPERATIONS = {
    "health": ("GET",),
    "config": ("GET", "POST"),
    "models": ("GET",),
    "test-status": ("GET",),
    "state": ("GET",),
    "recordings": ("GET",),
    "recording": ("GET",),
    "production": ("GET",),
    "characters": ("GET",),
    "export": ("GET",),
    "start": ("POST",),
    "action": ("POST",),
    "recording-events": ("POST",),
    "test": ("POST",),
    "model-list": ("POST",),
    "openrouter-key": ("POST",),
    "mcp/status": ("POST",),
    "mcp/next": ("POST",),
    "mcp/submit": ("POST",),
    "mcp/preview-drawing": ("POST",),
}

PUBLIC_PAGES = {"help.html", "avatar.html", "characters.html", "production.html"}
PUBLIC_SUFFIXES = {".mjs", ".css"}
# A drawing action can include both a full-size PNG and its editable image layer.
DRAWING_PAYLOAD_OPERATIONS = {"action", "recording-events"}


async def drawing_action(operation: str, request: Request) -> Response:
    if request.method not in OPERATIONS.get(operation, ()):
        raise HTTPException(404, "绘画游戏接口不存在")
    content = None
    if request.method == "POST":
        origin = request.headers.get("origin")
        if request.headers.get("x-game-request") != "1" or (origin and origin != str(request.base_url).rstrip("/")):
            raise HTTPException(403, "不接受跨站游戏请求")
        if "application/json" not in request.headers.get("content-type", ""):
            raise HTTPException(415, "需要 JSON 请求")
        content = await request.body()
        max_bytes = 12_000_000 if operation in DRAWING_PAYLOAD_OPERATIONS else 4_000_000
        if len(content) > max_bytes:
            raise HTTPException(413, "游戏请求过大")
    try:
        response = await request_provider(
            request.method, operation, content=content,
            cookie=request.cookies.get("drawguess"),
            authorization=request.headers.get("authorization") if operation.startswith("mcp/") else None,
            query=list(request.query_params.multi_items()),
        )
    except (httpx.HTTPError, ValueError) as exc:
        raise HTTPException(503, "绘画游戏服务暂时无法连接") from exc
    headers = {"Cache-Control": "no-store"}
    for name in ("content-type", "content-disposition", "set-cookie"):
        if name in response.headers:
            headers[name] = response.headers[name]
    return Response(response.content, status_code=response.status_code, headers=headers)


@router.api_route("/api/draw-guess/{operation:path}", methods=["GET", "POST"])
async def draw_api(operation: str, request: Request):
    return await drawing_action(operation, request)


def compatibility_endpoint(operation: str):
    async def endpoint(request: Request):
        return await drawing_action(operation, request)
    return endpoint


# Keep the shipped game and recording clients working while the public,
# namespaced FastAPI routes are introduced.
for operation, methods in OPERATIONS.items():
    router.add_api_route(f"/api/{operation}", compatibility_endpoint(operation), methods=list(methods), include_in_schema=False)


def drawing_asset(filename: str) -> FileResponse:
    path = PUBLIC_ROOT / filename
    if path.name != filename or not path.is_file() or path.is_symlink():
        raise HTTPException(404, "绘画游戏资源不存在")
    if filename not in PUBLIC_PAGES and path.suffix not in PUBLIC_SUFFIXES:
        raise HTTPException(404, "绘画游戏资源不存在")
    media_type = {".mjs": "text/javascript", ".css": "text/css", ".html": "text/html"}[path.suffix]
    return FileResponse(path, media_type=media_type)


def asset_endpoint(filename: str):
    async def endpoint():
        return drawing_asset(filename)
    return endpoint


for public_file in PUBLIC_ROOT.iterdir():
    if public_file.is_file() and (public_file.name in PUBLIC_PAGES or public_file.suffix in PUBLIC_SUFFIXES):
        router.add_api_route(f"/{public_file.name}", asset_endpoint(public_file.name), methods=["GET"], include_in_schema=False)


@router.get("/vendor/live2dcubismcore.min.js", include_in_schema=False)
async def drawing_core():
    return await ai_asset("vendor/live2dcubismcore.min.js")


@router.get("/fonts/{asset_path:path}", include_in_schema=False)
async def drawing_font(asset_path: str):
    return await ai_asset(f"fonts/{asset_path}")
