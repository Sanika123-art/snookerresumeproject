import pytest

from cv.scoring import apply_shot


def initial_state():
    return {
        "scores": {"p1": 0, "p2": 0},
        "current_player": "p1",
        "current_break": 0,
        "break_by_player": {"p1": 0, "p2": 0},
        "fouls": 0,
    }


def test_legal_red_pot_scores_and_continues():
    state = initial_state()
    event = apply_shot(state, "red")

    assert event["points"] == 1
    assert event["foul"] is False
    assert state["scores"]["p1"] == 1
    assert state["current_player"] == "p1"
    assert state["break_by_player"]["p1"] == 1


def test_missed_shot_switches_turn_without_foul():
    state = initial_state()
    event = apply_shot(state, "none")

    assert event["points"] == 0
    assert event["foul"] is False
    assert state["current_player"] == "p2"
    assert state["fouls"] == 0


def test_cue_ball_potted_is_foul_and_switches_turn():
    state = initial_state()
    event = apply_shot(state, "none", cue_foul=True)

    assert event["foul"] is True
    assert state["fouls"] == 1
    assert state["scores"] == {"p1": 0, "p2": 0}
    assert state["current_player"] == "p2"


def test_legal_pots_accumulate_break():
    state = initial_state()
    apply_shot(state, "red")
    apply_shot(state, "blue")

    assert state["scores"]["p1"] == 6
    assert state["break_by_player"]["p1"] == 6


def test_unknown_pot_is_low_confidence_and_foul():
    state = initial_state()
    event = apply_shot(state, "unknown", confidence="high")

    assert event["confidence"] == "low"
    assert event["foul"] is True
    assert state["fouls"] == 1
