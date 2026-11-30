BALL_POINTS = {
    "red": 1,
    "yellow": 2,
    "green": 3,
    "brown": 4,
    "blue": 5,
    "pink": 6,
    "black": 7,
    "white": 0,
}


def apply_shot(state, potted, cue_foul=False, confidence="high"):
    """Apply one detected visit and return updated match state."""
    if potted == "unknown" or cue_foul:
        confidence = "low"
    is_legal_pot = potted not in ("none", "unknown") and not cue_foul
    points = BALL_POINTS.get(potted, 0) if is_legal_pot else 0

    foul = bool(cue_foul)
    if potted == "unknown":
        foul = True

    if is_legal_pot:
        state["scores"][state["current_player"]] += points
        state["current_break"] += points
        state["break_by_player"][state["current_player"]] = max(
            state["break_by_player"][state["current_player"]],
            state["current_break"],
        )
    else:
        if foul:
            state["fouls"] += 1
        state["current_break"] = 0

    if not is_legal_pot:
        state["current_player"] = "p2" if state["current_player"] == "p1" else "p1"

    return {
        "potted": potted,
        "points": points,
        "foul": foul,
        "confidence": confidence,
    }
