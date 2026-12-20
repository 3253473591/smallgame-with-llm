"""Fixed identities and paths for the standalone loopback runtime only."""

from __future__ import annotations

import base64
import json
import os
import re
from pathlib import Path
from urllib.parse import quote, urlsplit


PROJECT_ROOT = Path(__file__).resolve().parents[1]
LOCAL_HUMAN_ID = "local-human"
LOCAL_AI_ID = "local-ai"
LOCAL_CODEX_AI_ID = "mcp-codex"
LOCAL_ANTIGRAVITY_AI_ID = "mcp-antigravity"
LOCAL_HUMAN_NAME = os.getenv("DUEL_LOCAL_HUMAN_NAME", "本地玩家").strip() or "本地玩家"
LOCAL_AI_NAME = os.getenv("DUEL_LOCAL_AI_NAME", "本地小机").strip() or "本地小机"
LOCAL_CODEX_AI_NAME = os.getenv("DUEL_LOCAL_CODEX_NAME", "Codex MCP").strip() or "Codex MCP"
LOCAL_ANTIGRAVITY_AI_NAME = (
    os.getenv("DUEL_LOCAL_ANTIGRAVITY_NAME", "Antigravity MCP").strip() or "Antigravity MCP"
)
LOCAL_DB_PATH = PROJECT_ROOT / "data" / "local-duel.db"
LOCAL_PERSONA_DIR = PROJECT_ROOT / "local" / "npc_personas"
DEFAULT_LOCAL_BASE_URL = "http://127.0.0.1:8772"
LOOPBACK_HOSTS = frozenset({"127.0.0.1", "localhost", "::1"})
_AI_ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$")


def _parse_extra_ais(raw: str) -> list[dict[str, str]]:
    text = raw.strip()
    if not text:
        return []
    entries: list[dict[str, str]] = []
    if text.startswith("["):
        try:
            loaded = json.loads(text)
        except json.JSONDecodeError:
            return []
        if isinstance(loaded, list):
            for item in loaded:
                if not isinstance(item, dict):
                    continue
                ai_id = str(item.get("id", "")).strip()
                name = str(item.get("name", ai_id)).strip() or ai_id
                if _AI_ID_PATTERN.match(ai_id) and not ai_id.startswith("npc:"):
                    entries.append({"id": ai_id, "name": name})
        return entries
    for part in text.split(","):
        item = part.strip()
        if not item:
            continue
        if ":" in item:
            ai_id, name = item.split(":", 1)
        elif "=" in item:
            ai_id, name = item.split("=", 1)
        else:
            ai_id, name = item, item
        ai_id = ai_id.strip()
        name = name.strip() or ai_id
        if _AI_ID_PATTERN.match(ai_id) and not ai_id.startswith("npc:"):
            entries.append({"id": ai_id, "name": name})
    return entries


def local_bound_ais() -> list[dict[str, str]]:
    """Return all trusted bound AI identities exposed in standalone local mode."""
    presets = [
        {"id": LOCAL_AI_ID, "name": LOCAL_AI_NAME},
        {"id": LOCAL_CODEX_AI_ID, "name": LOCAL_CODEX_AI_NAME},
        {"id": LOCAL_ANTIGRAVITY_AI_ID, "name": LOCAL_ANTIGRAVITY_AI_NAME},
    ]
    from . import shared_ai
    if shared_ai.shared_enabled():
        configured = [
            {"id": item["id"], "name": item["name"]}
            for item in shared_ai.roster().get("players", [])
            if item.get("provider") == "mcp" and item.get("enabled")
            and _AI_ID_PATTERN.fullmatch(item.get("id", ""))
        ]
        presets = configured + presets
    seen: set[str] = set()
    result: list[dict[str, str]] = []
    for item in [*presets, *_parse_extra_ais(os.getenv("DUEL_LOCAL_EXTRA_AIS", ""))]:
        ai_id = item["id"]
        if ai_id in seen or ai_id == LOCAL_HUMAN_ID:
            continue
        seen.add(ai_id)
        result.append({"id": ai_id, "name": item["name"]})
    return result


def local_bound_ai_ids() -> set[str]:
    return {item["id"] for item in local_bound_ais()}


def resolve_local_ai_id(raw: str | None = None) -> str:
    """Resolve and validate the AI identity controlled by a local MCP adapter."""
    candidate = (raw if raw is not None else os.getenv("DUEL_LOCAL_AI_ID", "")).strip()
    if not candidate:
        return LOCAL_AI_ID
    allowed = local_bound_ai_ids()
    if candidate not in allowed:
        supported = ", ".join(sorted(allowed))
        raise ValueError(f"无效的本地 MCP 身份 {candidate!r}，可选值：{supported}")
    return candidate


def configure_local_environment() -> None:
    """Set standalone defaults before importing modules with import-time config."""
    os.environ["DUEL_DB_PATH"] = os.getenv(
        "DUEL_LOCAL_DB_PATH", str(LOCAL_DB_PATH)
    )
    os.environ["DUEL_NPC_PERSONAS_DIR"] = os.getenv(
        "DUEL_LOCAL_PERSONAS_DIR", str(LOCAL_PERSONA_DIR)
    )


def local_base_url() -> str:
    value = os.getenv("DUEL_LOCAL_BASE_URL", DEFAULT_LOCAL_BASE_URL).strip().rstrip("/")
    parsed = urlsplit(value)
    if parsed.scheme != "http" or parsed.hostname not in LOOPBACK_HOSTS:
        raise ValueError("DUEL_LOCAL_BASE_URL 必须是 localhost/127.0.0.1/::1 的 HTTP 地址")
    if parsed.username or parsed.password or parsed.query or parsed.fragment:
        raise ValueError("DUEL_LOCAL_BASE_URL 不能包含认证信息、query 或 fragment")
    try:
        _ = parsed.port
    except ValueError as exc:
        raise ValueError("DUEL_LOCAL_BASE_URL 端口无效") from exc
    return value


def local_identity_headers() -> list[tuple[bytes, bytes]]:
    machines = json.dumps(
        local_bound_ais(),
        ensure_ascii=False,
        separators=(",", ":"),
    ).encode("utf-8")
    encoded_machines = base64.urlsafe_b64encode(machines).decode("ascii").rstrip("=")
    return [
        (b"x-duel-human-player", LOCAL_HUMAN_ID.encode("ascii")),
        (b"x-duel-human-name", quote(LOCAL_HUMAN_NAME, safe="").encode("ascii")),
        (b"x-duel-bound-ais", encoded_machines.encode("ascii")),
    ]
