from copy import deepcopy
from typing import Any

from ..difficulty import get_difficulty_spec, pick_scored_action
from .base import GamePlugin, MoveResult, move_coordinates


class Othello(GamePlugin):
    supports_npcs = True
    uses_local_npc_strategy = True
    supports_stakes = True
    mcp_immediate_public_events = True
    game_type = "othello"
    display_name = "黑白棋"
    category = "board"
    rules_text = (
        "【目标】\n"
        "终局时让己方棋子数量多于对方。\n\n"
        "【行动】\n"
        "黑白棋使用 8×8 棋盘，黑方先行。落子必须在至少一个方向夹住对方棋子，被夹住的棋子全部翻为己方。\n\n"
        "【特殊规则】\n"
        "若一方没有合法落点，系统会自动跳过，由另一方继续。\n\n"
        "【胜负】\n"
        "双方均无合法落点或棋盘填满时终局；棋子较多者获胜，数量相同则和棋。"
    )
    move_format = (
        '落子使用零起始坐标：{"move":{"row":2,"col":3}}；'
        "row、col 均为 0–7，且该位置必须能翻转至少一枚对方棋子。"
    )
    directions = (
        (-1, -1), (-1, 0), (-1, 1), (0, -1),
        (0, 1), (1, -1), (1, 0), (1, 1),
    )

    def initial_state(self) -> dict[str, Any]:
        board = [[None for _ in range(8)] for _ in range(8)]
        board[3][3], board[4][4] = "O", "O"
        board[3][4], board[4][3] = "X", "X"
        state = {"size": 8, "rows": 8, "cols": 8, "board": board}
        self._sync_legal_moves(state)
        return state

    @staticmethod
    def _opponent(mark: str) -> str:
        return "O" if mark == "X" else "X"

    def _flips(
        self, state: dict[str, Any], row: int, col: int, mark: str
    ) -> list[tuple[int, int]]:
        board = state["board"]
        if board[row][col] is not None:
            return []
        opponent = self._opponent(mark)
        result: list[tuple[int, int]] = []
        for dr, dc in self.directions:
            line: list[tuple[int, int]] = []
            r, c = row + dr, col + dc
            while 0 <= r < 8 and 0 <= c < 8 and board[r][c] == opponent:
                line.append((r, c))
                r += dr
                c += dc
            if line and 0 <= r < 8 and 0 <= c < 8 and board[r][c] == mark:
                result.extend(line)
        return result

    def _has_move(self, state: dict[str, Any], mark: str) -> bool:
        return any(
            self._flips(state, row, col, mark)
            for row in range(8)
            for col in range(8)
        )

    def _legal_moves_for(
        self, state: dict[str, Any], mark: str
    ) -> list[dict[str, int]]:
        return [
            {"row": row, "col": col}
            for row in range(8)
            for col in range(8)
            if self._flips(state, row, col, mark)
        ]

    def _sync_legal_moves(self, state: dict[str, Any]) -> None:
        state["legal_moves_by_mark"] = {
            mark: self._legal_moves_for(state, mark) for mark in ("X", "O")
        }

    def validate_move(
        self, state: dict[str, Any], move: dict[str, Any], mark: str
    ) -> None:
        row, col = move_coordinates(move, 8)
        if state["board"][row][col] is not None:
            raise ValueError("该位置已有棋子")
        if not self._flips(state, row, col, mark):
            raise ValueError("该位置不能夹住对方棋子")

    def apply_move(
        self, state: dict[str, Any], move: dict[str, Any], mark: str
    ) -> MoveResult:
        row, col = move_coordinates(move, 8)
        flips = self._flips(state, row, col, mark)
        state["board"][row][col] = mark
        for flip_row, flip_col in flips:
            state["board"][flip_row][flip_col] = mark
        state["last_move"] = {
            "row": row, "col": col, "mark": mark, "flipped": len(flips)
        }
        state["scores"] = {
            side: sum(cell == side for line in state["board"] for cell in line)
            for side in ("X", "O")
        }
        opponent = self._opponent(mark)
        opponent_has_move = self._has_move(state, opponent)
        current_has_move = self._has_move(state, mark)
        retain_turn = not opponent_has_move and current_has_move
        note = ""
        if retain_turn:
            note = "对方当前无合法步，已自动跳过；本方继续行动。"
        elif not opponent_has_move and not current_has_move:
            note = "双方均无合法步，已数子结算。"
        self._sync_legal_moves(state)
        return MoveResult(
            state,
            retain_turn=retain_turn,
            note=note,
            public_event={
                "othello_delta": {
                    "flipped": [[flip_row, flip_col] for flip_row, flip_col in flips]
                }
            },
        )

    def check_winner(self, state: dict[str, Any]) -> str | None:
        board_full = all(cell is not None for row in state["board"] for cell in row)
        no_moves = not self._has_move(state, "X") and not self._has_move(state, "O")
        if not board_full and not no_moves:
            return None
        scores = {
            side: sum(cell == side for row in state["board"] for cell in row)
            for side in ("X", "O")
        }
        state["scores"] = scores
        if scores["X"] == scores["O"]:
            return "draw"
        return "X" if scores["X"] > scores["O"] else "O"

    def public_state(
        self,
        state: dict[str, Any],
        participants: list[dict[str, Any]],
    ) -> dict[str, Any]:
        del participants
        projected = deepcopy(state)
        self._sync_legal_moves(projected)
        return projected

    _POSITION_WEIGHTS = (
        (100, -25, 10, 5, 5, 10, -25, 100),
        (-25, -40, -2, -2, -2, -2, -40, -25),
        (10, -2, 5, 1, 1, 5, -2, 10),
        (5, -2, 1, 0, 0, 1, -2, 5),
        (5, -2, 1, 0, 0, 1, -2, 5),
        (10, -2, 5, 1, 1, 5, -2, 10),
        (-25, -40, -2, -2, -2, -2, -40, -25),
        (100, -25, 10, 5, 5, 10, -25, 100),
    )

    def npc_legal_actions(
        self,
        state: dict[str, Any],
        actor: dict[str, Any],
        participants: list[dict[str, Any]],
    ) -> list[dict[str, Any]]:
        del participants
        return self._legal_moves_for(state, actor["token"])

    def _eval_othello(self, state: dict[str, Any], my_mark: str, opp_mark: str) -> float:
        board = state["board"]
        pos = 0.0
        my_count = 0
        opp_count = 0
        for r in range(8):
            for c in range(8):
                cell = board[r][c]
                if cell == my_mark:
                    pos += self._POSITION_WEIGHTS[r][c]
                    my_count += 1
                elif cell == opp_mark:
                    pos -= self._POSITION_WEIGHTS[r][c]
                    opp_count += 1
        my_mob = len(self._legal_moves_for(state, my_mark))
        opp_mob = len(self._legal_moves_for(state, opp_mark))
        total_pieces = my_count + opp_count
        if total_pieces >= 56 or (my_mob == 0 and opp_mob == 0):
            return (my_count - opp_count) * 100.0
        return pos + (my_mob - opp_mob) * 6.0 + (my_count - opp_count) * 0.5

    def _alphabeta_othello(
        self,
        state: dict[str, Any],
        depth: int,
        alpha: float,
        beta: float,
        turn: str,
        my_mark: str,
        opp_mark: str,
    ) -> float:
        if depth == 0:
            return self._eval_othello(state, my_mark, opp_mark)
        moves = self._legal_moves_for(state, turn)
        other = self._opponent(turn)
        if not moves:
            if not self._legal_moves_for(state, other):
                return self._eval_othello(state, my_mark, opp_mark)
            return self._alphabeta_othello(state, depth - 1, alpha, beta, other, my_mark, opp_mark)
        maximizing = turn == my_mark
        if maximizing:
            best = -1e9
            for move in moves:
                nxt = {"board": [row[:] for row in state["board"]]}
                flips = self._flips(nxt, move["row"], move["col"], turn)
                nxt["board"][move["row"]][move["col"]] = turn
                for fr, fc in flips:
                    nxt["board"][fr][fc] = turn
                val = self._alphabeta_othello(nxt, depth - 1, alpha, beta, other, my_mark, opp_mark)
                if val > best:
                    best = val
                alpha = max(alpha, best)
                if alpha >= beta:
                    break
            return best
        best = 1e9
        for move in moves:
            nxt = {"board": [row[:] for row in state["board"]]}
            flips = self._flips(nxt, move["row"], move["col"], turn)
            nxt["board"][move["row"]][move["col"]] = turn
            for fr, fc in flips:
                nxt["board"][fr][fc] = turn
            val = self._alphabeta_othello(nxt, depth - 1, alpha, beta, other, my_mark, opp_mark)
            if val < best:
                best = val
            beta = min(beta, best)
            if alpha >= beta:
                break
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
        opp_mark = self._opponent(my_mark)
        spec = get_difficulty_spec(difficulty)
        depth = {"casual": 1, "advanced": 2, "expert": 3, "extreme": 4}[spec.id]
        scored: list[tuple[float, dict[str, Any]]] = []
        for move in legal:
            nxt = {"board": [row[:] for row in state["board"]]}
            flips = self._flips(nxt, move["row"], move["col"], my_mark)
            nxt["board"][move["row"]][move["col"]] = my_mark
            for fr, fc in flips:
                nxt["board"][fr][fc] = my_mark
            score = self._alphabeta_othello(nxt, depth - 1, -1e9, 1e9, opp_mark, my_mark, opp_mark)
            scored.append((score, move))
        return pick_scored_action(scored, spec.id)
