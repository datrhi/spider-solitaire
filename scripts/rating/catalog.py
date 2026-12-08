"""Build a proposed offline catalog. The JS publisher verifies every WASM proof."""

import argparse
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
import json
import subprocess
from evaluate import (
    ROOT,
    HERE,
    CACHE,
    BANDS,
    LEGACY,
    LEVELS,
    metrics,
    level,
    evaluate,
    compile_tools,
    atomic,
)

TARGET = 128
ARCHIVE = {(d["suits"], d["seed"]): d for d in LEGACY}
PROOF_VERSION = sha256(
    (HERE / "audit.c").read_bytes()
    + (ROOT / "scripts/rank-spider-deals.c").read_bytes()
).hexdigest()[:12]


def score(m, suits):
    # Interpolate the four separate suit-specific rate anchors. Secondary
    # measures move tied rates by at most a few points. DFS never enters.
    easy, med, hard, hell = BANDS[suits]
    anchors = [(1, 0), (easy, 20), (med, 44), (hard, 70), (hell, 95)]
    val = 95
    for (hi, a), (lo, b) in zip(anchors, anchors[1:]):
        if m["rate"] >= lo:
            val = a + (b - a) * (hi - m["rate"]) / (hi - lo)
            break
    return round(
        val
        + 2 * (1 - m["strong"])
        + m["dead"]
        + m["hidden"] / 44
        + m["emptyTurn"] / 256
        + (m["order"] + m["timing"]) / 2,
        2,
    )


def refine(row):
    s, n = row["suits"], row["seed"]
    r = evaluate((s, n, "extended" if s == 4 else "holdout"))
    trials = row["trials"] + r["trials"]
    m = metrics(trials)
    group = level(m, s)
    if not group:
        return
    if (
        group == "hell"
        and s != 4
        and (
            level(metrics(row["trials"]), s) != "hell"
            or level(metrics(r["trials"]), s) != "hell"
        )
    ):
        return
    # Show whether a plausible alternative leaves fewer opportunities for
    # progress even when neither rollout finishes. Not a loss certificate.
    ctrl = {t[1]: t for t in trials if t[0] == 5 and t[2] == 0}
    setbacks = sum(
        t[2] != 0 and t[10] and (ctrl[t[1]][3] > t[3] or t[6] >= ctrl[t[1]][6] + 4)
        for t in trials
    )
    if group == "hell" and setbacks == 0:
        return
    m["setbacks"] = setbacks
    m = {k: round(v, 5) for k, v in m.items()}
    path = min(filter(bool, [row["path"], r["path"]]), key=len, default="")
    return dict(seed=n, suits=s, level=group, score=score(m, s), metrics=m, path=path)


def certify(deal):
    s, n = deal["suits"], deal["seed"]
    archive = ARCHIVE.get((s, n), {})
    path = min(filter(bool, [deal["path"], archive.get("path")]), key=len, default="")
    dest = CACHE / "proof" / PROOF_VERSION / str(s) / f"{n}.json"
    if not path:
        if dest.exists():
            path = json.loads(dest.read_text())
        else:
            native = subprocess.check_output(
                [CACHE / "solve", str(s), str(n), "1", "18000"],
                stderr=subprocess.DEVNULL,
            )
            path = json.loads(native)["path"] if native else ""
            atomic(dest, json.dumps(path))
    if not path:
        return
    if deal["level"] == "hell" and len(path) // 2 > {1: 200, 2: 240, 4: 320}[s]:
        return
    sig = sha256(path.encode()).hexdigest()[:12]
    dest = CACHE / "audited" / PROOF_VERSION / str(s) / f"{n}-{sig}.json"
    if not dest.exists():
        out = subprocess.check_output([CACHE / "audit", str(s), str(n), path])
        atomic(dest, out.decode())
    audit = json.loads(dest.read_text())
    if deal["level"] == "hell":
        if not (audit["earlyStock"] or audit["witnessSplits"] or audit["provenLoss"]):
            return
        if audit["foundRecovery"] > audit["forks"] * 0.55:
            return
    return {**deal, "moves": len(path) // 2, "path": path, "audit": audit}


def merit(d):
    m = d["metrics"]
    if d["level"] == "hell":
        return (m["rate"], m["cap"], -m["setbacks"], -m["decisions"], d["seed"])
    if d["level"] == "easy":
        return (-m["rate"], -m["strong"], d["seed"])
    easy, med, hard, _ = BANDS[d["suits"]]
    lo, hi = (med, easy) if d["level"] == "medium" else (hard, med)
    return (abs(m["rate"] - (hi + lo) / 2), d["seed"])


def select(s, pool, history):
    # Select only from the declared sweep blocks, never arbitrary cached pilot
    # rows. Approved ranges and screen decisions completely determine the run.
    blocks = sorted((CACHE / "blocks").glob(f"{s}-*.json"))
    proof_from_screen = {}
    for f in blocks:
        for n, path in json.loads(f.read_text()):
            if path:
                proof_from_screen[n] = path
            else:
                proof_from_screen.setdefault(n, "")
    # Previously certified seeds can enter only their immutable historical tier.
    for (t, n), d in ARCHIVE.items():
        if t == s:
            proof_from_screen.setdefault(n, d["path"])
    candidates = []
    for n, path in sorted(proof_from_screen.items()):
        row = evaluate((s, n, "panel"))
        m = metrics(row["trials"])
        if level(m, s) is None:
            continue
        if path and (not row["path"] or len(path) < len(row["path"])):
            row["path"] = path
        candidates.append(row)
    # Re-evaluate enough candidates in each band in independent batches.
    # Exhaust the queue when a band is scarce; never fill it with a different grade.
    groups = {l: [] for l in LEVELS}
    for row in candidates:
        m = metrics(row["trials"])
        l = level(m, s)
        if l == "hell" and history.get((s, row["seed"]), l) != l:
            continue
        groups[l].append(
            (
                merit(
                    dict(
                        level=l, suits=s, seed=row["seed"], metrics={**m, "setbacks": 0}
                    )
                ),
                row,
            )
        )
    found = {l: [] for l in LEVELS}
    if s == 4:
        # A single win in the 32-game pilot is ambiguous. Reassess the entire
        # positive tail with 128 more games and route upward OR downward.
        promising = [r for l in LEVELS[:3] for _, r in groups[l]]
        for deal in pool.map(refine, promising):
            if deal and history.get((s, deal["seed"]), deal["level"]) == deal["level"]:
                found[deal["level"]].append(deal)
    for l in LEVELS:
        queue = [row for _, row in sorted(groups[l], key=lambda x: x[0])]
        if s == 4:
            certified = []
            for i in range(0, len(found[l]), 128):
                batch = sorted(found[l], key=merit)[i : i + 128]
                certified.extend(d for d in pool.map(certify, batch) if d)
                if len(certified) >= TARGET:
                    break
            found[l] = certified
            if l != "hell":
                queue = []
            else:
                queue.sort(
                    key=lambda r: (not bool(r["path"]), metrics(r["trials"])["hidden"])
                )
        for i in range(0, len(queue), 128):
            if len(found[l]) >= TARGET:
                break
            refined = [
                d
                for d in pool.map(refine, queue[i : i + 128])
                if d and d["level"] == l and history.get((s, d["seed"]), l) == l
            ]
            found[l].extend(d for d in pool.map(certify, refined) if d)
        found[l] = sorted(found[l], key=merit)[:TARGET]
        print(s, l, len(found[l]), flush=True)
    return [d for l in LEVELS for d in found[l]]


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--jobs", type=int, default=8)
    p.add_argument("--suits", nargs="+", type=int, default=[1, 2, 4])
    a = p.parse_args()
    compile_tools()
    existing = json.loads((ROOT / "data/spider-ranked-deals.json").read_text())
    history = {k: v["level"] for k, v in ARCHIVE.items()}
    for s, pools in existing.get("legacy", {}).items():
        for l, ns in pools.items():
            history.update({(int(s), n): l for n in ns})
    for d in existing["deals"]:
        history[d["suits"], d["seed"]] = d["level"]
    with ThreadPoolExecutor(a.jobs) as pool:
        for s in a.suits:
            selected = select(s, pool, history)
            atomic(CACHE / f"selected-{s}.json", json.dumps(selected))
    if set(a.suits) != {1, 2, 4}:
        return
    deals = sum(
        (json.loads((CACHE / f"selected-{s}.json").read_text()) for s in (1, 2, 4)), []
    )
    active = {(d["suits"], d["seed"]) for d in deals}
    legacy = {
        s: {
            l: sorted(
                n
                for (t, n), v in history.items()
                if t == s and v == l and (s, n) not in active
            )
            for l in LEVELS
        }
        for s in (1, 2, 4)
    }
    if any(
        not any(d["suits"] == s and d["level"] == l for d in deals)
        for s in (1, 2, 4)
        for l in LEVELS
    ):
        raise SystemExit("Empty active pool; existing published files preserved")
    catalog = dict(
        version=3,
        rating="public-policy-panel-v1",
        targetPerLevel=TARGET,
        legacy=legacy,
        deals=deals,
    )
    atomic(CACHE / "proposal.json", json.dumps(catalog, indent=1) + "\n")
    measurements = CACHE / "recovery.csv"
    subprocess.run(["python3", HERE / "recovery.py", "--catalog", CACHE / "proposal.json",
                    "--output", measurements], check=True)
    subprocess.run(
        ["node", ROOT / "scripts/build-ranked-deals.mjs", CACHE / "proposal.json", measurements],
        check=True,
    )


if __name__ == "__main__":
    main()
