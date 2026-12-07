"""Reproducible offline evaluation. Cached batches commit with atomic replacement."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
from pathlib import Path
import os
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
BOTS = [
    "sequence",
    "reveal",
    "empty",
    "long",
    "stock",
    "balanced",
    "lookahead",
    "random",
]
LEVELS = ["easy", "medium", "hard", "hell"]
LEGACY = json.loads((ROOT / "data/spider-ranked-deals-v2.json").read_text())["deals"]
STAGES = {
    "screen": (-1, 64),
    "panel": (4, 0),
    "holdout": (4, 32),
    "extended": (16, 96),
    "validation": (8, 160),
    "validation4": (32, 160),
}
SOURCES = [
    HERE / name
    for name in ["play.c", "observe.h", "policy.h", "policy.c", "scout.c", "sweep.py"]
] + [ROOT / "cores/spider.c"]
CACHE = (
    Path(os.getenv("SPIDER_RATING_CACHE", ROOT / ".rating-cache"))
    / sha256(
        repr(STAGES).encode() + b"".join(p.read_bytes() for p in SOURCES)
    ).hexdigest()[:16]
)


def atomic(path, value):
    path.parent.mkdir(exist_ok=True, parents=True)
    with tempfile.NamedTemporaryFile(dir=path.parent, mode="w", delete=False) as f:
        f.write(value)
    os.replace(f.name, path)


def compile_tools():
    CACHE.mkdir(exist_ok=True, parents=True)
    for name, paths in [
        ("play", [HERE / "play.c", HERE / "policy.c"]),
        ("solve", [ROOT / "scripts/rank-spider-deals.c"]),
        ("scout", [HERE / "scout.c", HERE / "policy.c"]),
        ("audit", [HERE / "audit.c"]),
    ]:
        with tempfile.NamedTemporaryFile(dir=CACHE, delete=False) as f:
            tmp = f.name
        subprocess.run(["cc", "-O3", "-fno-builtin", *paths, "-o", tmp], check=True)
        os.replace(tmp, CACHE / name)


def evaluate(task):
    suits, seed, stage = task
    dest = CACHE / stage / str(suits) / f"{seed}.json"
    if dest.exists():
        return json.loads(dest.read_text())
    attempts, offset = STAGES[stage]
    raw = subprocess.check_output(
        [CACHE / "play", *map(str, [suits, seed, 1, attempts, offset])]
    )
    trials = json.loads(raw)["trials"]
    paths = [t.pop() for t in trials]
    result = dict(
        suits=suits,
        seed=seed,
        trials=trials,
        path=min(filter(bool, paths), key=len, default=""),
    )
    atomic(dest, json.dumps(result, separators=(",", ":")))
    return result


def metrics(trials):
    base = [t for t in trials if t[2] == 0]
    strong = [t for t in base if t[0] == 6]

    def mean(rows, i):
        return sum(t[i] for t in rows) / len(rows) if rows else 0

    controls = {t[1]: t for t in base if t[0] == 5}
    pairs = [(controls[t[1]], t) for t in trials if t[2] and t[10]]

    def changed(kind):
        cohort = [(c, t) for c, t in pairs if t[2] == kind]
        return sum(c[3] != t[3] for c, t in cohort) / max(1, len(cohort))

    recover = [(c, t) for c, t in pairs if c[3] and t[11] == 1]
    return dict(
        rate=mean(base, 3),
        strong=mean(strong, 3),
        dead=mean(base, 4),
        hidden=mean(base, 6),
        emptyTurn=mean(base, 7),
        decisions=mean(base, 8),
        splits=mean(base, 9),
        order=changed(1),
        timing=changed(2),
        recoveryLoss=sum(1 - t[3] for c, t in recover) / max(1, len(recover)),
        recoveryPairs=len(recover),
        cap=sum(t[5] == 256 for t in base) / len(base),
    )


# Per-suit cutoffs determined on the pilot population. Boundaries are
# inclusive at the easier end. The gaps above Hell remain unclassified.
BANDS = {
    1: (0.80, 0.50, 0.15, 0.05),
    2: (0.50, 0.25, 0.10, 0.05),
    4: (0.09, 0.045, 0.015, 1 / 160),
}


def level(m, suits):
    easy, medium, hard, hell = BANDS[suits]
    for label, floor in zip(LEVELS, (easy, medium, hard)):
        if m["rate"] >= floor:
            return label
    if (
        m["rate"] <= hell
        and m["strong"] == 0
        and m["decisions"] >= 3
        and m["cap"] < 0.5
    ):
        return "hell"
    return None


def run(pool, keys, stage):
    return list(pool.map(evaluate, [(s, n, stage) for s, n in keys]))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description="Benchmark the frozen v2 catalog")
    p.add_argument("--jobs", type=int, default=8)
    args = p.parse_args()
    compile_tools()
    with ThreadPoolExecutor(args.jobs) as pool:
        run(pool, [(d["suits"], d["seed"]) for d in LEGACY], "panel")
