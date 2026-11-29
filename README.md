# token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/alexbot233/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/alexbot233/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar ranks every pre-token protocol in a sealed DeFiLlama snapshot by an implied value derived from the snapshot itself: the median market-cap/TVL multiple of token-bearing peers, capped seven-day momentum and tenure without a token, while protocols whose token already trades stay separate with observed market caps. It ships a plain dark dashboard with sortable, filterable rows, exact per-protocol model breakdowns and costed, timed farm plans.

## How the model works

Comparables are snapshot rows with a traded token, a market cap and at least $10M TVL; their median mcap/TVL multiple, clamped to 0.05x-8x, is the shared yardstick.
Each pre-token row is valued as TVL x base multiple x momentum x age: momentum is 1 + clamp(7d, -60, +120)/100 x 0.5, and age is 0.85x under 90 days, 1x through one year, then rising to 1.25x by three years.
Missing momentum or listing age contributes 1x; the result is rounded to whole USD with a $90T cap, and protocols whose token already trades are shown separately at their observed market cap.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=d5a50dzy&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
