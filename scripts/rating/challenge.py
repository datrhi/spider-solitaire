"""Separate policy implementation, never consulted by the catalog selector."""

from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
import subprocess
import tempfile
from evaluate import ROOT, HERE, LEGACY, atomic


def main():
    active = json.loads((ROOT / "data/spider-ranked-deals.json").read_text())["deals"]
    keys = [
        (tag, d["level"], d["seed"])
        for tag, deals in [("legacy", LEGACY), ("active", active)]
        for d in deals
        if d["suits"] == 1 and d["level"] in ("hard", "hell")
    ]
    with tempfile.TemporaryDirectory() as tmp:
        exe = Path(tmp) / "challenge"
        subprocess.run(
            [
                "cc",
                "-O3",
                "-fno-builtin",
                HERE / "challenger.c",
                HERE / "challenge-run.c",
                "-o",
                exe,
            ],
            check=True,
        )

        def trial(key):
            tag, level, seed = key
            line = subprocess.check_output([exe], input=f"1 {seed}\n", text=True)
            return [tag, level, seed, int(line.split(",")[2])]

        with ThreadPoolExecutor(8) as pool:
            rows = list(pool.map(trial, keys))
    atomic(
        ROOT / "data/rating-challenger.csv",
        "catalog,level,seed,winsOf4\n"
        + "".join(",".join(map(str, r)) + "\n" for r in rows),
    )
    for tag, level in dict.fromkeys((r[0], r[1]) for r in rows):
        counts = [r[3] for r in rows if r[:2] == [tag, level]]
        print(tag, level, sum(counts), 4 * len(counts))


if __name__ == "__main__":
    main()
