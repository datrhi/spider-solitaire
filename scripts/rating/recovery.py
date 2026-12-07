"""Measure paired blind play and bounded undo on every active one-suit seed."""
import argparse
import csv
import json
import subprocess
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--catalog", type=Path, default=ROOT / "data/spider-ranked-deals.json")
    parser.add_argument("--output", type=Path, default=ROOT / "data/one-suit-recovery.csv")
    args = parser.parse_args()
    catalog = json.loads(args.catalog.read_text())
    seeds = sorted(d["seed"] for d in catalog["deals"] if d["suits"] == 1)
    with tempfile.TemporaryDirectory() as tmp:
        exe = Path(tmp) / "recovery"
        subprocess.run(["cc", "-O3", "-fno-builtin", HERE / "recovery.c", HERE / "policy.c", "-o", exe], check=True)
        def batch(seeds):
            inputs = "".join(f"{seed}\n" for seed in seeds)
            samples = []
            for offset in (0, 512):
                output = subprocess.check_output([exe, str(offset)], input=inputs, text=True)
                samples.append([list(map(int, row.split(","))) for row in output.splitlines()])
            return [a + b[1:] for a, b in zip(*samples, strict=True)]
        with ThreadPoolExecutor(8) as pool:
            rows = [r for part in pool.map(batch, [seeds[i:i+8] for i in range(0,len(seeds),8)]) for r in part]
    destination = args.output
    with tempfile.NamedTemporaryFile("w", dir=destination.parent, delete=False) as f:
        w = csv.writer(f, lineterminator="\n")
        w.writerow(["seed","straight","rescued","validationStraight","validationRescued"])
        w.writerows(rows)
    Path(f.name).replace(destination)

if __name__ == "__main__":
    main()
