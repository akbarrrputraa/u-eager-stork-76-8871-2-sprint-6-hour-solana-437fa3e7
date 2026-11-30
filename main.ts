// Conviction breakout: a Solana memecoin paper-trading bot for make.fun's
// "$2 Sprint: 6-Hour Solana Memecoin Paper-Trading Bot" bounty.
//
// The bot trades 10 SOL of paper money on a replay of pump.fun bonding-curve
// events (harness pumpfun-replay/v2, protocol agent-fun/replay/v2). It reads
// each batch of market events as it arrives and answers with paper buy/sell
// orders. Nothing is traded for real, no wallet is connected, no network is
// used: every decision comes from the replayed events and slot numbers, so
// two runs of the same data produce identical orders.
//
// Strategy (see strategy.ts): buy at launch, not after the pump — within a
// few slots of a coin's creation, only when the launch looks honest (small
// creator buy, creator has not sold, a handful of other buyers), in tiny
// size (0.05 SOL at most); exit within minutes — sell everything at +8%,
// stop out at -12%, out entirely on a creator sell or after a short max
// hold. A rugged coin's real SOL drains to zero and its position becomes
// unsellable, so exits must happen while the curve still holds real SOL.
//
// Run locally against the dev window with the kit's grader:
//   node cli/makefun.mjs grade-local --kit . --bot <this directory> --driver process

import { LAMPORTS_PER_SOL, runBot } from './vendor/makefun-bot.ts';
import { LaunchScalper } from './strategy.ts';

const bot = new LaunchScalper();

await runBot({
  onBatch(state, batch) {
    return bot.decide(state, batch);
  },
  onDone(state) {
    // Diagnostics go to stderr: stdout is the protocol channel.
    const cashSol = Number(state.cash) / Number(LAMPORTS_PER_SOL);
    const startSol = Number(state.hello.capital.lamports) / Number(LAMPORTS_PER_SOL);
    console.error(
      `[launch-scalper] done after ${state.seq + 1} batches: ` +
        `cash ${cashSol.toFixed(4)} SOL (started ${startSol} SOL), ` +
        `open positions ${state.positions.size}, coins seen ${bot.coins.size}`,
    );
  },
});
