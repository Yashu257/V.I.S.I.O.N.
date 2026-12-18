"""EDITH's game core - game theory solver + playable game logic.

Pure maths/logic, no LLM needed: Nash equilibria, minimax, dominant
strategies, tic-tac-toe perfect play, dice/card probabilities, and a
number-guessing game state. EDITH (Game Master) is the specialist;
the core is shared like all universal capabilities.
"""
import itertools
import random
from math import comb


def nash_equilibria(payoff_a, payoff_b):
    """Pure-strategy Nash equilibria of a two-player game.

    payoff_a[i][j] = player A's payoff when A plays i, B plays j.
    Returns list of (i, j, payoff_a, payoff_b)."""
    rows, cols = len(payoff_a), len(payoff_a[0])
    eq = []
    for i, j in itertools.product(range(rows), range(cols)):
        a_best = all(payoff_a[i][j] >= payoff_a[x][j] for x in range(rows))
        b_best = all(payoff_b[i][j] >= payoff_b[i][y] for y in range(cols))
        if a_best and b_best:
            eq.append((i, j, payoff_a[i][j], payoff_b[i][j]))
    return eq


def dominant_strategy(payoff, player="row"):
    """Strictly dominant strategy index for a player, or None."""
    if player == "row":
        rows, cols = len(payoff), len(payoff[0])
        for i in range(rows):
            if all(all(payoff[i][j] > payoff[x][j] for j in range(cols))
                   for x in range(rows) if x != i):
                return i
    else:
        rows, cols = len(payoff), len(payoff[0])
        for j in range(cols):
            if all(all(payoff[i][j] > payoff[i][y] for i in range(rows))
                   for y in range(cols) if y != j):
                return j
    return None


def minimax_value(payoff):
    """Zero-sum game value (row maximises, column minimises) with the
    maximin/minimax strategies. Exact when a saddle point exists."""
    rows, cols = len(payoff), len(payoff[0])
    row_mins = [min(payoff[i]) for i in range(rows)]
    col_maxs = [max(payoff[i][j] for i in range(rows)) for j in range(cols)]
    maximin = max(row_mins)
    minimax = min(col_maxs)
    return {"maximin": maximin, "minimax": minimax,
            "saddle_point": maximin == minimax,
            "row_strategy": row_mins.index(maximin),
            "col_strategy": col_maxs.index(minimax),
            "value": maximin if maximin == minimax else None}


# --- Tic-tac-toe perfect play (EDITH never loses) ---

_LINES = [(0, 1, 2), (3, 4, 5), (6, 7, 8), (0, 3, 6),
          (1, 4, 7), (2, 5, 8), (0, 4, 8), (2, 4, 6)]


def _winner(board):
    for a, b, c in _LINES:
        if board[a] and board[a] == board[b] == board[c]:
            return board[a]
    return None


def _minimax_ttt(board, turn, me):
    w = _winner(board)
    if w == me:
        return 1
    if w:
        return -1
    if all(board):
        return 0
    scores = []
    for i in range(9):
        if not board[i]:
            board[i] = turn
            scores.append(_minimax_ttt(
                board, "O" if turn == "X" else "X", me))
            board[i] = ""
    return max(scores) if turn == me else min(scores)


def tic_tac_toe_best_move(board, me="O"):
    """board: list of 9 ('X'/'O'/''). Returns EDITH's perfect move 0-8."""
    best, best_score = None, -2
    for i in range(9):
        if not board[i]:
            board[i] = me
            s = _minimax_ttt(board, "X" if me == "O" else "O", me)
            board[i] = ""
            if s > best_score:
                best, best_score = i, s
    return best


# --- Probability helpers ---

def dice_probability(target_sum, dice=2, sides=6):
    """Exact probability that `dice` dice sum to target_sum."""
    counts = {0: 1}
    for _ in range(dice):
        new = {}
        for s, c in counts.items():
            for face in range(1, sides + 1):
                new[s + face] = new.get(s + face, 0) + c
        counts = new
    return counts.get(target_sum, 0) / (sides ** dice)


def card_probability(success_cards, draw, deck=52):
    """Probability of drawing at least one success card."""
    if draw > deck - success_cards:
        return 1.0
    return 1 - comb(deck - success_cards, draw) / comb(deck, draw)


class NumberGuessingGame:
    """EDITH thinks of a number; Karna guesses. Or reverse with hints."""

    def __init__(self, low=1, high=100, seed=None):
        self.low, self.high = low, high
        self.secret = random.Random(seed).randint(low, high)
        self.attempts = 0

    def guess(self, n):
        self.attempts += 1
        if n == self.secret:
            return {"result": "correct", "attempts": self.attempts}
        return {"result": "too_low" if n < self.secret else "too_high",
                "attempts": self.attempts}
