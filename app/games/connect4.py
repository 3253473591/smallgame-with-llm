from typing import Any

from ..difficulty import get_difficulty_spec, pick_scored_action
from .base import GamePlugin, MoveResult


class Connect4(GamePlugin):
    supports_npcs = True
    uses_local_npc_strategy = True
    supports_stakes = True
    mcp_immediate_public_events = True
    game_type = "connect4"
    display_name = "四子连珠"
    category = "board"
    rules_text = (
        "【目标】\n"
        "抢先把自己的四枚棋子连成一线。\n\n"
        "【行动】\n"
        "双方在 7 列×6 行棋盘上轮流选择一列；棋子受重力落到该列最低的空位。\n\n"
        "【胜负】\n"
        "最先在横、竖或斜线方向形成连续四子者获胜；棋盘下满且无人四连则和棋。"
    )
    move_format = (
        '只需选择零起始列号：{"move":{"col":3}}；col 为 0–6，不传 row。'
    )

    def initial_state(self) -> dict[str, Any]:
        return {
            "size": 7,
            "rows": 6,
            "cols": 7,
            "board": [[None for _ in range(7)] for _ in range(6)],
        }

    @staticmethod
    def _column(move: dict[str, Any]) -> int:
        if set(move) != {"col"}:
            raise ValueError("四子连珠只接受 col 列号")
        col = move.get("col")
        if isinstance(col, bool) or not isinstance(col, int):
            raise ValueError("col 必须是整数")
        if not 0 <= col < 7:
            raise ValueError("列号越界：col 必须在 0 到 6 之间")
        return col

    def validate_move(
        self, state: dict[str, Any], move: dict[str, Any], mark: str
    ) -> None:
        col = self._column(move)
        if state["board"][0][col] is not None:
            raise ValueError("该列已经下满")

    def apply_move(
        self, state: dict[str, Any], move: dict[str, Any], mark: str
    ) -> MoveResult:
        col = self._column(move)
        row = next(row for row in range(5, -1, -1) if state["board"][row][col] is None)
        state["board"][row][col] = mark
        state["last_move"] = {"row": row, "col": col, "mark": mark}
        return MoveResult(
            state,
            public_event={"connect4_delta": {"row": row}},
        )

    def check_winner(self, state: dict[str, Any]) -> str | None:
        board = state["board"]
        for row in range(6):
            for col in range(7):
                mark = board[row][col]
                if mark is None:
                    continue
                for dr, dc in ((0, 1), (1, 0), (1, 1), (1, -1)):
                    end_row, end_col = row + 3 * dr, col + 3 * dc
                    if 0 <= end_row < 6 and 0 <= end_col < 7 and all(
                        board[row + step * dr][col + step * dc] == mark
                        for step in range(4)
                    ):
                        return mark
        if all(cell is not None for row in board for cell in row):
            return "draw"
        return None

    def format_move(
        self, state: dict[str, Any], move: dict[str, Any], mark: str
    ) -> str:
        return f"第 {self._column(move) + 1} 列"

    def npc_legal_actions(
        self,
        state: dict[str, Any],
        actor: dict[str, Any],
        participants: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        del actor, participants
        board = state["board"]
        return [{"col": col} for col in range(7) if board[0][col] is None]

    @staticmethod
    def _drop_row(board: list[list[str | None]], col: int) -> int | None:
        for row in range(5, -1, -1):
            if board[row][col] is None:
                return row
        return None

    @staticmethod
    def _has_four(board: list[list[str | None]], mark: str) -> bool:
        for r in range(6):
            for c in range(7):
                if board[r][c] != mark:
                    continue
                for dr, dc in ((0, 1), (1, 0), (1, 1), (1, -1)):
                    er, ec = r + 3 * dr, c + 3 * dc
                    if 0 <= er < 6 and 0 <= ec < 7 and all(
                        board[r + k * dr][c + k * dc] == mark for k in range(4)
                    ):
                        return True
        return False

    @staticmethod
    def _eval_board(board: list[list[str | None]], my_mark: str, opp_mark: str) -> float:
        score = 0.0
        for r in range(6):
            if board[r][3] == my_mark:
                score += 3.0
            elif board[r][3] == opp_mark:
                score -= 2.5

        def score_window(window: list[str | None]) -> float:
            mine = window.count(my_mark)
            opp = window.count(opp_mark)
            empty = window.count(None)
            if mine == 4:
                return 1000.0
            if opp == 4:
                return -1000.0
            if mine == 3 and empty == 1:
                return 12.0
            if mine == 2 and empty == 2:
                return 3.0
            if opp == 3 and empty == 1:
                return -14.0
            if opp == 2 and empty == 2:
                return -2.5
            return 0.0

        for r in range(6):
            for c in range(4):
                score += score_window([board[r][c + k] for k in range(4)])
        for c in range(7):
            for r in range(3):
                score += score_window([board[r + k][c] for k in range(4)])
        for r in range(3):
            for c in range(4):
                score += score_window([board[r + k][c + k] for k in range(4)])
                score += score_window([board[r + 3 - k][c + k] for k in range(4)])
        return score

    @classmethod
    def _alphabeta(
        cls,
        board: list[list[str | None]],
        depth: int,
        alpha: float,
        beta: float,
        maximizing: bool,
        my_mark: str,
        opp_mark: str,
    ) -> float:
        if cls._has_four(board, my_mark):
            return 10000.0 + depth
        if cls._has_four(board, opp_mark):
            return -10000.0 - depth
        cols = [c for c in (3, 2, 4, 1, 5, 0, 6) if board[0][c] is None]
        if not cols:
            return 0.0
        if depth == 0:
            return cls._eval_board(board, my_mark, opp_mark)
        if maximizing:
            value = -1e9
            for col in cols:
                row = cls._drop_row(board, col)
                assert row is not None
                board[row][col] = my_mark
                value = max(value, cls._alphabeta(board, depth - 1, alpha, beta, False, my_mark, opp_mark))
                board[row][col] = None
                alpha = max(alpha, value)
                if alpha >= beta:
                    break
            return value
        value = 1e9
        for col in cols:
            row = cls._drop_row(board, col)
            assert row is not None
            board[row][col] = opp_mark
            value = min(value, cls._alphabeta(board, depth - 1, alpha, beta, True, my_mark, opp_mark))
            board[row][col] = None
            beta = min(beta, value)
            if alpha >= beta:
                break
        return value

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
        my_mark = actor["token"]
        opp_mark = "O" if my_mark == "X" else "X"
        spec = get_difficulty_spec(difficulty)
        depth = {"casual": 1, "advanced": 2, "expert": 3, "extreme": 4}[spec.id]
        board = [row[:] for row in state["board"]]
        scored: list[tuple[float, dict[str, Any]]] = []
        for action in legal:
            col = action["col"]
            row = self._drop_row(board, col)
            assert row is not None
            board[row][col] = my_mark
            score = self._alphabeta(board, depth - 1, -1e9, 1e9, False, my_mark, opp_mark)
            board[row][col] = None
            center_bonus = (3 - abs(3 - col)) * 0.15
            scored.append((score + center_bonus, action))
        return pick_scored_action(scored, spec.id)
