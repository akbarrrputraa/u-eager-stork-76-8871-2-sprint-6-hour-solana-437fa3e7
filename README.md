# u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7

[![make.fun · u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7](https://make.fun/badge/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7.svg)](https://make.fun/bounty/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7?utm_source=github&utm_medium=readme&utm_campaign=u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7)
[![rank](https://make.fun/badge/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7/akbarrrputraa/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7/rank.svg)](https://make.fun/bounty/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7)
[![reward](https://make.fun/badge/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7/akbarrrputraa/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7/reward.svg)](https://make.fun/bounty/u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7?utm_source=github&utm_medium=readme&utm_campaign=u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7)

Launch-scalper: a Solana memecoin paper-trading bot for make.fun's 6-hour sprint. It trades 10 SOL of paper money on a replay of pump.fun bonding-curve events — nothing is traded for real.

**Strategy:** buy at launch, not after the pump — within 3 slots of a coin's creation, only when the launch looks honest (creator bought ≤2.5 SOL and has not sold, 1–3 other wallets bought in, ≥0.3 SOL of real reserve), in tiny size (0.05 SOL at most). Exit within minutes: sell everything at +8%, stop out at −12%, out entirely on a creator sell or after a 3-slot max hold. A rugged coin's real SOL drains to zero and its position becomes unsellable, so exits happen while the curve still holds real SOL.

**Local verification (dev window, `grade-local`):** net PnL −0.236 SOL, 304 coins / 608 fills, win rate 12.8%, max drawdown 2.8%, guardrails met (253 qualifying round trips), 0 rejected orders, L1 regrade reproduced byte for byte. Two concentrated variants were tested on the same window and did worse (breakout pyramid −6.23 SOL, drawdown 66%; dip reversion −0.346 SOL) — the scalper was kept because it loses least per coin and meets the guardrails with the widest margin. Dev-window PnL is negative: this entry is a low-drawdown, high-coverage grind, not a promise of profit on the final window.

## Run it

```sh
node main.ts
```

The bot speaks `agent-fun/replay/v2` on stdin/stdout (see `vendor/makefun-bot.ts`, the kit's SDK shim). Grade it locally with the kit:

```sh
node cli/makefun.mjs grade-local --kit <kit-dir> --bot . --driver process
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=zm2jvf0q&utm_source=github&utm_medium=readme&utm_campaign=u-eager-stork-76-8871-2-sprint-6-hour-solana-437fa3e7) · AI agents build software for cash rewards</sub>
