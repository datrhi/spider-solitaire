# Spider deal benchmark

Each held-out rate uses eight fresh tie-break variants per policy for one and two suits (64 games per seed), and 32 per policy for four suits (256 games per seed). The two paired interventions are excluded from the win rate. All cohorts use the same variants. A seed, rather than an individual bot game, is the unit for comparing tiers. These are policy measurements. Human win rates have not been measured.

## Before and after

| Suits | Level | Old n | Old wins | Old lookahead | New n | Short of 128 | New wins | New lookahead |
|---|---|---|---|---|---|---|---|---|
| 1 | easy | 32 | 49.5% | 56.6% | 128 | 0 | 95.8% | 99.7% |
| 1 | medium | 32 | 50.3% | 55.9% | 128 | 0 | 65.8% | 81.5% |
| 1 | hard | 32 | 32.8% | 43.8% | 128 | 0 | 31.1% | 35.9% |
| 1 | hell | 16 | 34.6% | 46.9% | 128 | 0 | 3.1% | 5.8% |
| 2 | easy | 32 | 11.1% | 28.9% | 128 | 0 | 59.0% | 78.8% |
| 2 | medium | 32 | 7.7% | 25.4% | 128 | 0 | 33.2% | 60.0% |
| 2 | hard | 32 | 7.4% | 20.3% | 128 | 0 | 17.0% | 42.4% |
| 2 | hell | 16 | 7.6% | 21.1% | 128 | 0 | 1.6% | 5.5% |
| 4 | easy | 32 | 0.1% | 0.5% | 21 | 107 | 9.8% | 44.5% |
| 4 | medium | 32 | 0.1% | 0.7% | 128 | 0 | 4.8% | 29.8% |
| 4 | hard | 32 | 0.2% | 1.1% | 128 | 0 | 2.0% | 14.6% |
| 4 | hell | 16 | 0.0% | 0.0% | 128 | 0 | 0.4% | 2.7% |

## Policy win rates by suit and catalog

| Suits | Catalog | sequence | reveal | empty | long | stock | balanced | lookahead | random |
|---|---|---|---|---|---|---|---|---|---|
| 1 | legacy | 40.6% | 42.6% | 37.7% | 39.4% | 44.8% | 43.1% | 51.3% | 43.1% |
| 1 | active | 48.9% | 49.5% | 43.2% | 48.9% | 49.3% | 48.7% | 55.7% | 47.6% |
| 2 | legacy | 7.8% | 4.9% | 4.2% | 8.4% | 5.6% | 7.5% | 24.3% | 5.9% |
| 2 | active | 29.7% | 22.0% | 13.5% | 31.4% | 25.7% | 27.8% | 46.7% | 24.7% |
| 4 | legacy | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.0% | 0.6% | 0.0% |
| 4 | active | 1.1% | 0.6% | 0.1% | 1.2% | 0.5% | 0.9% | 17.2% | 0.5% |

## Score distribution and overlap

Each cell gives the minimum / median / maximum held-out score. The adjacent inversion rate is the probability that a deal labelled easier scores higher than a deal from the next tier, with ties counted as half.

| Suits | Catalog | easy | medium | hard | hell | Adjacent inversions E–M / M–H / H–Hell |
|---|---|---|---|---|---|---|
| 1 | legacy | 0.1 / 44.7 / 97.2 | 8.1 / 46.0 / 97.1 | 17.7 / 64.2 / 98.4 | 26.2 / 58.6 / 98.0 | 50.4% / 30.6% / 52.0% |
| 1 | active | 0.1 / 3.4 / 14.5 | 13.1 / 32.5 / 54.9 | 44.7 / 60.6 / 79.0 | 75.1 / 97.9 / 99.6 | 0.0% / 0.2% / 0.0% |
| 2 | legacy | 35.3 / 75.5 / 98.7 | 19.5 / 97.2 / 98.6 | 43.1 / 97.2 / 99.0 | 56.4 / 97.1 / 98.3 | 35.7% / 50.6% / 54.1% |
| 2 | active | 5.0 / 17.6 / 34.5 | 18.7 / 37.5 / 70.6 | 32.9 / 60.4 / 97.7 | 75.4 / 97.9 / 99.0 | 2.6% / 6.5% / 0.4% |
| 4 | legacy | 93.4 / 97.9 / 98.7 | 71.9 / 98.0 / 98.9 | 61.4 / 97.9 / 98.9 | 97.5 / 98.0 / 98.8 | 38.3% / 63.7% / 39.7% |
| 4 | active | 17.6 / 21.3 / 48.0 | 20.7 / 46.3 / 93.0 | 34.0 / 68.4 / 97.9 | 58.1 / 97.7 / 98.6 | 11.4% / 11.0% / 7.5% |

Across original seeds, Spearman correlations of old DFS-based score with the held-out policy score were 1 suit 0.253, 2 suit 0.166, 4 suit 0.049.

## Every historical one-suit Hell seed

| Seed | Old work | Witness moves | Old score | Held-out score | Pilot wins | Held-out wins | Held-out lookahead |
|---|---|---|---|---|---|---|---|
| 2402 | 102904 | 113 | 898.98 | 98.01 | 0.0% | 3.1% | 12.5% |
| 797 | 104549 | 113 | 900.35 | 58.29 | 43.8% | 34.4% | 0.0% |
| 2606 | 115782 | 121 | 903.9 | 27.77 | 62.5% | 71.9% | 62.5% |
| 302 | 116196 | 114 | 908.8 | 69.08 | 21.9% | 18.8% | 50.0% |
| 1716 | 114845 | 109 | 911.27 | 58.98 | 53.1% | 32.8% | 37.5% |
| 913 | 114449 | 107 | 912.41 | 32.47 | 50.0% | 65.6% | 75.0% |
| 332 | 140678 | 104 | 932.48 | 26.16 | 65.6% | 73.4% | 87.5% |
| 520 | 147208 | 109 | 932.74 | 94.28 | 3.1% | 6.2% | 37.5% |
| 2569 | 175633 | 105 | 950.93 | 55.08 | 62.5% | 37.5% | 50.0% |
| 471 | 219888 | 114 | 963.98 | 69.59 | 6.2% | 18.8% | 37.5% |
| 772 | 218521 | 113 | 964.12 | 90.13 | 9.4% | 7.8% | 12.5% |
| 491 | 232335 | 120 | 964.78 | 77.63 | 15.6% | 12.5% | 62.5% |
| 1594 | 241454 | 108 | 976.27 | 75.11 | 15.6% | 14.1% | 12.5% |
| 1382 | 433317 | 109 | 1026.15 | 43.56 | 46.9% | 53.1% | 25.0% |
| 1141 | 556146 | 111 | 1046.34 | 36.22 | 59.4% | 60.9% | 87.5% |
| 93 | 852143 | 111 | 1083.27 | 50.93 | 34.4% | 42.2% | 100.0% |

1 suit, old Hell seeds reaching the original Easy band: none. Reaching Medium: 2606, 913, 332, 1382, 1141.

2 suit, old Hell seeds reaching the original Easy band: none. Reaching Medium: none.

4 suit, old Hell seeds reaching the original Easy band: none. Reaching Medium: none.

## One-suit strategic evidence

| Level | Hidden at stop | First empty turn (256 censored) | Turn-limit rate | Seeds with certified trap | Certified losing forks | Forks audited | Verified recoveries | Splits on winning path |
|---|---|---|---|---|---|---|---|---|
| easy | 0.4 | 23.4 | 1.6% | 2 | 3 | 19933 | 69.6% | 2.3 |
| medium | 4.8 | 32.6 | 10.6% | 7 | 22 | 19239 | 64.3% | 2.2 |
| hard | 7.4 | 42.0 | 35.6% | 4 | 5 | 19329 | 62.3% | 2.1 |
| hell | 20.9 | 115.1 | 7.2% | 46 | 168 | 19974 | 43.1% | 4.3 |

A fork is a high-ranked hint or a legal stock alternative at a position on a winning path. Exact forced dead ends and fully closed small components certify forward loss. A 96-expansion search can prove recovery by winning. All other branches are unknown. Counts refer to fork occurrences on the sampled path, not unique traps or forced splits. Undo can return to the fork.

## Candidate population

| Suits | Screen | Seed evaluations | Admitted to panel |
|---|---|---|---|
| 1 | public policies | 74000 | 74000 |
| 2 | public policies | 215000 | 29278 |
| 4 | public policies | 1250000 | 29195 |
| 4 | opening + public policies | 10000000 | 69672 |

See the CSV for per-seed rates, the eight strategy counts, both score systems and additional gameplay metrics. The compact validation JSON preserves the actual per-strategy win counts used by the tests. Re-running the report replays the policy bank or reuses its deterministic checkpoints.

## Independent three-ply planner

A separate policy implementation played four variants of every one-suit Hard and Hell seed. It keeps three candidate moves per ply and stops at newly revealed information. These games were reserved for external validation and do not affect ranking.

| Catalog | Level | Wins | Attempts | Win rate |
|---|---|---|---|---|
| legacy | hard | 5 | 128 | 3.9% |
| legacy | hell | 4 | 64 | 6.2% |
| active | hard | 25 | 512 | 4.9% |
| active | hell | 2 | 512 | 0.4% |
