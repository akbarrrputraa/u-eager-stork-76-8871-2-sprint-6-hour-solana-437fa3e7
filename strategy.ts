// Launch-scalper: a Solana memecoin paper-trading bot for the pumpfun-replay/v2 harness.
//
// What the dev data taught:
//  - Most pump.fun coins die within minutes, and a dead coin's real SOL reserve
//    drains to ~0, after which a position in it is worthless AND unsellable
//    (a sell whose output exceeds the real reserve is rejected). Exits must
//    therefore happen while the curve still holds real SOL.
//  - A coin's price can only fall back to its creation price, so a stop-loss
//    set below the creation price can never fire. Entries must be near the
//    creation price, where the floor itself caps the loss.
//  - Buying a pump already in progress (+30% and climbing) buys the top:
//    the median coin peaks near there and then fades or rugs in a single slot.
//
// So this bot buys at launch instead of chasing pumps: within a few slots of
// a coin's creation, only when the launch looks honest (the creator did not
// ape in huge, has not sold, and only a handful of other wallets bought in),
// in tiny size, and it gets out within minutes: sell everything at +8%,
// stop out at -12%, out entirely on a creator sell or after a short max hold.
//
// Nothing here trades real money; every order is paper. All decisions come
// only from replayed events and slot numbers, so two runs of the same data
// produce the same orders byte for byte: no clock, no randomness, no network.

import {
  LAMPORTS_PER_SOL,
  type Batch,
  type BotState,
  type OrderInput,
} from './vendor/makefun-bot.ts';

const SOL = LAMPORTS_PER_SOL; // 1_000_000_000n

// ---- tunables (lamports unless noted) ---------------------------------------
const MAX_AGE_SLOTS = 3; // buy only within 3 slots of a coin's creation
const STAKE_LAMPORTS = SOL / 20n; // 0.05 SOL per coin (capped by the 1%-of-reserve rule)
const MIN_BUY_LAMPORTS = SOL / 200n; // 0.005 SOL: smaller buys are not worth the fees
const MIN_REAL_SOL_LAMPORTS = (SOL * 3n) / 10n; // 0.3 SOL of real reserve: a live curve
const MAX_DEV_BUY_LAMPORTS = (SOL * 25n) / 10n; // 2.5 SOL: the creator must not have aped in huge
const MIN_BUYERS = 1; // at least one other wallet bought in
const MAX_BUYERS = 3; // ... but no crowd yet: a quiet, honest launch
const TAKE_PROFIT = 1.08; // sell everything at +8% over cost
const STOP_LOSS = 0.88; // sell everything at -12% from cost
const MAX_HOLD_SLOTS = 3; // out entirely after 3 slots held, whatever the price
const STALE_SLOTS = 9000; // no trade for ~30 min: the coin is dead, free the slot
const MIN_SELL_VALUE_LAMPORTS = SOL / 1000n; // 0.001 SOL: below this a close is not worth it
const SLIPPAGE_BPS = 10000; // exits and entries must fill: a rejected exit is a ride to zero

export interface CoinTrack {
  mint: string;
  creator: string;
  createdSlot: number;
  p0: number; // creation price, lamports per token (float)
  trades: number;
  buySol: bigint;
  sellSol: bigint;
  buyers: Set<string>; // distinct non-creator buyers
  devBuy: bigint; // SOL the creator bought (an honest launch has a small one)
  devSold: boolean; // the creator sold at any point
  high: number; // highest price since creation
  lastPrice: number;
  lastTradeSlot: number;
  boughtSlot: number; // slot this bot placed its buy on this coin (0 = never bought)
}

export class LaunchScalper {
  readonly coins = new Map<string, CoinTrack>();

  /** Fold this batch's events into the per-coin tape. */
  observe(batch: Batch): void {
    for (const e of batch.events) {
      if (e.event === 'CreateEvent') {
        if (!this.coins.has(e.mint)) {
          const p0 = Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves);
          this.coins.set(e.mint, {
            mint: e.mint,
            creator: e.creator,
            createdSlot: e.slot,
            p0,
            trades: 0,
            buySol: 0n,
            sellSol: 0n,
            buyers: new Set(),
            devBuy: 0n,
            devSold: false,
            high: p0,
            lastPrice: p0,
            lastTradeSlot: e.slot,
            boughtSlot: 0,
          });
        }
      } else if (e.event === 'TradeEvent') {
        const c = this.coins.get(e.mint);
        if (c === undefined) continue;
        const price = Number(e.virtual_quote_reserves) / Number(e.virtual_token_reserves);
        c.trades += 1;
        c.lastPrice = price;
        if (price > c.high) c.high = price;
        c.lastTradeSlot = e.slot;
        if (e.is_buy) {
          c.buySol += BigInt(e.sol_amount);
          if (e.user === c.creator) {
            c.devBuy += BigInt(e.sol_amount);
          } else {
            c.buyers.add(e.user);
          }
        } else {
          c.sellSol += BigInt(e.sol_amount);
          if (e.user === c.creator) c.devSold = true;
        }
      } else {
        // CompleteEvent: the curve migrated; the harness closes any position itself.
        this.coins.delete(e.mint);
      }
    }
  }

  /** Price of a mint now, from its latest known reserves. 0 when unknown. */
  priceOf(state: BotState, mint: string): number {
    const curve = state.curves.get(mint);
    if (curve === undefined || curve.virtual_token_reserves === 0n) return 0;
    return Number(curve.virtual_quote_reserves) / Number(curve.virtual_token_reserves);
  }

  /** Decide this batch's orders: exits for every open position, then launch entries. */
  decide(state: BotState, batch: Batch): OrderInput[] {
    this.observe(batch);
    const orders: OrderInput[] = [];
    const caps = state.hello.caps;
    const tx = state.txFeeLamports();
    let free = state.freeCashLamports();
    let slots = caps.max_open_positions - state.committedPositionCount();
    const selling = new Set<string>();
    for (const p of state.pending.values()) if (p.order.side === 'sell') selling.add(p.order.mint);

    // ---- exits: every open position, every batch ----
    for (const [mint, holding] of state.positions) {
      if (selling.has(mint)) continue; // a sell is already in flight for this coin
      const c = this.coins.get(mint);
      const price = this.priceOf(state, mint);
      if (price <= 0 || holding.token_amount === 0n) continue;
      const entry = Number(holding.cost_lamports) / Number(holding.token_amount);
      if (entry <= 0) continue;
      const value = BigInt(Math.floor(Number(holding.token_amount) * price));
      if (c !== undefined) {
        // The creator dumping while we hold is the rug starting: leave at once.
        if (c.devSold) {
          if (value >= MIN_SELL_VALUE_LAMPORTS) {
            orders.push({ side: 'sell', mint, token_amount: holding.token_amount, max_slippage_bps: SLIPPAGE_BPS });
          }
          continue;
        }
        // Dead coin: no trade for a long while and never really ran.
        if (state.slot - c.lastTradeSlot > STALE_SLOTS && price < entry * 1.2) {
          if (value >= MIN_SELL_VALUE_LAMPORTS) {
            orders.push({ side: 'sell', mint, token_amount: holding.token_amount, max_slippage_bps: SLIPPAGE_BPS });
          }
          continue;
        }
        // Out after a short max hold, whatever the price: a launch scalp must not become an investment.
        if (c.boughtSlot > 0 && state.slot - c.boughtSlot > MAX_HOLD_SLOTS) {
          if (value >= MIN_SELL_VALUE_LAMPORTS) {
            orders.push({ side: 'sell', mint, token_amount: holding.token_amount, max_slippage_bps: SLIPPAGE_BPS });
          }
          continue;
        }
      }
      if (price < entry * STOP_LOSS) {
        if (value >= MIN_SELL_VALUE_LAMPORTS) {
          orders.push({ side: 'sell', mint, token_amount: holding.token_amount, max_slippage_bps: SLIPPAGE_BPS });
        }
      } else if (price >= entry * TAKE_PROFIT) {
        if (value >= MIN_SELL_VALUE_LAMPORTS) {
          orders.push({ side: 'sell', mint, token_amount: holding.token_amount, max_slippage_bps: SLIPPAGE_BPS });
        }
      }
    }

    // ---- entries: honest launches only, tiny size ----
    const boughtThisBatch = new Set<string>();
    for (const e of batch.events) {
      if (orders.length >= caps.max_orders_per_batch) break;
      if (e.event !== 'TradeEvent' && e.event !== 'CreateEvent') continue;
      const c = this.coins.get(e.mint);
      if (c === undefined || c.boughtSlot > 0 || boughtThisBatch.has(e.mint)) continue;
      if (state.positions.has(e.mint)) continue;
      const age = state.slot - c.createdSlot;
      if (age > MAX_AGE_SLOTS) continue;
      if (c.buyers.size < MIN_BUYERS || c.buyers.size > MAX_BUYERS) continue;
      if (c.devSold) continue;
      if (c.devBuy > MAX_DEV_BUY_LAMPORTS) continue;
      const curve = state.curves.get(e.mint);
      if (curve === undefined || curve.complete) continue;
      if (curve.real_quote_reserves < MIN_REAL_SOL_LAMPORTS) continue;
      if (slots <= 0) continue;
      const cap = state.maxBuyLamports(e.mint);
      if (cap < MIN_BUY_LAMPORTS) continue;
      const amount = cap < STAKE_LAMPORTS ? cap : STAKE_LAMPORTS;
      if (free < amount + tx) continue;
      orders.push({ side: 'buy', mint: e.mint, quote_lamports: amount, max_slippage_bps: SLIPPAGE_BPS });
      boughtThisBatch.add(e.mint);
      free -= amount + tx;
      slots -= 1;
      c.boughtSlot = state.slot;
    }
    return orders;
  }
}
