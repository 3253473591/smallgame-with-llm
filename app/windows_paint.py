"""Safe Windows Paint external editing sessions and image sync for Draw & Guess."""

from __future__ import annotations

import base64
import os
import re
import secrets
import shutil
import struct
import subprocess
import zlib
from pathlib import Path
from typing import Any

from fastapi import APIRouter, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field


ROOT = Path(__file__).resolve().parents[1]
PAINT_SESSION_DIR = ROOT / "data" / "paint_sessions"
SESSION_ID_RE = re.compile(r"^[a-f0-9]{32}$")
PNG_MAGIC = b"\x89PNG\r\n\x1a\n"
MAX_PNG_BYTES = 8 * 1024 * 1024

router = APIRouter(prefix="/api/paint", tags=["windows-paint"])


def _blank_white_png(width: int = 1000, height: int = 650) -> bytes:
    """Generate a valid solid-white RGBA PNG using only stdlib zlib/struct."""
    def chunk(tag: bytes, payload: bytes) -> bytes:
        return (
            struct.pack(">I", len(payload))
            + tag
            + payload
            + struct.pack(">I", zlib.crc32(tag + payload) & 0xFFFFFFFF)
        )

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    row = b"\x00" + (b"\xff\xff\xff" * width)
    compressed = zlib.compress(row * height, level=1)
    return PNG_MAGIC + chunk(b"IHDR", ihdr) + chunk(b"IDAT", compressed) + chunk(b"IEND", b"")


def _decode_png_data_url(data_url: str) -> bytes:
    prefix = "data:image/png;base64,"
    if not isinstance(data_url, str) or not data_url.startswith(prefix):
        raise ValueError("图像必须是 data:image/png;base64,... 格式")
    raw_b64 = data_url[len(prefix):]
    if len(raw_b64) > int(MAX_PNG_BYTES * 1.4):
        raise ValueError("图像文件过大（上限 8 MB）")
    try:
        raw = base64.b64decode(raw_b64, validate=True)
    except Exception as exc:
        raise ValueError("PNG Base64 编码无效") from exc
    if not raw.startswith(PNG_MAGIC) or len(raw) > MAX_PNG_BYTES:
        raise ValueError("图像不是有效的 PNG 文件")
    return raw


def _encode_png_data_url(raw: bytes) -> str:
    if not raw.startswith(PNG_MAGIC) or len(raw) > MAX_PNG_BYTES:
        raise ValueError("保存的文件不是有效的 PNG 图像")
    return "data:image/png;base64," + base64.b64encode(raw).decode("ascii")


def _session_file(session_id: str) -> Path:
    if not SESSION_ID_RE.fullmatch(session_id):
        raise HTTPException(400, "无效的画图会话 ID")
    PAINT_SESSION_DIR.mkdir(parents=True, exist_ok=True)
    root = PAINT_SESSION_DIR.resolve()
    target = (root / f"{session_id}.png").resolve()
    if not target.is_relative_to(root):
        raise HTTPException(400, "非法路径")
    return target


def find_mspaint_executable() -> str | None:
    if os.name != "nt":
        return None
    found = shutil.which("mspaint.exe") or shutil.which("mspaint")
    if found:
        return found
    local_app_data = os.environ.get("LOCALAPPDATA", "")
    if local_app_data:
        alias = Path(local_app_data) / "Microsoft" / "WindowsApps" / "mspaint.exe"
        if os.path.exists(alias):
            return str(alias)
    system_root = Path(os.environ.get("SystemRoot", r"C:\Windows"))
    candidate = system_root / "System32" / "mspaint.exe"
    return str(candidate) if os.path.exists(candidate) else None


class PaintSessionCreateBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    image: str | None = Field(default=None, max_length=12_000_000)
    launch: bool = True


class PaintImportBody(BaseModel):
    model_config = ConfigDict(extra="forbid")
    image: str = Field(min_length=24, max_length=12_000_000)


def create_paint_session(image_data_url: str | None = None, *, launch: bool = True) -> dict[str, Any]:
    session_id = secrets.token_hex(16)
    file_path = _session_file(session_id)
    try:
        raw = _decode_png_data_url(image_data_url) if image_data_url else _blank_white_png()
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    file_path.write_bytes(raw)
    mtime_ns = file_path.stat().st_mtime_ns

    launched = False
    pid: int | None = None
    exe = find_mspaint_executable()
    if launch and exe:
        proc = subprocess.Popen(
            [exe, str(file_path)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        launched = True
        pid = proc.pid

    return {
        "ok": True,
        "session_id": session_id,
        "file_path": str(file_path),
        "mtime_ns": mtime_ns,
        "mtime_token": str(mtime_ns),
        "paint_available": bool(exe),
        "launched": launched,
        "pid": pid,
    }


def read_paint_session(
    session_id: str,
    *,
    since_mtime_ns: int | None = None,
    include_image: bool = False,
) -> dict[str, Any]:
    file_path = _session_file(session_id)
    if not file_path.is_file():
        raise HTTPException(404, "画图会话不存在或已清理")
    stat = file_path.stat()
    changed = since_mtime_ns is None or stat.st_mtime_ns != since_mtime_ns
    payload: dict[str, Any] = {
        "ok": True,
        "session_id": session_id,
        "changed": changed,
        "mtime_ns": stat.st_mtime_ns,
        "mtime_token": str(stat.st_mtime_ns),
        "size_bytes": stat.st_size,
    }
    if changed or include_image:
        try:
            payload["image"] = _encode_png_data_url(file_path.read_bytes())
        except ValueError as exc:
            # File may be mid-write by Paint; report unchanged so next poll retries.
            if since_mtime_ns is not None:
                payload["changed"] = False
                return payload
            raise HTTPException(409, str(exc)) from exc
    return payload


def close_paint_session(session_id: str) -> dict[str, Any]:
    file_path = _session_file(session_id)
    existed = file_path.is_file()
    deleted = False
    in_use = False
    if existed:
        try:
            file_path.unlink(missing_ok=True)
            deleted = True
        except OSError:
            in_use = True
    return {"ok": True, "session_id": session_id, "deleted": deleted, "in_use": in_use}


@router.get("/capabilities")
async def api_paint_capabilities():
    exe = find_mspaint_executable()
    is_modern_packaged = bool(exe and "WindowsApps" in exe)
    return {
        "ok": True,
        "paint_available": bool(exe),
        "is_modern_packaged_paint": is_modern_packaged,
        "native_embed_supported": False,
        "recommended_mode": "external_sync",
        "reason": (
            "Windows 11 MSIX 打包版画图（WinUI 3 / XAML Islands）不支持稳定的跨进程 SetParent 窗口嵌入，已启用外部编辑与自动文件同步模式。"
            if is_modern_packaged
            else "已启用稳定的外部编辑与图像同步模式。"
        ),
    }


@router.post("/session")
async def api_create_paint_session(body: PaintSessionCreateBody | None = None):
    req = body or PaintSessionCreateBody()
    return create_paint_session(req.image, launch=req.launch)


@router.get("/session/{session_id}")
async def api_poll_paint_session(
    session_id: str,
    since_mtime_ns: int | None = Query(default=None, ge=0),
    include_image: bool = Query(default=False),
):
    return read_paint_session(
        session_id,
        since_mtime_ns=since_mtime_ns,
        include_image=include_image,
    )


@router.post("/session/{session_id}/import")
async def api_import_paint_image(session_id: str, body: PaintImportBody):
    file_path = _session_file(session_id)
    try:
        raw = _decode_png_data_url(body.image)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    file_path.write_bytes(raw)
    stat = file_path.stat()
    return {
        "ok": True,
        "session_id": session_id,
        "mtime_ns": stat.st_mtime_ns,
        "mtime_token": str(stat.st_mtime_ns),
        "image": _encode_png_data_url(raw),
    }


@router.post("/session/{session_id}/close")
async def api_close_paint_session(session_id: str):
    return close_paint_session(session_id)
