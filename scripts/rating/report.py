"""Compare v2 and v3 on a pre-reserved bank; never feed these results to selection."""

import csv
from concurrent.futures import ThreadPoolExecutor
from io import StringIO
import json
import statistics as st
from collections import defaultdict
from evaluate import (
    ROOT,
    CACHE,
    LEGACY,
    LEVELS,
    BOTS,
    metrics,
    evaluate,
    compile_tools,
    atomic,
)
from catalog import score


def counts(r):
    return [sum(t[3] for t in r["trials"] if t[0] == b and not t[2]) for b in range(8)]


def ranks(xs):
    grouped = defaultdict(list)
    for i, x in enumerate(xs):
        grouped[x].append(i)
    result = [0] * len(xs)
    offset = 0
    for x, idx in sorted(grouped.items()):
        for i in idx:
            result[i] = offset + (len(idx) + 1) / 2
        offset += len(idx)
    return result


def percent(x):
    return f"{x * 100:.1f}%"


def table(head, rows):
    return "\n".join(
        ["| " + " | ".join(head) + " |", "|" + "---|" * len(head)]
        + ["| " + " | ".join(map(str, row)) + " |" for row in rows]
    )


def main():
    compile_tools()
    catalog = json.loads((ROOT / "data/spider-ranked-deals.json").read_text())
    cohorts = {"legacy": LEGACY, "active": catalog["deals"]}
    records = {}
    observed = {}
    tables = []
    csvfile = StringIO()
    out = csv.writer(csvfile, lineterminator="\n")
    out.writerow(
        [
            "catalog",
            "suits",
            "level",
            "seed",
            "oldScore",
            "work",
            "witnessMoves",
            "selectionScore",
            "evaluationScore",
            "attempts",
            "wins",
            "lookaheadWins",
            *BOTS,
            "deadlock",
            "cap",
            "hiddenRemaining",
            "firstEmptyTurn",
            "decisions",
            "splits",
            "ordering",
            "stockTiming",
            "recoveryLoss",
            "recoveryPairs",
        ]
    )
    with ThreadPoolExecutor(8) as pool:
        for label, deals in cohorts.items():
            keys = [
                (
                    d["suits"],
                    d["seed"],
                    "validation4" if d["suits"] == 4 else "validation",
                )
                for d in deals
            ]
            records[label] = []
            observed[label] = []
            for d, r in zip(deals, pool.map(evaluate, keys)):
                c = counts(r)
                m = metrics(r["trials"])
                value = score(m, d["suits"])
                records[label].append([d["suits"], d["level"], d["seed"], c])
                observed[label].append((d, c, m, value))
                out.writerow(
                    [
                        label,
                        d["suits"],
                        d["level"],
                        d["seed"],
                        d["score"] if label == "legacy" else "",
                        d.get("work", ""),
                        d["moves"],
                        d["score"] if label == "active" else "",
                        value,
                        256 if d["suits"] == 4 else 64,
                        sum(c),
                        c[6],
                        *c,
                        *[
                            round(m[k], 4)
                            for k in (
                                "dead",
                                "cap",
                                "hidden",
                                "emptyTurn",
                                "decisions",
                                "splits",
                                "order",
                                "timing",
                                "recoveryLoss",
                                "recoveryPairs",
                            )
                        ],
                    ]
                )
    atomic(
        ROOT / "data/rating-validation.json",
        json.dumps(
            {
                "variants": {"1": [160, 167], "2": [160, 167], "4": [160, 191]},
                **records,
            },
            separators=(",", ":"),
        )
        + "\n",
    )
    atomic(ROOT / "data/rating-benchmark.csv", csvfile.getvalue())
    lines = [
        "# Spider deal benchmark",
        "",
        "Each held-out rate uses eight fresh tie-break variants per policy for one and two suits (64 games per seed), and 32 per policy for four suits (256 games per seed). The two paired interventions are excluded from the win rate. All cohorts use the same variants. A seed, rather than an individual bot game, is the unit for comparing tiers. These are policy measurements. Human win rates have not been measured.",
        "",
        "## Before and after",
        "",
    ]
    cohort = lambda tag, s, l: [
        r for r in observed[tag] if r[0]["suits"] == s and r[0]["level"] == l
    ]
    rows = []
    for s in (1, 2, 4):
        for l in LEVELS:
            a, b = cohort("legacy", s, l), cohort("active", s, l)
            rows.append(
                [
                    s,
                    l,
                    len(a),
                    percent(st.mean(m["rate"] for _, _, m, _ in a)),
                    percent(st.mean(m["strong"] for _, _, m, _ in a)),
                    len(b),
                    128 - len(b),
                    percent(st.mean(m["rate"] for _, _, m, _ in b)),
                    percent(st.mean(m["strong"] for _, _, m, _ in b)),
                ]
            )
    lines += [
        table(
            [
                "Suits",
                "Level",
                "Old n",
                "Old wins",
                "Old lookahead",
                "New n",
                "Short of 128",
                "New wins",
                "New lookahead",
            ],
            rows,
        ),
        "",
        "## Policy win rates by suit and catalog",
        "",
    ]
    rows = []
    for s in (1, 2, 4):
        for tag in cohorts:
            a = [r for r in observed[tag] if r[0]["suits"] == s]
            rows.append(
                [
                    s,
                    tag,
                    *[
                        percent(
                            st.mean(c[i] / (32 if s == 4 else 8) for _, c, _, _ in a)
                        )
                        for i in range(8)
                    ],
                ]
            )
    lines += [
        table(["Suits", "Catalog", *BOTS], rows),
        "",
        "## Score distribution and overlap",
        "",
        "Each cell gives the minimum / median / maximum held-out score. The adjacent inversion rate is the probability that a deal labelled easier scores higher than a deal from the next tier, with ties counted as half.",
        "",
    ]
    rows = []
    for s in (1, 2, 4):
        for tag in cohorts:
            groups = [[v for *_, v in cohort(tag, s, l)] for l in LEVELS]
            summaries = [
                f"{min(g):.1f} / {st.median(g):.1f} / {max(g):.1f}" for g in groups
            ]
            inversions = [
                percent(st.mean((a > b) + 0.5 * (a == b) for a in g for b in h))
                for g, h in zip(groups, groups[1:])
            ]
            rows.append([s, tag, *summaries, " / ".join(inversions)])
    lines += [
        table(
            ["Suits", "Catalog", *LEVELS, "Adjacent inversions E–M / M–H / H–Hell"],
            rows,
        ),
        "",
        "Across original seeds, Spearman correlations of old DFS-based score with the held-out policy score were "
        + ", ".join(
            f"{s} suit {st.correlation(ranks([d['score'] for d, _, _, _ in observed['legacy'] if d['suits'] == s]), ranks([v for d, _, _, v in observed['legacy'] if d['suits'] == s])):.3f}"
            for s in (1, 2, 4)
        )
        + ".",
        "",
        "## Every historical one-suit Hell seed",
        "",
    ]
    rows = []
    for d, c, m, v in cohort("legacy", 1, "hell"):
        panel = metrics(evaluate((1, d["seed"], "panel"))["trials"])
        rows.append(
            [
                d["seed"],
                d["work"],
                d["moves"],
                d["score"],
                v,
                percent(panel["rate"]),
                percent(m["rate"]),
                percent(m["strong"]),
            ]
        )
    lines += [
        table(
            [
                "Seed",
                "Old work",
                "Witness moves",
                "Old score",
                "Held-out score",
                "Pilot wins",
                "Held-out wins",
                "Held-out lookahead",
            ],
            rows,
        ),
        "",
    ]
    for s in (1, 2, 4):
        a = cohort("legacy", s, "hell")
        easy = [str(d["seed"]) for d, c, m, v in a if m["rate"] >= 0.8]
        medium = [str(d["seed"]) for d, c, m, v in a if 0.5 <= m["rate"] < 0.8]
        lines += [
            f"{s} suit, old Hell seeds reaching the original Easy band: {', '.join(easy) or 'none'}. Reaching Medium: {', '.join(medium) or 'none'}.",
            "",
        ]
    lines += ["## One-suit strategic evidence", ""]
    rows = []
    for l in LEVELS:
        a = cohort("active", 1, l)
        audits = [d["audit"] for d, _, _, _ in a]
        rows.append(
            [
                l,
                round(st.mean(m["hidden"] for _, _, m, _ in a), 1),
                round(st.mean(m["emptyTurn"] for _, _, m, _ in a), 1),
                percent(st.mean(m["cap"] for _, _, m, _ in a)),
                sum(t["provenLoss"] > 0 for t in audits),
                sum(t["provenLoss"] for t in audits),
                sum(t["forks"] for t in audits),
                percent(
                    sum(t["foundRecovery"] for t in audits)
                    / sum(t["forks"] for t in audits)
                ),
                round(st.mean(t["witnessSplits"] for t in audits), 1),
            ]
        )
    lines += [
        table(
            [
                "Level",
                "Hidden at stop",
                "First empty turn (256 censored)",
                "Turn-limit rate",
                "Seeds with certified trap",
                "Certified losing forks",
                "Forks audited",
                "Verified recoveries",
                "Splits on winning path",
            ],
            rows,
        ),
        "",
        "A fork is a high-ranked hint or a legal stock alternative at a position on a winning path. Exact forced dead ends and fully closed small components certify forward loss. A 96-expansion search can prove recovery by winning. All other branches are unknown. Counts refer to fork occurrences on the sampled path, not unique traps or forced splits. Undo can return to the fork.",
        "",
        "## Candidate population",
        "",
    ]
    rows = []
    for s in (1, 2, 4):
        for scout in (False, True):
            files = [
                p
                for p in (CACHE / "blocks").glob(f"{s}-*.json")
                if ("-opening" in p.stem) == scout
            ]
            if files:
                rows.append(
                    [
                        s,
                        "opening + public policies" if scout else "public policies",
                        sum(int(p.stem.split("-")[2]) for p in files),
                        sum(len(json.loads(p.read_text())) for p in files),
                    ]
                )
    lines += [
        table(["Suits", "Screen", "Seed evaluations", "Admitted to panel"], rows),
        "",
        "See the CSV for per-seed rates, the eight strategy counts, both score systems and additional gameplay metrics. The compact validation JSON preserves the actual per-strategy win counts used by the tests. Re-running the report replays the policy bank or reuses its deterministic checkpoints.",
    ]
    challenge = ROOT / "data/rating-challenger.csv"
    if challenge.exists():
        with challenge.open() as f:
            evidence = list(csv.DictReader(f))
        lines += [
            "",
            "## Independent three-ply planner",
            "",
            "A separate policy implementation played four variants of every one-suit Hard and Hell seed. It keeps three candidate moves per ply and stops at newly revealed information. These games were reserved for external validation and do not affect ranking.",
            "",
        ]
        rows = []
        for tag in cohorts:
            for l in ("hard", "hell"):
                batch = [r for r in evidence if r["catalog"] == tag and r["level"] == l]
                expected = {
                    d["seed"]
                    for d in cohorts[tag]
                    if d["suits"] == 1 and d["level"] == l
                }
                if {int(r["seed"]) for r in batch} != expected:
                    raise ValueError("Regenerate challenger evidence for this catalog")
                wins = sum(int(r["winsOf4"]) for r in batch)
                rows.append(
                    [tag, l, wins, 4 * len(batch), percent(wins / (4 * len(batch)))]
                )
        lines += [table(["Catalog", "Level", "Wins", "Attempts", "Win rate"], rows)]
    atomic(ROOT / "data/rating-benchmark.md", "\n".join(lines) + "\n")


if __name__ == "__main__":
    main()
