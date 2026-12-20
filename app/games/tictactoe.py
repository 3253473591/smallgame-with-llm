from typing import Any

from ..difficulty import get_difficulty_spec, pick_scored_action
from .base import GamePlugin, move_coordinates


class TicTacToe(GamePlugin):
    supports_npcs = True
    uses_local_npc_strategy = True
    supports_stakes = True
    game_type = "tictactoe"
    display_name = "井字棋"
    category = "board"
    rules_text = (
        "【目标】\n"
        "抢先把自己的三个记号连成一线。\n\n"
        "【行动】\n"
        "双方在 3×3 棋盘上轮流选择一个空格，放下自己的记号。\n\n"
        "【胜负】\n"
        "最先在横、竖或斜线上连成三个相同记号者获胜；棋盘填满且无人连成三子则和棋。"
    )
    move_format = (
        '落子参数使用零起始坐标：{"move":{"row":0,"col":0}}；'
        "row 自上而下为 0–2，col 自左而右为 0–2。"
    )

    def initial_state(self) -> dict[str, Any]:
        return {"size": 3, "board": [[None for _ in range(3)] for _ in range(3)]}

    def validate_move(
        self, state: dict[str, Any], move: dict[str, Any], mark: str
    ) -> None:
        row, col = move_coordinates(move, 3)
        if state["board"][row][col] is not None:
            raise ValueError("该位置已有棋子")

    def apply_move(
        self, state: dict[str, Any], move: dict[str, Any], mark: str
    ) -> dict[str, Any]:
        row, col = move_coordinates(move, 3)
        state["board"][row][col] = mark
        state["last_move"] = {"row": row, "col": col, "mark": mark}
        return state

    def check_winner(self, state: dict[str, Any]) -> str | None:
        board = state["board"]
        lines = list(board)
        lines.extend([[board[r][c] for r in range(3)] for c in range(3)])
        lines.append([board[i][i] for i in range(3)])
        lines.append([board[i][2 - i] for i in range(3)])
        for line in lines:
            if line[0] is not None and line.count(line[0]) == 3:
                return line[0]
        if all(cell is not None for row in board for cell in row):
            return "draw"
        return None

    def npc_legal_actions(
        self,
        state: dict[str, Any],
        actor: dict[str, Any],
        participants: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        del actor, participants
        board = state["board"]
        return [
            {"row": r, "col": c}
            for r in range(3)
            for c in range(3)
            if board[r][c] is None
        ]

    @staticmethod
    def _minimax(
        board: list[list[str | None]],
        turn: str,
        my_mark: str,
        opp_mark: str,
        depth: int,
        max_depth: int,
    ) -> float:
        lines = list(board)
        lines.extend([[board[r][c] for r in range(3)] for c in range(3)])
        lines.append([board[i][i] for i in range(3)])
        lines.append([board[i][2 - i] for i in range(3)])
        for line in lines:
            if line[0] is not None and line.count(line[0]) == 3:
                return (10.0 - depth) if line[0] == my_mark else (depth - 10.0)
        empties = [(r, c) for r in range(3) for c in range(3) if board[r][c] is None]
        if not empties or depth >= max_depth:
            return 0.0
        if turn == my_mark:
            best = -100.0
            for r, c in empties:
                board[r][c] = turn
                score = TicTacToe._minimax(board, opp_mark, my_mark, opp_mark, depth + 1, max_depth)
                board[r][c] = None
                if score > best:
                    best = score
            return best
        best = 100.0
        for r, c in empties:
            board[r][c] = turn
            score = TicTacToe._minimax(board, my_mark, my_mark, opp_mark, depth + 1, max_depth)
            board[r][c] = None
            if score < best:
                best = score
        return best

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
        max_depth = {
            "casual": 1,
            "advanced": 3,
            "expert": 7,
            "extreme": 9,
        }[spec.id]
        board = [row[:] for row in state["board"]]
        scored: list[tuple[float, dict[str, Any]]] = []
        for action in legal:
            r, c = action["row"], action["col"]
            board[r][c] = my_mark
            score = self._minimax(board, opp_mark, my_mark, opp_mark, 1, max_depth)
            board[r][c] = None
            # Prefer center and corners on equal minimax values.
            pos_bonus = 0.2 if (r, c) == (1, 1) else (0.1 if (r, c) in {(0, 0), (0, 2), (2, 0), (2, 2)} else 0.0)
            scored.append((score + pos_bonus, action))
        return pick_scored_action(scored, spec.id)
