from typing import Any

from ..difficulty import get_difficulty_spec, pick_scored_action
from .base import GamePlugin, move_coordinates


class Gomoku(GamePlugin):
    supports_npcs = True
    uses_local_npc_strategy = True
    supports_stakes = True
    game_type = "gomoku"
    display_name = "五子棋"
    category = "board"
    rules_text = (
        "【目标】\n"
        "抢先让自己的棋子形成五子或更多连续一线。\n\n"
        "【行动】\n"
        "双方在 15×15 棋盘的空交叉点轮流落下一子。本规则不设禁手。\n\n"
        "【胜负】\n"
        "任一方在横、竖或任一斜线方向形成连续五子或更多即获胜；棋盘填满且无人达成五连则和棋。"
    )
    move_format = (
        '落子参数使用零起始坐标：{"move":{"row":7,"col":7}}；'
        "row 自上而下为 0–14，col 自左而右为 0–14。"
    )

    def initial_state(self) -> dict[str, Any]:
        return {
            "size": 15,
            "board": [[None for _ in range(15)] for _ in range(15)],
        }

    def validate_move(
        self, state: dict[str, Any], move: dict[str, Any], mark: str
    ) -> None:
        row, col = move_coordinates(move, 15)
        if state["board"][row][col] is not None:
            raise ValueError("该位置已有棋子")

    def apply_move(
        self, state: dict[str, Any], move: dict[str, Any], mark: str
    ) -> dict[str, Any]:
        row, col = move_coordinates(move, 15)
        state["board"][row][col] = mark
        state["last_move"] = {"row": row, "col": col, "mark": mark}
        return state

    def check_winner(self, state: dict[str, Any]) -> str | None:
        board = state["board"]
        size = 15
        for row in range(size):
            for col in range(size):
                mark = board[row][col]
                if mark is None:
                    continue
                for dr, dc in ((0, 1), (1, 0), (1, 1), (1, -1)):
                    end_row = row + 4 * dr
                    end_col = col + 4 * dc
                    if not (0 <= end_row < size and 0 <= end_col < size):
                        continue
                    if all(board[row + i * dr][col + i * dc] == mark for i in range(5)):
                        return mark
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
        occupied = [
            (r, c) for r in range(15) for c in range(15) if board[r][c] is not None
        ]
        if not occupied:
            return [{"row": 7, "col": 7}]
        candidates: set[tuple[int, int]] = set()
        for r, c in occupied:
            for dr in range(-2, 3):
                for dc in range(-2, 3):
                    nr, nc = r + dr, c + dc
                    if 0 <= nr < 15 and 0 <= nc < 15 and board[nr][nc] is None:
                        candidates.add((nr, nc))
        if not candidates:
            return [
                {"row": r, "col": c}
                for r in range(15)
                for c in range(15)
                if board[r][c] is None
            ]
        return [
            {"row": r, "col": c}
            for r, c in sorted(candidates, key=lambda p: (abs(p[0] - 7) + abs(p[1] - 7), p[0], p[1]))
        ]

    @staticmethod
    def _line_score(board: list[list[str | None]], r: int, c: int, mark: str) -> float:
        total = 0.0
        for dr, dc in ((0, 1), (1, 0), (1, 1), (1, -1)):
            count = 1
            open_ends = 0
            for sign in (1, -1):
                step = 1
                while True:
                    nr, nc = r + sign * step * dr, c + sign * step * dc
                    if not (0 <= nr < 15 and 0 <= nc < 15):
                        break
                    cell = board[nr][nc]
                    if cell == mark:
                        count += 1
                        step += 1
                    elif cell is None:
                        open_ends += 1
                        break
                    else:
                        break
            if count >= 5:
                total += 100000.0
            elif count == 4:
                total += 12000.0 if open_ends == 2 else (2400.0 if open_ends == 1 else 0.0)
            elif count == 3:
                total += 1600.0 if open_ends == 2 else (180.0 if open_ends == 1 else 0.0)
            elif count == 2:
                total += 120.0 if open_ends == 2 else (20.0 if open_ends == 1 else 0.0)
            elif open_ends == 2:
                total += 5.0
        return total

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
        board = [row[:] for row in state["board"]]
        scored: list[tuple[float, dict[str, Any]]] = []
        for action in legal:
            r, c = action["row"], action["col"]
            board[r][c] = my_mark
            attack = self._line_score(board, r, c, my_mark)
            board[r][c] = opp_mark
            defense = self._line_score(board, r, c, opp_mark)
            board[r][c] = None
            center = 14.0 - (abs(r - 7) + abs(c - 7))
            score = attack * 1.05 + defense * 0.95 + center * 0.5
            scored.append((score, action))
        if spec.id == "extreme" and len(scored) > 1:
            # One extra lookahead ply on top candidates to avoid walking into forced fours.
            top_candidates = sorted(scored, key=lambda item: item[0], reverse=True)[:8]
            refined: list[tuple[float, dict[str, Any]]] = []
            for base_score, action in top_candidates:
                if base_score >= 90000.0:
                    refined.append((base_score, action))
                    continue
                r, c = action["row"], action["col"]
                board[r][c] = my_mark
                opp_best = 0.0
                for other_score, other in top_candidates:
                    if other == action:
                        continue
                    orow, ocol = other["row"], other["col"]
                    board[orow][ocol] = opp_mark
                    opp_threat = self._line_score(board, orow, ocol, opp_mark)
                    board[orow][ocol] = None
                    if opp_threat > opp_best:
                        opp_best = opp_threat
                board[r][c] = None
                refined.append((base_score - opp_best * 0.45, action))
            return pick_scored_action(refined, spec.id)
        return pick_scored_action(scored, spec.id)
