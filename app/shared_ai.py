"""Shared local AI roster and adapter to the migrated provider implementation."""

from __future__ import annotations

import json
import os
from pathlib import Path
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse, Response


ROOT = Path(__file__).resolve().parents[1]
DRAW_ROOT = ROOT / "draw_guess"
PUBLIC_ROOT = DRAW_ROOT / "public"
router = APIRouter()

READ_OPERATIONS = {"config", "models", "test-status"}
WRITE_OPERATIONS = {"config", "openrouter-key", "model-list", "test"}
ASSET_FILES = {"avatar-runtime.mjs", "avatar-renderer.mjs"}
ASSET_DIRS = {"models", "vendor", "fonts"}
ASSET_SUFFIXES = {".mjs", ".js", ".json", ".png", ".jpg", ".webp", ".moc3", ".vert", ".frag", ".ttf", ".txt"}
ASSET_MIME = {".mjs": "text/javascript", ".js": "text/javascript", ".vert": "text/plain", ".frag": "text/plain"}


def provider_url() -> str:
    raw = os.getenv("DUEL_DRAW_GUESS_BASE_URL", "").rstrip("/")
    url = urlsplit(raw)
    if url.scheme != "http" or url.hostname not in {"127.0.0.1", "::1", "localhost"} or url.path or url.username or url.password or url.query or url.fragment:
        raise ValueError("共享 AI 服务尚未启动")
    return raw


def roster() -> dict:
    data_dir = Path(os.getenv("DRAW_GUESS_DATA_DIR", str(DRAW_ROOT / ".local")))
    try:
        return json.loads((data_dir / "platform-roster.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def shared_enabled() -> bool:
    return os.getenv("DUEL_SHARED_AI_ENABLED", "") == "1"


def configured_api_players() -> list[dict]:
    data = roster()
    codex = data.get("codex", {})
    return [
        player for player in data.get("players", [])
        if player.get("enabled") and player.get("provider") != "mcp"
        and (
            player.get("hasKey")
            or (player.get("provider") == "codex" and codex.get("loggedIn"))
            or (player.get("provider") == "compatible" and
                urlsplit(player.get("baseUrl", "")).hostname in {"localhost", "127.0.0.1", "::1"})
        )
    ]


async def request_provider(method: str, operation: str, *, content: bytes | None = None, cookie: str | None = None, authorization: str | None = None, query: list[tuple[str, str]] | None = None, timeout: float = 660) -> httpx.Response:
    headers = {"Accept": "application/json"}
    if method == "POST":
        headers.update({"Content-Type": "application/json", "X-Game-Request": "1"})
    if cookie:
        headers["Cookie"] = f"drawguess={cookie}"
    if authorization:
        headers["Authorization"] = authorization
    async with httpx.AsyncClient(timeout=timeout, trust_env=False) as client:
        return await client.request(method, f"{provider_url()}/api/{operation}", content=content, headers=headers, params=query)


@router.api_route("/api/ai/{operation}", methods=["GET", "POST"])
async def ai_settings(operation: str, request: Request):
    method = request.method
    if operation not in (READ_OPERATIONS if method == "GET" else WRITE_OPERATIONS):
        raise HTTPException(404, "AI 设置接口不存在")
    content = None
    if method == "POST":
        origin = request.headers.get("origin")
        if request.headers.get("x-game-request") != "1" or (origin and origin != str(request.base_url).rstrip("/")):
            raise HTTPException(403, "不接受跨站设置请求")
        if "application/json" not in request.headers.get("content-type", ""):
            raise HTTPException(415, "需要 JSON 请求")
        content = await request.body()
        if len(content) > 4_000_000:
            raise HTTPException(413, "AI 配置请求过大")
    try:
        response = await request_provider(method, operation, content=content, cookie=request.cookies.get("drawguess"))
    except (ValueError, httpx.HTTPError) as exc:
        raise HTTPException(503, "共享 AI 服务暂时无法连接") from exc
    headers = {"Cache-Control": "no-store"}
    if "set-cookie" in response.headers:
        headers["Set-Cookie"] = response.headers["set-cookie"]
    return Response(response.content, status_code=response.status_code, media_type="application/json", headers=headers)


@router.get("/ai-assets/{asset_path:path}", include_in_schema=False)
async def ai_asset(asset_path: str):
    parts = Path(asset_path).parts
    if not parts or (".." in parts) or (asset_path not in ASSET_FILES and parts[0] not in ASSET_DIRS):
        raise HTTPException(404, "角色资源不存在")
    root = PUBLIC_ROOT.resolve()
    target = (root / asset_path).resolve()
    if not target.is_relative_to(root) or target.suffix.lower() not in ASSET_SUFFIXES or not target.is_file():
        raise HTTPException(404, "角色资源不存在")
    return FileResponse(target, media_type=ASSET_MIME.get(target.suffix.lower()))


@router.get("/models/{asset_path:path}", include_in_schema=False)
async def model_asset(asset_path: str):
    return await ai_asset(f"models/{asset_path}")


@router.get("/vendor/shaders/{asset_path:path}", include_in_schema=False)
async def shader_asset(asset_path: str):
    return await ai_asset(f"vendor/shaders/{asset_path}")
