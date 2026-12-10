# token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/alexbot233/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/alexbot233/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar ranks pre-token protocols in a sealed DefiLlama snapshot by an implied value derived from snapshot comparables. It fits a Huber-robust log-log size curve (mcap vs TVL), applies category shrinkage, and multiplies by a logistic peer-odds model; every term is tested on deterministic held-out folds and exported as evidence. Live-token protocols are set aside with observed market caps and LOO miss. The dashboard is a plain dark local page with sortable/filterable rows, per-row model chain, and costed farm plans.

## How the model works

Comparables: snapshot protocols with a trading token (mcap>0, gecko_id+symbol, TVL >= $10M). Size curve: Huber (delta=1.345*MAD) fit of log10(mcap) on log10(tvl), reported with slope±SE, LOO median miss, and two deterministic held-out half-split misses; kept only if it beats a median-multiple baseline on both folds.
Category shrinkage: mean log10 residual per category shrunk toward 0 with weight n/(n+20); evidence shows per-category shrink and held-out P25-P75 predicted-cap range.
Peer odds: logistic regression trained on comparables vs tokenless>60d (2,000 gradient steps, lr 0.1, L2 0.1) with deterministic 30% held-out AUC/Brier reported. Base features: log10(tvl), age/365, chain_count. Extended features tested and kept (held-out AUC improved 0.745→0.800, Brier 0.150→0.137 vs base): category token-rate signal shrunk n/(n+20), 7d momentum clamp, age<365d, TVL<$50M.
Implied value = round(TVL * 10^(size-curve + category-shrink) * (0.5 + 0.5*odds) * fitted-age-factor), whole USD, min $1, cap $80T. Momentum and age were both tested on held-out folds; only terms that beat the kept model on both folds are kept (age kept when fitted; momentum reported as tested/not used when it fails).
Bootstrap: 200 deterministic bootstrap refits of the size curve produce per-row rank ranges (p10/p50/p90). Ledger counts every snapshot protocol (ranked / live / excluded-bridge / excluded-staked-form / excluded-other) to the exact snapshot total.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=d5a50dzy&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
