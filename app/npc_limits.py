"""Persisted unattended-play budgets, independent of scheduler worker lifetime."""

NPC_UNATTENDED_ROUNDS = 2
# AI-vs-AI rooms have no human seat to reset the unattended counter. Keep a
# generous turn fuse so full games finish naturally while still preventing
# runaway infinite loops.
AI_VS_AI_MAX_UNATTENDED_TURNS = 400
# A Monopoly turn can develop 22 properties through 5 levels (110 builds),
# redeem/mortgage 28 properties, and resolve auctions, debts and card choices.
# Leave ample headroom; this is a state-machine fuse, never a gameplay rule.
MAX_NPC_ACTIONS_PER_TURN = 512


def is_ai_vs_ai_room(room: dict) -> bool:
    if room.get("match_mode") == "ai_vs_ai":
        return True
    participants = [
        p for p in room.get("participants", [])
        if p.get("join_status") == "joined"
        and p.get("active", True)
        and p.get("activity_state", "active") == "active"
    ]
    return bool(participants) and all(
        p.get("participant_kind") == "system_npc" for p in participants
    )


def unattended_turn_limit(room: dict) -> int:
    if is_ai_vs_ai_room(room):
        return AI_VS_AI_MAX_UNATTENDED_TURNS
    return NPC_UNATTENDED_ROUNDS * sum(
        p.get("join_status") == "joined"
        and p.get("active", True)
        and p.get("activity_state", "active") == "active"
        for p in room.get("participants", [])
    )


def npc_budget_exhausted(room: dict, *, max_actions: int = MAX_NPC_ACTIONS_PER_TURN) -> bool:
    return (
        room.get("npc_unattended_turns", 0) >= unattended_turn_limit(room)
        or room.get("npc_turn_actions", 0) >= max_actions
    )


def reset_npc_budget(conn, room_id: str) -> None:
    conn.execute(
        "UPDATE rooms SET npc_unattended_turns = 0, npc_turn_actions = 0 WHERE room_id = ?",
        (room_id,),
    )
