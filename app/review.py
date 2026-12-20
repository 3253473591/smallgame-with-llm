"""Persisted match snapshots, step-by-step viewer-safe replay, and AI/engine review."""

from __future__ import annotations

import json
import math
from copy import deepcopy
from datetime import datetime, timezone
from typing import Any

from . import shared_ai
from .database import connect, write_transaction
from .games import get_game


ENGINE_EVAL_GAMES = frozenset({
    "tictactoe",
    "connect4",
    "othello",
    "gomoku",
    "jungle",
    "xiangqi",
})


def _now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _clamp(value: float, low: float = -100.0, high: float = 100.0) -> float:
    return round(max(low, min(high, float(value))), 2)


def _seat_marks(participants: list[dict[str, Any]]) -> tuple[str, str]:
    ordered = sorted(participants, key=lambda item: item.get("seat_index", 0))
    first = str(ordered[0].get("token") or "X") if ordered else "X"
    second = str(ordered[1].get("token") or "O") if len(ordered) > 1 else ("O" if first == "X" else "X")
    return first, second


def evaluate_board_position(
    game_type: str,
    state: dict[str, Any],
    participants: list[dict[str, Any]],
) -> float | None:
    """Return a normalized [-100, +100] engine advantage score for seat 0."""
    if game_type not in ENGINE_EVAL_GAMES:
        return None
    game = get_game(game_type)
    seat0_mark, seat1_mark = _seat_marks(participants)

    winner = game.check_winner(deepcopy(state))
    if winner == seat0_mark:
        return 100.0
    if winner == seat1_mark:
        return -100.0
    if winner == "draw":
        return 0.0

    board = state.get("board")
    if not isinstance(board, list):
        return None

    if game_type == "tictactoe":
        # Exact minimax from seat0's perspective (whoever is next to move).
        x_cnt = sum(cell == seat0_mark for row in board for cell in row)
        o_cnt = sum(cell == seat1_mark for row in board for cell in row)
        next_mark = seat0_mark if x_cnt <= o_cnt else seat1_mark
        score = game._minimax(
            [row[:] for row in board], next_mark, seat0_mark, seat1_mark, 0, 9
        )
        return _clamp(score * 10.0)

    if game_type == "connect4":
        raw = game._eval_board(board, seat0_mark, seat1_mark)
        return _clamp(math.tanh(raw / 60.0) * 95.0)

    if game_type == "othello":
        raw = game._eval_othello(state, seat0_mark, seat1_mark)
        return _clamp(math.tanh(raw / 120.0) * 95.0)

    if game_type == "gomoku":
        # Sum best tactical threat potential for both sides on occupied neighborhood.
        best0, best1 = 0.0, 0.0
        bcopy = [row[:] for row in board]
        for r in range(15):
            for c in range(15):
                if bcopy[r][c] is not None:
                    continue
                # Only scan cells adjacent to existing stones.
                near = False
                for dr in (-1, 0, 1):
                    for dc in (-1, 0, 1):
                        nr, nc = r + dr, c + dc
                        if 0 <= nr < 15 and 0 <= nc < 15 and bcopy[nr][nc] is not None:
                            near = True
                            break
                    if near:
                        break
                if not near:
                    continue
                bcopy[r][c] = seat0_mark
                s0 = game._line_score(bcopy, r, c, seat0_mark)
                bcopy[r][c] = seat1_mark
                s1 = game._line_score(bcopy, r, c, seat1_mark)
                bcopy[r][c] = None
                if s0 > best0:
                    best0 = s0
                if s1 > best1:
                    best1 = s1
        return _clamp(math.tanh((best0 - best1) / 2500.0) * 95.0)

    if game_type == "jungle":
        raw = game._eval_jungle(board, seat0_mark, seat1_mark)
        return _clamp(math.tanh(raw / 180.0) * 95.0)

    if game_type == "xiangqi":
        values = game._PIECE_VALUES
        red_total, black_total = 0.0, 0.0
        for row in board:
            for cell in row:
                if isinstance(cell, str) and ":" in cell:
                    color, ptype = cell.split(":", 1)
                    if ptype == "k":
                        continue
                    val = values.get(ptype, 100.0)
                    if color == "r":
                        red_total += val
                    else:
                        black_total += val
        diff = (red_total - black_total) if seat0_mark == "X" else (black_total - red_total)
        return _clamp(math.tanh(diff / 900.0) * 95.0)

    return None


def extract_public_scores(
    public_state: dict[str, Any],
    participants: list[dict[str, Any]],
) -> dict[str, Any]:
    """Extract only already-public score summaries from a projected public state."""
    scores: dict[str, Any] = {}
    if isinstance(public_state.get("scores"), dict):
        scores["scores"] = deepcopy(public_state["scores"])
    if isinstance(public_state.get("points"), dict):
        scores["points"] = deepcopy(public_state["points"])
    if isinstance(public_state.get("stacks"), dict):
        scores["stacks"] = deepcopy(public_state["stacks"])
    if isinstance(public_state.get("players"), dict):
        player_scores: dict[str, Any] = {}
        for pid, info in public_state["players"].items():
            if not isinstance(info, dict):
                continue
            summary = {
                k: info[k]
                for k in ("score", "points", "prestige", "crowns", "cash", "chips", "vp")
                if isinstance(info.get(k), (int, float))
            }
            if summary:
                player_scores[str(pid)] = summary
        if player_scores:
            scores["players"] = player_scores
    if not scores and isinstance(public_state.get("board"), list):
        # For X/O piece-count games like Othello, include piece counts if meaningful.
        counts: dict[str, int] = {}
        for p in participants:
            tok = p.get("token")
            if isinstance(tok, str):
                counts[p["display_name"]] = sum(
                    cell == tok for row in public_state["board"] if isinstance(row, list) for cell in row
                )
        if any(counts.values()):
            scores["pieces"] = counts
    return scores


def record_room_snapshot(
    conn,
    room_id: str,
    revision: int,
    game_type: str,
    state: dict[str, Any],
    participants: list[dict[str, Any]],
    *,
    actor_player_id: str | None = None,
    action_label: str | None = None,
    move: dict[str, Any] | None = None,
    visible_to: list[str] | None = None,
    created_at: str | None = None,
) -> None:
    """Persist one authoritative revision snapshot inside the caller's transaction."""
    game = get_game(game_type)
    try:
        public = game.public_state(deepcopy(state), deepcopy(participants))
        scores = extract_public_scores(public, participants)
    except Exception:
        scores = {}
    try:
        engine_eval = evaluate_board_position(game_type, state, participants)
    except Exception:
        engine_eval = None
    conn.execute(
        """
        INSERT OR REPLACE INTO room_snapshots (
            room_id, revision, actor_player_id, action_label,
            move_json, visible_to_json, board_state_json,
            scores_json, engine_eval, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            room_id,
            revision,
            actor_player_id,
            action_label,
            json.dumps(move, ensure_ascii=False, separators=(",", ":")) if move is not None else None,
            json.dumps(sorted(visible_to), ensure_ascii=False, separators=(",", ":")) if visible_to is not None else None,
            json.dumps(state, ensure_ascii=False, separators=(",", ":")),
            json.dumps(scores, ensure_ascii=False, separators=(",", ":")) if scores else None,
            engine_eval,
            created_at or _now(),
        ),
    )


def _score_candidates_before_move(
    game_type: str,
    state_before: dict[str, Any],
    actor: dict[str, Any],
    participants: list[dict[str, Any]],
    limit: int = 3,
) -> list[dict[str, Any]]:
    """Compute top candidate legal actions + engine scores for a board position."""
    if game_type not in ENGINE_EVAL_GAMES:
        return []
    game = get_game(game_type)
    seat0_mark, _ = _seat_marks(participants)
    actor_sign = 1.0 if actor.get("token") == seat0_mark else -1.0
    try:
        legal = game.npc_legal_actions(deepcopy(state_before), deepcopy(actor), deepcopy(participants))
    except Exception:
        return []
    if not legal:
        return []
    # Cap candidate evaluation count for fast post-game analysis.
    sample = legal[:24]
    scored: list[tuple[float, dict[str, Any], str]] = []
    for action in sample:
        try:
            sim = deepcopy(state_before)
            applied = game.apply_action(sim, action, deepcopy(actor))
            nxt_state = applied.state if hasattr(applied, "state") else applied
            ev = evaluate_board_position(game_type, nxt_state, participants)
            if ev is None:
                continue
            label = game.format_action(state_before, action, actor)
            scored.append((ev * actor_sign, action, label))
        except Exception:
            continue
    scored.sort(key=lambda item: item[0], reverse=True)
    candidates: list[dict[str, Any]] = []
    for idx, (actor_ev, action, label) in enumerate(scored[:limit]):
        if actor_ev >= 80.0:
            reason = "直接奠定胜势或形成必胜局面"
        elif actor_ev >= 20.0:
            reason = "显著扩大局面优势并掌握主动权"
        elif actor_ev >= -10.0:
            reason = "稳健维持均势并有效化解对手威胁"
        else:
            reason = "当前局面下的最佳顽强防守选择"
        if idx == 0:
            reason = f"引擎首选：{reason}"
        candidates.append({
            "action": action,
            "label": label,
            "score": round(actor_ev, 1),
            "reason": reason,
        })
    return candidates


def _project_snapshot_frame(
    game,
    room: dict[str, Any],
    row: dict[str, Any],
    viewer: dict[str, Any],
    participants: list[dict[str, Any]],
    participant_by_id: dict[str, dict[str, Any]],
    interactions_by_rev: dict[int, list[dict[str, Any]]],
    is_final_terminal: bool,
) -> dict[str, Any]:
    raw_state = json.loads(row["board_state_json"])
    if is_final_terminal:
        public_state = game.terminal_public_state(deepcopy(raw_state), deepcopy(participants))
    else:
        public_state = game.public_state(deepcopy(raw_state), deepcopy(participants))
    private_state = game.private_state(deepcopy(raw_state), deepcopy(viewer), deepcopy(participants))

    visible_to = json.loads(row["visible_to_json"]) if row.get("visible_to_json") else None
    move_visible = visible_to is None or viewer["player_id"] in visible_to
    move_payload = json.loads(row["move_json"]) if (row.get("move_json") and move_visible) else None
    actor_id = row.get("actor_player_id")
    actor_info = participant_by_id.get(actor_id) if actor_id else None

    return {
        "revision": int(row["revision"]),
        "actor": (
            {
                "player_id": actor_info["player_id"],
                "display_name": actor_info["display_name"],
                "role": actor_info["role"],
                "participant_kind": actor_info.get("participant_kind"),
                "seat_index": actor_info.get("seat_index"),
                "token": actor_info.get("token"),
            }
            if actor_info
            else None
        ),
        "action_label": row.get("action_label") or ("开局" if int(row["revision"]) == 0 else "行动"),
        "move": move_payload,
        "board_state": public_state,
        "private_state": private_state,
        "scores": extract_public_scores(public_state, participants),
        "engine_eval": row.get("engine_eval"),
        "interactions": interactions_by_rev.get(int(row["revision"]), []),
        "created_at": row.get("created_at"),
    }


def get_room_replay(
    room: dict[str, Any],
    viewer_player_id: str,
    timeline: list[dict[str, Any]],
) -> dict[str, Any]:
    """Build viewer-safe step-by-step replay frames and attach any saved review."""
    participants = deepcopy(room.get("participants", []))
    participant_by_id = {p["player_id"]: p for p in participants}
    viewer = participant_by_id.get(viewer_player_id)
    if viewer is None:
        raise ValueError("viewer 不是该房间参与者")

    game = get_game(room["game_type"])
    is_terminal = room.get("status") in {"finished", "archived"}

    interactions_by_rev: dict[int, list[dict[str, Any]]] = {}
    for event in timeline:
        rev = int(event.get("revision_at_send", 0))
        interactions_by_rev.setdefault(rev, []).append({
            "sequence": event.get("sequence"),
            "event_type": event.get("event_type"),
            "sender": event.get("sender"),
            "text": event.get("text", ""),
            "move_label": event.get("move_label"),
            "created_at": event.get("created_at"),
        })

    conn = connect()
    try:
        rows = conn.execute(
            """
            SELECT revision, actor_player_id, action_label, move_json,
                   visible_to_json, board_state_json, scores_json,
                   engine_eval, created_at
            FROM room_snapshots
            WHERE room_id = ?
            ORDER BY revision ASC
            """,
            (room["room_id"],),
        ).fetchall()
        review_row = conn.execute(
            """
            SELECT summary, review_json, created_at, updated_at
            FROM room_reviews
            WHERE room_id = ? AND viewer_player_id = ?
            """,
            (room["room_id"], viewer_player_id),
        ).fetchone()
    finally:
        conn.close()

    frames: list[dict[str, Any]] = []
    if rows:
        last_rev = int(rows[-1]["revision"])
        for row in rows:
            row_dict = dict(row)
            frames.append(
                _project_snapshot_frame(
                    game,
                    room,
                    row_dict,
                    viewer,
                    participants,
                    participant_by_id,
                    interactions_by_rev,
                    is_final_terminal=is_terminal and int(row_dict["revision"]) == last_rev,
                )
            )
    else:
        # Legacy room fallback: expose only the current projected state safely.
        public_state = (
            game.terminal_public_state(deepcopy(room["board_state"]), deepcopy(participants))
            if is_terminal
            else game.public_state(deepcopy(room["board_state"]), deepcopy(participants))
        )
        private_state = game.private_state(
            deepcopy(room["board_state"]), deepcopy(viewer), deepcopy(participants)
        )
        frames.append({
            "revision": int(room.get("revision", 0)),
            "actor": None,
            "action_label": "当前局面（历史对局未记录逐步快照）",
            "move": None,
            "board_state": public_state,
            "private_state": private_state,
            "scores": extract_public_scores(public_state, participants),
            "engine_eval": evaluate_board_position(room["game_type"], room["board_state"], participants),
            "interactions": interactions_by_rev.get(int(room.get("revision", 0)), []),
            "created_at": room.get("updated_at"),
        })

    saved_review = None
    if review_row is not None:
        saved_review = json.loads(review_row["review_json"])

    return {
        "room_id": room["room_id"],
        "game_type": room["game_type"],
        "game_name": room.get("game_name", game.display_name),
        "category": game.category,
        "status": room["status"],
        "match_mode": room.get("match_mode", "human_ai"),
        "match_mode_label": room.get("match_mode_label", "人机陪玩"),
        "difficulty": room.get("difficulty", "casual"),
        "difficulty_label": room.get("difficulty_label", "休闲"),
        "winner": room.get("winner"),
        "winner_player_id": room.get("winner_player_id"),
        "result": room.get("result"),
        "participants": [
            {
                "player_id": p["player_id"],
                "display_name": p["display_name"],
                "role": p["role"],
                "participant_kind": p.get("participant_kind"),
                "seat_index": p.get("seat_index"),
                "token": p.get("token"),
            }
            for p in participants
        ],
        "viewer_player_id": viewer_player_id,
        "supports_engine_eval": room["game_type"] in ENGINE_EVAL_GAMES,
        "frame_count": len(frames),
        "frames": frames,
        "review": saved_review,
    }


async def _try_enrich_review_with_ai(
    replay: dict[str, Any],
    base_review: dict[str, Any],
) -> dict[str, Any] | None:
    """Optionally enrich review summary/advice using shared AI with viewer-safe data only."""
    players = shared_ai.configured_api_players()
    if not players or not shared_ai.shared_enabled():
        return None
    compact_frames = [
        {
            "revision": f["revision"],
            "actor": f["actor"]["display_name"] if f.get("actor") else "系统",
            "action": f["action_label"],
            "eval": f.get("engine_eval"),
            "chat": [i["text"] for i in f.get("interactions", []) if i.get("text")][:2],
        }
        for f in replay["frames"][:40]
    ]
    prompt = (
        "你是棋牌桌游复盘教练。仅根据以下对局公开与当前视角可见的复盘数据，给出简洁精准的中文复盘总结。\n"
        "严禁编造未公开的手牌、暗子或隐藏信息。\n"
        '只返回 JSON 对象：{"summary":"2-3句中文总评","extra_tip":"1句实战改进建议"}。\n'
        + json.dumps(
            {
                "game": replay["game_name"],
                "mode": replay["match_mode_label"],
                "difficulty": replay["difficulty_label"],
                "result": replay.get("result"),
                "turning_points": base_review.get("turning_points", [])[:3],
                "improvements": base_review.get("improvements", [])[:3],
                "frames": compact_frames,
            },
            ensure_ascii=False,
            separators=(",", ":"),
        )
    )
    body = json.dumps({"playerId": players[0]["id"], "prompt": prompt}, ensure_ascii=False).encode()
    try:
        response = await shared_ai.request_provider("POST", "platform-turn", content=body, timeout=20.0)
        if response.status_code != 200:
            return None
        decision = response.json().get("decision")
        if isinstance(decision, dict) and isinstance(decision.get("summary"), str) and decision["summary"].strip():
            return {
                "summary": decision["summary"].strip()[:400],
                "extra_tip": str(decision.get("extra_tip") or "").strip()[:240],
            }
    except Exception:
        return None
    return None


async def generate_room_review(
    room: dict[str, Any],
    viewer_player_id: str,
    timeline: list[dict[str, Any]],
    *,
    force: bool = False,
    use_ai: bool = True,
) -> dict[str, Any]:
    """Generate and persist a viewer-safe post-game review with key turning points."""
    if room.get("status") not in {"finished", "archived"}:
        raise ValueError("只有已结束的对局可以生成复盘报告")

    replay = get_room_replay(room, viewer_player_id, timeline)
    if not force and replay.get("review") is not None:
        return replay["review"]

    participants = deepcopy(room.get("participants", []))
    participant_by_id = {p["player_id"]: p for p in participants}
    seat0_mark, _ = _seat_marks(participants)
    frames = replay["frames"]

    # Load raw snapshots ONLY for board-game candidate evaluation (never leaked for hidden-info games).
    raw_by_rev: dict[int, dict[str, Any]] = {}
    if room["game_type"] in ENGINE_EVAL_GAMES:
        conn = connect()
        try:
            for row in conn.execute(
                "SELECT revision, board_state_json FROM room_snapshots WHERE room_id = ?",
                (room["room_id"],),
            ).fetchall():
                raw_by_rev[int(row["revision"])] = json.loads(row["board_state_json"])
        finally:
            conn.close()

    engine_curve: list[dict[str, Any]] = []
    swings: list[tuple[float, dict[str, Any], float, float]] = []
    highlights: list[dict[str, Any]] = []
    improvements: list[dict[str, Any]] = []

    for idx, frame in enumerate(frames):
        ev = frame.get("engine_eval")
        actor = frame.get("actor")
        if ev is not None:
            engine_curve.append({
                "revision": frame["revision"],
                "eval": ev,
                "actor_name": actor["display_name"] if actor else "开局",
                "action_label": frame["action_label"],
            })
        if idx == 0 or not actor:
            continue
        prev = frames[idx - 1]
        prev_ev = prev.get("engine_eval")
        if ev is not None and prev_ev is not None:
            delta = round(ev - prev_ev, 2)
            actor_sign = 1.0 if actor.get("token") == seat0_mark else -1.0
            actor_gain = round(delta * actor_sign, 2)
            if abs(delta) >= 8.0:
                swings.append((abs(delta), frame, prev_ev, ev))
            if actor_gain >= 12.0 or (idx == len(frames) - 1 and room.get("winner_player_id") == actor["player_id"]):
                highlights.append({
                    "revision": frame["revision"],
                    "actor": actor["display_name"],
                    "action_label": frame["action_label"],
                    "eval_delta": actor_gain,
                    "reason": (
                        "终局制胜一手，锁定胜利"
                        if idx == len(frames) - 1 and room.get("winner_player_id") == actor["player_id"]
                        else f"这一步为 {actor['display_name']} 带来了 +{actor_gain:.1f} 的引擎优势提升"
                    ),
                })
            if actor_gain <= -10.0:
                state_before = raw_by_rev.get(prev["revision"])
                actor_full = participant_by_id.get(actor["player_id"], actor)
                candidates = (
                    _score_candidates_before_move(
                        room["game_type"], state_before, actor_full, participants
                    )
                    if state_before is not None
                    else []
                )
                improvements.append({
                    "revision": frame["revision"],
                    "actor": actor["display_name"],
                    "played_label": frame["action_label"],
                    "eval_drop": abs(actor_gain),
                    "reason": f"落子「{frame['action_label']}」后局面评分下滑 {abs(actor_gain):.1f} 分，可考虑更主动的候选着法。",
                    "candidates": candidates,
                })

    swings.sort(key=lambda item: item[0], reverse=True)
    turning_points: list[dict[str, Any]] = []
    for abs_delta, frame, prev_ev, cur_ev in swings[:4]:
        actor_name = frame["actor"]["display_name"] if frame.get("actor") else "系统"
        turning_points.append({
            "revision": frame["revision"],
            "actor": actor_name,
            "action_label": frame["action_label"],
            "eval_before": prev_ev,
            "eval_after": cur_ev,
            "delta": round(cur_ev - prev_ev, 2),
            "reason": f"第 {frame['revision']} 步（{actor_name}：{frame['action_label']}）引发了 {abs_delta:.1f} 分的局势大波动。",
        })

    # Non-board / even-game fallback so every finished game gets useful turning points & highlights.
    if not turning_points and len(frames) > 1:
        mid_idx = max(1, len(frames) // 2)
        for pick_idx in sorted({mid_idx, len(frames) - 1}):
            f = frames[pick_idx]
            actor_name = f["actor"]["display_name"] if f.get("actor") else "系统"
            turning_points.append({
                "revision": f["revision"],
                "actor": actor_name,
                "action_label": f["action_label"],
                "eval_before": frames[pick_idx - 1].get("engine_eval"),
                "eval_after": f.get("engine_eval"),
                "delta": None,
                "reason": (
                    f"第 {f['revision']} 步进入决胜收官阶段（{actor_name}：{f['action_label']}）。"
                    if pick_idx == len(frames) - 1
                    else f"第 {f['revision']} 步为中盘关键节点（{actor_name}：{f['action_label']}）。"
                ),
            })

    if not highlights and len(frames) > 1:
        last_frame = frames[-1]
        actor_name = last_frame["actor"]["display_name"] if last_frame.get("actor") else "双方"
        highlights.append({
            "revision": last_frame["revision"],
            "actor": actor_name,
            "action_label": last_frame["action_label"],
            "eval_delta": None,
            "reason": (
                f"第 {last_frame['revision']} 步稳健收官，双方达成均势和棋。"
                if room.get("winner") == "draw"
                else f"第 {last_frame['revision']} 步由 {actor_name} 执行「{last_frame['action_label']}」完成终局。"
            ),
        })

    if not improvements and len(frames) > 2:
        # Pick a representative mid-game move for constructive candidate review.
        mid_idx = max(1, len(frames) // 2)
        f = frames[mid_idx]
        prev = frames[mid_idx - 1]
        actor = f.get("actor")
        candidates = []
        if actor and prev["revision"] in raw_by_rev:
            candidates = _score_candidates_before_move(
                room["game_type"],
                raw_by_rev[prev["revision"]],
                participant_by_id.get(actor["player_id"], actor),
                participants,
            )
        improvements.append({
            "revision": f["revision"],
            "actor": actor["display_name"] if actor else "选手",
            "played_label": f["action_label"],
            "eval_drop": 0.0,
            "reason": "整局失误较少，可结合中盘关键步的候选着法进一步比较不同路线。",
            "candidates": candidates,
        })

    winner_id = room.get("winner_player_id")
    winner_name = participant_by_id.get(winner_id, {}).get("display_name") if winner_id else None
    outcome_text = (
        "双方握手言和"
        if room.get("winner") == "draw"
        else (f"{winner_name} 获胜" if winner_name else "对局已结束")
    )
    move_count = max(0, len(frames) - 1)
    summary = (
        f"本局为【{replay['game_name']}】{replay['match_mode_label']}（{replay['difficulty_label']}），"
        f"共进行 {move_count} 步，最终{outcome_text}。"
        f"已识别 {len(turning_points)} 个关键转折点与 {len(improvements)} 处可重点复盘的回合。"
    )

    review_payload: dict[str, Any] = {
        "room_id": room["room_id"],
        "viewer_player_id": viewer_player_id,
        "summary": summary,
        "turning_points": turning_points[:4],
        "highlights": highlights[:4],
        "improvements": improvements[:4],
        "engine_curve": engine_curve,
        "source": "engine_heuristic",
        "generated_at": _now(),
    }

    if use_ai:
        enriched = await _try_enrich_review_with_ai(replay, review_payload)
        if enriched:
            review_payload["summary"] = enriched["summary"]
            if enriched.get("extra_tip"):
                review_payload["ai_tip"] = enriched["extra_tip"]
            review_payload["source"] = "ai"

    now = _now()
    with write_transaction() as conn:
        conn.execute(
            """
            INSERT INTO room_reviews (
                room_id, viewer_player_id, summary, review_json, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(room_id, viewer_player_id) DO UPDATE SET
                summary = excluded.summary,
                review_json = excluded.review_json,
                updated_at = excluded.updated_at
            """,
            (
                room["room_id"],
                viewer_player_id,
                review_payload["summary"],
                json.dumps(review_payload, ensure_ascii=False, separators=(",", ":")),
                now,
                now,
            ),
        )
    return review_payload
