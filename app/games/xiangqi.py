from typing import Any

from ..difficulty import get_difficulty_spec, pick_scored_action
from .base import GamePlugin, MoveResult
from .xiangqi_engine import XiangqiEngineError, engine_apply, engine_state


class Xiangqi(GamePlugin):
    min_players = 2
    max_players = 2
    allowed_player_counts = (2,)
    recommended_players = 2
    supports_npcs = True
    uses_local_npc_strategy = True
    supports_stakes = True
    mcp_immediate_public_events = True
    game_type = "xiangqi"
    display_name = "象棋"
    category = "board"
    rules_text = (
        "【目标】\n"
        "将死对方将帅，或让对方轮到行动时无棋可走。\n\n"
        "【行动】\n"
        "象棋使用 9 路 10 行棋盘，红方先行。\n"
        "- 车走直线；马走日且受马腿限制；象走田且受象眼限制，并且不能过河。\n"
        "- 士与将帅限于九宫；炮不吃子时走法同车，吃子时必须隔恰好一个炮架。\n"
        "- 兵卒过河前只能前进，过河后可以横走但不能后退。\n\n"
        "【特殊规则】\n"
        "不能走出让己方将帅受攻或双方将帅照面的着法。本版不裁决竞赛级长将长捉责任，"
        "也不以简单的三次重复直接判和。\n\n"
        "【胜负】\n"
        "将死或无合法着法（困毙）均判负。连续 120 手未发生吃子时自动和棋；盘面只剩"
        "将帅与士、象且没有车、马、炮、兵卒时按本版引擎判子力不足和棋。"
    )
    move_format = (
        '移动使用零起始起终点：{"move":{"from_row":9,"from_col":0,'
        '"to_row":8,"to_col":0}}；row 自黑方底线向红方底线为 0–9，col 为 0–8。'
    )
    piece_names = {
        "r": {
            "r": "车", "n": "马", "b": "相", "a": "仕",
            "k": "帅", "c": "炮", "p": "兵",
        },
        "b": {
            "r": "车", "n": "马", "b": "象", "a": "士",
            "k": "将", "c": "炮", "p": "卒",
        },
    }

    @staticmethod
    def _mark_for_color(color: str) -> str:
        if color == "r":
            return "X"
        if color == "b":
            return "O"
        raise ValueError("规则引擎返回了未知棋子颜色")

    @staticmethod
    def _coords(move: dict[str, Any]) -> tuple[int, int, int, int]:
        keys = ("from_row", "from_col", "to_row", "to_col")
        values = tuple(move.get(key) for key in keys)
        if any(
            isinstance(value, bool) or not isinstance(value, int)
            for value in values
        ):
            raise ValueError("from_row、from_col、to_row、to_col 必须是整数")
        from_row, from_col, to_row, to_col = values
        if not (
            0 <= from_row < 10 and 0 <= to_row < 10
            and 0 <= from_col < 9 and 0 <= to_col < 9
        ):
            raise ValueError("坐标越界：row 为 0–9，col 为 0–8")
        if (from_row, from_col) == (to_row, to_col):
            raise ValueError("起点和落点不能相同")
        return from_row, from_col, to_row, to_col

    @classmethod
    def _iccs(cls, move: dict[str, Any]) -> str:
        from_row, from_col, to_row, to_col = cls._coords(move)
        return (
            f"{chr(ord('a') + from_col)}{9 - from_row}"
            f"{chr(ord('a') + to_col)}{9 - to_row}"
        )

    @staticmethod
    def _with_metadata(engine: dict[str, Any]) -> dict[str, Any]:
        return {
            "size": 10,
            "rows": 10,
            "cols": 9,
            "board_kind": "xiangqi",
            **engine,
        }

    def initial_state(self) -> dict[str, Any]:
        try:
            return self._with_metadata(engine_state())
        except XiangqiEngineError as exc:
            raise ValueError(str(exc)) from exc

    def initialize(self, participants: list[dict[str, Any]]) -> dict[str, Any]:
        kinds = [item.get("participant_kind") for item in participants]
        if len(kinds) != 2 or any(kind not in {"human", "bound_machine", "system_npc"} for kind in kinds):
            raise ValueError("象棋固定需要 2 名参与者")
        return self.initial_state()

    def mcp_snapshot_state(
        self,
        public_state: dict[str, Any],
        viewer: dict[str, Any],
        participants: list[dict[str, Any]],
    ) -> dict[str, Any]:
        snapshot = super().mcp_snapshot_state(
            public_state, viewer, participants
        )
        snapshot["legal_moves"] = self._mcp_legal_moves(snapshot)
        return snapshot

    @staticmethod
    def _mcp_legal_moves(state: dict[str, Any]) -> list[dict[str, Any]]:
        return [
            {
                key: move[key]
                for key in ("from_row", "from_col", "to_row", "to_col")
            }
            for move in state.get("legal_moves", [])
        ]

    def mcp_bootstrap_state(
        self,
        public_state: dict[str, Any],
        viewer: dict[str, Any],
        participants: list[dict[str, Any]],
    ) -> dict[str, Any]:
        bootstrap = super().mcp_bootstrap_state(
            public_state, viewer, participants
        )
        bootstrap["legal_moves"] = self._mcp_legal_moves(bootstrap)
        return bootstrap

    def state_from_fen(self, fen: str) -> dict[str, Any]:
        """Build a test/admin position through the authoritative engine."""
        try:
            return self._with_metadata(engine_state(fen))
        except XiangqiEngineError as exc:
            raise ValueError(str(exc)) from exc

    def validate_move(
        self, state: dict[str, Any], move: dict[str, Any], mark: str
    ) -> None:
        from_row, from_col, to_row, to_col = self._coords(move)
        expected_mark = self._mark_for_color(state["turn_color"])
        if mark != expected_mark:
            raise ValueError("当前行动者与规则引擎行棋方不一致")
        piece = state["board"][from_row][from_col]
        if piece is None:
            raise ValueError("起点没有棋子")
        color, _piece_type = piece.split(":", 1)
        if self._mark_for_color(color) != mark:
            raise ValueError("只能移动自己的棋子")
        wanted = (from_row, from_col, to_row, to_col)
        legal = any(
            (
                item.get("from_row"), item.get("from_col"),
                item.get("to_row"), item.get("to_col"),
            ) == wanted
            for item in state.get("legal_moves", [])
        )
        if not legal:
            raise ValueError("该走法不合法，或会令己方将帅受攻")

    def apply_move(
        self, state: dict[str, Any], move: dict[str, Any], mark: str
    ) -> MoveResult:
        self.validate_move(state, move, mark)
        from_row, from_col, to_row, to_col = self._coords(move)
        origin = state["board"][from_row][from_col]
        captured = state["board"][to_row][to_col]
        iccs = self._iccs(move)
        try:
            engine, applied = engine_apply(state["fen"], iccs)
        except XiangqiEngineError as exc:
            raise ValueError(str(exc)) from exc
        updated = self._with_metadata(engine)
        updated["move_history"] = [*state.get("move_history", []), iccs]
        updated["last_move"] = {
            "from_row": from_row,
            "from_col": from_col,
            "to_row": to_row,
            "to_col": to_col,
            "mark": mark,
            "piece": origin,
            "captured": captured,
            "iccs": applied.get("iccs", iccs),
        }
        note = ""
        if updated["in_checkmate"]:
            updated["winner_mark"] = mark
            updated["terminal_reason"] = "checkmate"
            note = "将死，对局结束。"
        elif updated["in_stalemate"]:
            updated["winner_mark"] = mark
            updated["terminal_reason"] = "stalemate"
            note = "对方无合法着法，困毙判负。"
        elif updated["in_draw"]:
            updated["winner_mark"] = "draw"
            reason = str(updated.get("draw_reason") or "draw")
            updated["terminal_reason"] = reason
            note = (
                "连续 120 手未吃子，自动和棋。"
                if reason == "sixty_move_no_capture"
                else "子力不足，自动和棋。"
                if reason == "insufficient_material"
                else "规则引擎判定和棋。"
            )
        elif updated["in_check"]:
            note = "将军。"
        return MoveResult(
            updated,
            note=note,
            public_event=(
                {"xiangqi_delta": {"captured": captured}}
                if captured is not None else None
            ),
        )

    def check_winner(self, state: dict[str, Any]) -> str | None:
        winner = state.get("winner_mark")
        return winner if winner in {"X", "O", "draw"} else None

    def format_move(
        self, state: dict[str, Any], move: dict[str, Any], mark: str
    ) -> str:
        from_row, from_col, to_row, to_col = self._coords(move)
        value = state["board"][from_row][from_col]
        name = "棋子"
        if value:
            color, piece_type = value.split(":", 1)
            name = self.piece_names.get(color, {}).get(piece_type, name)
        start = f"{chr(ord('A') + from_col)}{from_row + 1}"
        end = f"{chr(ord('A') + to_col)}{to_row + 1}"
        return f"{name} {start}→{end}"

    _PIECE_VALUES = {
        "k": 10000.0,
        "r": 900.0,
        "c": 450.0,
        "n": 400.0,
        "a": 200.0,
        "b": 200.0,
        "p": 100.0,
    }

    def npc_legal_actions(
        self,
        state: dict[str, Any],
        actor: dict[str, Any],
        participants: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        del actor, participants
        return self._mcp_legal_moves(state)

    def choose_local_npc_action(
        self,
        state: dict[str, Any],
        actor: dict[str, Any],
        participants: list[dict[str, Any]],
        difficulty: str = "casual",
    ) -> dict[str, Any]:
        legal = self.npc_legal_actions(state, actor, participants)
        if len(legal) == 1:
            return legal[0]
        spec = get_difficulty_spec(difficulty)
        board = state["board"]
        turn_color = state["turn_color"]
        scored: list[tuple[float, dict[str, Any]]] = []
        for move in legal:
            fr, fc, tr, tc = move["from_row"], move["from_col"], move["to_row"], move["to_col"]
            origin = board[fr][fc] or ""
            target = board[tr][tc]
            piece_type = origin.split(":", 1)[1] if ":" in origin else "p"
            score = 0.0
            if target is not None and ":" in target:
                cap_type = target.split(":", 1)[1]
                score += self._PIECE_VALUES.get(cap_type, 100.0) * 1.2
            # Reward advancing pieces and central control.
            if turn_color == "r":
                advance = fr - tr
                crossed = tr <= 4
            else:
                advance = tr - fr
                crossed = tr >= 5
            if piece_type in {"r", "n", "c", "p"}:
                score += advance * (18.0 if piece_type == "p" else 8.0)
                if piece_type == "p" and crossed:
                    score += 45.0
                score += (4 - abs(4 - tc)) * 4.0
            scored.append((score, move))
        if spec.id in {"expert", "extreme"} and state.get("fen"):
            top_moves = sorted(scored, key=lambda item: item[0], reverse=True)[:10]
            refined: list[tuple[float, dict[str, Any]]] = []
            for base_score, move in top_moves:
                try:
                    nxt = engine_apply(state["fen"], self._iccs(move))
                except XiangqiEngineError:
                    refined.append((base_score, move))
                    continue
                bonus = 0.0
                if nxt.get("in_checkmate") or nxt.get("in_stalemate"):
                    bonus += 50000.0
                elif nxt.get("in_check"):
                    bonus += 90.0
                # Penalize hanging our moved piece to an opponent recapture.
                nxt_board = nxt.get("board") or []
                tr, tc = move["to_row"], move["to_col"]
                moved_piece = nxt_board[tr][tc] if 0 <= tr < len(nxt_board) else None
                moved_val = (
                    self._PIECE_VALUES.get(moved_piece.split(":", 1)[1], 100.0)
                    if isinstance(moved_piece, str) and ":" in moved_piece
                    else 0.0
                )
                for om in nxt.get("legal_moves", []):
                    if om["to_row"] == tr and om["to_col"] == tc:
                        bonus -= moved_val * 0.85
                        break
                refined.append((base_score + bonus, move))
            return pick_scored_action(refined, spec.id)
        return pick_scored_action(scored, spec.id)
