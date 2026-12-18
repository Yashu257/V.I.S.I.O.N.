"""Prediction core - past + present -> likely next move.

Works WITHOUT any LLM (pure maths, stdlib only), for any time series Karna
gives: stock prices, scores, counts, measurements. FRIDAY (tactical ops) is
the specialist, but the core is shared like all universal capabilities.

HONEST BY DESIGN: every forecast is a probability-style estimate from past
patterns, never a guarantee. Stock markets and real-world events cannot be
predicted with certainty by any system - this module always returns its
confidence and the reason, so Karna can judge.
"""


def _mean(xs):
    return sum(xs) / len(xs) if xs else 0.0


def forecast_series(values, steps_ahead=1):
    """Forecast the next value(s) of a numeric series.

    Combines a least-squares trend line with recent momentum.
    Returns dict: next_values, direction ('up'/'down'/'flat'),
    confidence (0..1, based on how consistent the series is), reason.
    Needs at least 3 points.
    """
    if len(values) < 3:
        return {"error": "need at least 3 past values to predict"}
    n = len(values)
    xs = list(range(n))
    mx, my = _mean(xs), _mean(values)
    denom = sum((x - mx) ** 2 for x in xs) or 1.0
    slope = sum((x - mx) * (y - my) for x, y in zip(xs, values)) / denom
    intercept = my - slope * mx

    recent = values[-3:]
    momentum = (recent[-1] - recent[0]) / 2.0

    preds = []
    for k in range(1, steps_ahead + 1):
        trend_val = intercept + slope * (n - 1 + k)
        mom_val = values[-1] + momentum * k
        preds.append(round(0.6 * trend_val + 0.4 * mom_val, 4))

    change = preds[0] - values[-1]
    scale = abs(values[-1]) if values[-1] != 0 else 1.0
    rel = change / scale
    direction = "up" if rel > 0.002 else ("down" if rel < -0.002 else "flat")

    # Confidence: how well the trend line fits (R^2-style, simplified)
    fitted = [intercept + slope * x for x in xs]
    ss_res = sum((y - f) ** 2 for y, f in zip(values, fitted))
    ss_tot = sum((y - my) ** 2 for y in values) or 1.0
    r2 = max(0.0, 1.0 - ss_res / ss_tot)
    confidence = round(min(0.95, 0.3 + 0.65 * r2), 2)

    return {
        "next_values": preds,
        "direction": direction,
        "confidence": confidence,
        "reason": (
            f"trend slope {slope:+.3f}/step, recent momentum {momentum:+.3f}/step, "
            f"trend fit {r2:.2f}. Estimate only - not a guarantee."
        ),
    }


def headline_trend(headlines):
    """Very simple news-pattern read: counts rising/falling/risk words in
    dated headlines (oldest -> newest) and reports the shift in tone.
    This is pattern spotting for FRIDAY's tactical read, not fact-checking.
    """
    up_words = {"surge", "rise", "rises", "gain", "gains", "growth", "win", "wins", "record", "boost", "rally"}
    down_words = {"fall", "falls", "drop", "drops", "crash", "loss", "losses", "decline", "risk", "warns", "crisis"}
    scores = []
    for h in headlines:
        words = set(h.lower().split())
        scores.append(len(words & up_words) - len(words & down_words))
    if len(scores) < 2:
        return {"error": "need at least 2 headlines, oldest first"}
    first_half = _mean(scores[: len(scores) // 2])
    second_half = _mean(scores[len(scores) // 2:])
    shift = second_half - first_half
    tone = "improving" if shift > 0.3 else ("worsening" if shift < -0.3 else "steady")
    return {"tone_shift": tone, "first_half_score": round(first_half, 2),
            "second_half_score": round(second_half, 2),
            "note": "Tone pattern only - headlines can mislead; verify facts before acting."}


# --- FRIDAY prediction upgrade: smoothing, seasonality, intervals,
# --- finance/news sentiment (open-source style, stdlib only) ---

def _holt(values, alpha=0.5, beta=0.3):
    """Holt's linear exponential smoothing -> (level, trend)."""
    level, trend = values[0], values[1] - values[0]
    for v in values[1:]:
        prev = level
        level = alpha * v + (1 - alpha) * (level + trend)
        trend = beta * (level - prev) + (1 - beta) * trend
    return level, trend


def _seasonal_period(values):
    """Detect a repeating cycle length (2..len/2) by autocorrelation."""
    n = len(values)
    if n < 8:
        return None
    my = _mean(values)
    best, best_r = None, 0.35
    for p in range(2, n // 2 + 1):
        num = sum((values[i] - my) * (values[i - p] - my)
                  for i in range(p, n))
        den = sum((v - my) ** 2 for v in values) or 1.0
        r = num / den
        if r > best_r:
            best, best_r = p, r
    return best


def forecast_advanced(values, steps_ahead=3):
    """Ensemble forecast: trend+momentum, Holt smoothing, seasonality.

    Returns next_values with low/high uncertainty band, direction,
    confidence, detected cycle, and the reasons. Still an estimate,
    never a guarantee."""
    base = forecast_series(values, steps_ahead)
    if "error" in base:
        return base
    level, trend = _holt(values)
    holt_preds = [level + trend * k for k in range(1, steps_ahead + 1)]
    period = _seasonal_period(values)
    preds = []
    for k in range(steps_ahead):
        v = 0.5 * base["next_values"][k] + 0.5 * holt_preds[k]
        if period:
            seasonal = values[-period + (k % period)] - _mean(values)
            v += 0.3 * seasonal
        preds.append(round(v, 4))
    diffs = [abs(values[i] - values[i - 1]) for i in range(1, len(values))]
    spread = _mean(diffs) if diffs else 0.0
    band = [round(spread * (1 + 0.5 * k), 4) for k in range(steps_ahead)]
    change = preds[0] - values[-1]
    scale = abs(values[-1]) or 1.0
    rel = change / scale
    direction = "up" if rel > 0.002 else ("down" if rel < -0.002 else "flat")
    return {
        "next_values": preds,
        "low": [round(p - b, 4) for p, b in zip(preds, band)],
        "high": [round(p + b, 4) for p, b in zip(preds, band)],
        "direction": direction,
        "confidence": base["confidence"],
        "seasonal_period": period,
        "reason": base["reason"] + " Ensemble with Holt smoothing"
                  + (f" and a detected {period}-step cycle." if period
                     else "; no clear cycle detected."),
    }


_FIN_POS = set("surge surges soar soars rally rallies gain gains profit "
               "profits growth record high beat beats upgrade bullish "
               "strong jump jumps rise rises rising optimism breakthrough "
               "win wins approval approved expansion dividend".split())
_FIN_NEG = set("crash crashes fall falls drop drops plunge plunges loss "
               "losses decline declines downgrade bearish weak slump "
               "recession fear fears warning cut cuts layoff layoffs "
               "fraud scandal debt default crisis selloff".split())


def headline_sentiment(headlines):
    """Finance/news mood from headlines: score -1..1 with label."""
    pos = neg = 0
    for h in headlines:
        for w in h.lower().replace(",", " ").replace(".", " ").split():
            if w in _FIN_POS:
                pos += 1
            elif w in _FIN_NEG:
                neg += 1
    total = pos + neg
    score = round((pos - neg) / total, 3) if total else 0.0
    label = ("bullish" if score > 0.2 else
             "bearish" if score < -0.2 else "neutral")
    return {"score": score, "label": label,
            "positive_signals": pos, "negative_signals": neg,
            "reason": f"{pos} positive vs {neg} negative market words "
                      f"across {len(headlines)} headlines."}
