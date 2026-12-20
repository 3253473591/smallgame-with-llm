"""Authoritative difficulty levels, match modes, and AI pacing/budget profiles."""

from __future__ import annotations

from dataclasses import dataclass
import secrets
from typing import Any, Sequence


DIFFICULTY_ORDER = ("casual", "advanced", "expert", "extreme")
MATCH_MODE_ORDER = ("human_ai", "ai_vs_ai")


@dataclass(frozen=True)
class DifficultySpec:
    id: str
    label: str
    behavior: str
    prompt_guidance: str
    temperature: float
    max_tokens_scale: float
    reasoning_effort: str
    search_depth: int
    mistake_rate: float
    top_k_candidates: int
    shortlist_limit: int


@dataclass(frozen=True)
class MatchModeSpec:
    id: str
    label: str
    enabled: tuple[str, ...]
    disabled: tuple[str, ...]
    default: str
    pacing_delay_seconds: float


DIFFICULTY_SPECS: dict[str, DifficultySpec] = {
    "casual": DifficultySpec(
        id="casual",
        label="休闲",
        behavior="轻松陪玩，适度容错",
        prompt_guidance=(
            "当前对局难度为【休闲】（轻松陪玩，适度容错）。"
            "保持自然友好的陪玩体验，优先选择直观、合理的常规动作，不必过度算计或极限压迫对手；"
            "仍必须遵守规则且不故意送分或乱走明显违背常识的坏棋。"
        ),
        temperature=0.65,
        max_tokens_scale=0.6,
        reasoning_effort="low",
        search_depth=1,
        mistake_rate=0.35,
        top_k_candidates=4,
        shortlist_limit=24,
    ),
    "advanced": DifficultySpec(
        id="advanced",
        label="进阶",
        behavior="有策略性和挑战性",
        prompt_guidance=(
            "当前对局难度为【进阶】（有策略性和挑战性）。"
            "请兼顾攻防与中短期收益，主动把握关键机会并防范对手明显威胁，给出稳健且有挑战性的决策。"
        ),
        temperature=0.35,
        max_tokens_scale=0.85,
        reasoning_effort="medium",
        search_depth=2,
        mistake_rate=0.12,
        top_k_candidates=2,
        shortlist_limit=40,
    ),
    "expert": DifficultySpec(
        id="expert",
        label="专家",
        behavior="充分发挥模型推理能力",
        prompt_guidance=(
            "当前对局难度为【专家】（充分发挥模型推理能力）。"
            "请基于当前可见局势进行严密计算、概率估计与多步规划，全力选择胜率最高的合法动作。"
        ),
        temperature=0.1,
        max_tokens_scale=1.0,
        reasoning_effort="high",
        search_depth=4,
        mistake_rate=0.0,
        top_k_candidates=1,
        shortlist_limit=64,
    ),
    "extreme": DifficultySpec(
        id="extreme",
        label="极限",
        behavior="最高可用推理强度及适用的游戏引擎强度",
        prompt_guidance=(
            "当前对局难度为【极限】（最高可用推理强度）。"
            "请进行最深度的战术与残局推演、严防陷阱并精确计算对手最佳应对，追求最优解。"
        ),
        temperature=0.0,
        max_tokens_scale=1.25,
        reasoning_effort="high",
        search_depth=5,
        mistake_rate=0.0,
        top_k_candidates=1,
        shortlist_limit=64,
    ),
}

MATCH_MODE_SPECS: dict[str, MatchModeSpec] = {
    "human_ai": MatchModeSpec(
        id="human_ai",
        label="人机陪玩",
        enabled=("casual", "advanced", "expert", "extreme"),
        disabled=(),
        default="casual",
        pacing_delay_seconds=2.0,
    ),
    "ai_vs_ai": MatchModeSpec(
        id="ai_vs_ai",
        label="AI 对弈",
        enabled=("expert", "extreme"),
        disabled=("casual", "advanced"),
        default="expert",
        pacing_delay_seconds=0.45,
    ),
}


def get_difficulty_spec(difficulty: str | None) -> DifficultySpec:
    key = (difficulty or "casual").strip().lower()
    if key not in DIFFICULTY_SPECS:
        raise ValueError(f"不支持的难度档位：{difficulty}")
    return DIFFICULTY_SPECS[key]


def get_match_mode_spec(match_mode: str | None) -> MatchModeSpec:
    key = (match_mode or "human_ai").strip().lower()
    if key not in MATCH_MODE_SPECS:
        raise ValueError(f"不支持的对局模式：{match_mode}")
    return MATCH_MODE_SPECS[key]


def normalize_match_mode_and_difficulty(
    match_mode: str | None = None,
    difficulty: str | None = None,
) -> tuple[str, str]:
    """Validate and resolve (match_mode, difficulty) against the authoritative matrix."""
    mode_spec = get_match_mode_spec(match_mode or "human_ai")
    if difficulty is None or not str(difficulty).strip():
        return mode_spec.id, mode_spec.default
    diff_spec = get_difficulty_spec(str(difficulty))
    if diff_spec.id not in mode_spec.enabled:
        allowed_labels = "、".join(
            DIFFICULTY_SPECS[level].label for level in mode_spec.enabled
        )
        raise ValueError(
            f"{mode_spec.label}模式不支持「{diff_spec.label}」难度，仅允许：{allowed_labels}"
        )
    return mode_spec.id, diff_spec.id


def difficulty_catalog() -> dict[str, Any]:
    """Return the JSON-serializable mode and difficulty matrix for frontend clients."""
    return {
        "levels": [
            {
                "id": DIFFICULTY_SPECS[level].id,
                "label": DIFFICULTY_SPECS[level].label,
                "behavior": DIFFICULTY_SPECS[level].behavior,
            }
            for level in DIFFICULTY_ORDER
        ],
        "modes": {
            mode_id: {
                "id": MATCH_MODE_SPECS[mode_id].id,
                "label": MATCH_MODE_SPECS[mode_id].label,
                "enabled": list(MATCH_MODE_SPECS[mode_id].enabled),
                "disabled": list(MATCH_MODE_SPECS[mode_id].disabled),
                "default": MATCH_MODE_SPECS[mode_id].default,
            }
            for mode_id in MATCH_MODE_ORDER
        },
    }


def pick_scored_action(
    scored_actions: Sequence[tuple[float, dict[str, Any]]],
    difficulty: str = "casual",
) -> dict[str, Any]:
    """Select an action from (score, action) pairs according to difficulty."""
    if not scored_actions:
        raise ValueError("scored_actions 不能为空")
    spec = get_difficulty_spec(difficulty)
    ordered = sorted(scored_actions, key=lambda item: item[0], reverse=True)
    best_score = ordered[0][0]
    if spec.id in {"expert", "extreme"} or len(ordered) == 1:
        top_ties = [action for score, action in ordered if score >= best_score - 1e-6]
        return top_ties[secrets.randbelow(len(top_ties))]
    # Casual and advanced introduce controlled imperfection from top candidates.
    roll = secrets.randbelow(1000) / 1000.0
    if roll >= spec.mistake_rate:
        pool_size = 1 if spec.id == "advanced" else min(2, len(ordered))
    else:
        pool_size = min(spec.top_k_candidates, len(ordered))
    pool = [action for _score, action in ordered[: max(1, pool_size)]]
    return pool[secrets.randbelow(len(pool))]

