import argparse
import json
import subprocess
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
CV_SCRIPT = ROOT / "cv" / "analyze_video.py"
GROUND_TRUTH = ROOT / "evaluation" / "ground_truth.json"
RESULTS_JSON = ROOT / "evaluation" / "results.json"
RESULTS_MARKDOWN = ROOT / "evaluation" / "results.md"


def safe_ratio(correct, actual):
    if actual is None or actual == 0:
        return None
    return round(correct / actual, 4)


def run_clip(item):
    clip_name = item.get("file")
    clip_path = (ROOT / clip_name).resolve() if clip_name else None
    real_pots = item.get("real_pots")
    real_fouls = item.get("real_fouls")
    final_score = item.get("final_score") or {}

    missing = [
        field for field, value in (
            ("real_pots", real_pots),
            ("real_fouls", real_fouls),
            ("final_score.p1", final_score.get("p1")),
            ("final_score.p2", final_score.get("p2")),
        )
        if value is None
    ]
    if missing:
        return {
            "clip": clip_name,
            "status": "not_evaluated",
            "reason": "Missing ground truth: " + ", ".join(missing),
        }
    if clip_path is None or not clip_path.is_file():
        return {
            "clip": clip_name,
            "status": "not_evaluated",
            "reason": "Clip file not found",
        }

    try:
        completed = subprocess.run(
            [sys.executable, str(CV_SCRIPT), str(clip_path)],
            cwd=str(ROOT),
            capture_output=True,
            text=True,
            timeout=30 * 60,
            check=False,
        )
    except subprocess.TimeoutExpired:
        return {
            "clip": clip_name,
            "status": "not_evaluated",
            "reason": "CV run timed out",
        }

    if completed.returncode != 0:
        return {
            "clip": clip_name,
            "status": "not_evaluated",
            "reason": "CV process failed",
            "details": completed.stderr.strip(),
        }

    try:
        detected = json.loads(completed.stdout)
    except json.JSONDecodeError as error:
        return {
            "clip": clip_name,
            "status": "not_evaluated",
            "reason": "CV output was not valid JSON",
            "details": str(error),
        }

    detected_pots = detected.get("summary", {}).get("total_pots")
    detected_fouls = detected.get("summary", {}).get("fouls")
    detected_scores = detected.get("players", {})
    detected_p1 = detected_scores.get("p1", {}).get("score")
    detected_p2 = detected_scores.get("p2", {}).get("score")

    pot_ids = [
        shot["id"] for shot in detected.get("shots", [])
        if shot.get("potted") not in (None, "none", "unknown") and not shot.get("foul")
    ]
    correct_pots = min(len(pot_ids), real_pots) if isinstance(real_pots, int) else None
    precision = safe_ratio(correct_pots, detected_pots)
    recall = safe_ratio(correct_pots, real_pots)
    score_error = None
    if isinstance(detected_p1, int) and isinstance(detected_p2, int):
        if isinstance(final_score.get("p1"), int) and isinstance(final_score.get("p2"), int):
            score_error = abs(detected_p1 - final_score["p1"]) + abs(detected_p2 - final_score["p2"])

    return {
        "clip": clip_name,
        "status": "evaluated",
        "real_pots": real_pots,
        "detected_pots": detected_pots,
        "correct_pots": correct_pots,
        "precision": precision,
        "recall": recall,
        "real_fouls": real_fouls,
        "detected_fouls": detected_fouls,
        "real_score": final_score,
        "detected_score": {"p1": detected_p1, "p2": detected_p2},
        "score_error": score_error,
    }


def markdown_table(rows):
    lines = [
        "| Clip | Status | Real pots | Detected pots | Correct pots | Precision | Recall | Score error |",
        "|---|---|---:|---:|---:|---:|---:|---:|",
    ]
    for row in rows:
        if row["status"] != "evaluated":
            lines.append(
                f"| {row['clip']} | Not evaluated | - | - | - | - | - | - |"
            )
            continue
        lines.append(
            "| {clip} | Evaluated | {real_pots} | {detected_pots} | {correct_pots} | "
            "{precision} | {recall} | {score_error} |".format(
                clip=row["clip"],
                real_pots=row["real_pots"],
                detected_pots=row["detected_pots"],
                correct_pots=row["correct_pots"],
                precision="-" if row["precision"] is None else row["precision"],
                recall="-" if row["recall"] is None else row["recall"],
                score_error="-" if row["score_error"] is None else row["score_error"],
            )
        )
    return "\n".join(lines) + "\n"


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", default=str(GROUND_TRUTH))
    parser.add_argument("--json-output", default=str(RESULTS_JSON))
    parser.add_argument("--markdown-output", default=str(RESULTS_MARKDOWN))
    args = parser.parse_args()

    input_path = Path(args.input)
    if not input_path.is_file():
        print(json.dumps({"status": "error", "message": "Ground truth file not found"}), file=sys.stderr)
        sys.exit(1)

    with input_path.open("r", encoding="utf-8") as handle:
        items = json.load(handle)
    if not isinstance(items, list):
        print(json.dumps({"status": "error", "message": "Ground truth must be a JSON array"}), file=sys.stderr)
        sys.exit(1)

    rows = [run_clip(item) for item in items]
    json_output = Path(args.json_output)
    markdown_output = Path(args.markdown_output)
    json_output.parent.mkdir(parents=True, exist_ok=True)
    markdown_output.parent.mkdir(parents=True, exist_ok=True)
    json_output.write_text(json.dumps(rows, indent=2) + "\n", encoding="utf-8")
    markdown_output.write_text(markdown_table(rows), encoding="utf-8")
    print(json.dumps({"status": "success", "evaluated": sum(row["status"] == "evaluated" for row in rows),
                      "not_evaluated": sum(row["status"] == "not_evaluated" for row in rows)}))


if __name__ == "__main__":
    main()
