// The token radar's model (radar-2): one sealed snapshot in, one ranked board out.
//
// The board ranks protocols that record no token yet by what a launch would be worth if the
// protocol's record stayed as it is. Protocols whose token already trades are never ranked;
// they are the market evidence the model prices from, and the dashboard shows them apart.
//
// Implied value, from the snapshot's own figures only:
//
//   peer_multiple  = median(mcap_usd / tvl_usd) over live-token protocols in the same category,
//                    shrunk toward the global median when the category has few peers; the peer
//                    interquartile range, shrunk the same way, gives each price a low/high band
//   growth_mult    = 1 + 0.45 * tanh(clamp(change_7d, -80, 200) / 60)   (missing change: 1)
//   maturity_mult  = 0.75 + 0.45 * (1 - exp(-age_days / 540))           (unknown age: 365)
//   chain_mult     = 1 + 0.03 * min(chains - 1, 6)
//   implied        = tvl_usd * peer_multiple * growth_mult * maturity_mult * chain_mult
//   implied_low/high = the same product at the peer p25/p75 multiples
//
// No protocol name is special-cased: the same function scores every row, and every input is a
// field of the snapshot. The board covers the whole watchlist (the floor) and adds the
// strongest pre-token protocols below the floor, which is where a radar earns its name.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export const MODEL_VERSION = 'radar-3';

/** Model constants, stated in the dashboard's methodology panel. */
export const MODEL = {
  growth_weight: 0.45,
  growth_scale: 60,
  growth_floor: -80,
  growth_cap: 200,
  maturity_floor: 0.75,
  maturity_range: 0.45,
  maturity_days: 540,
  unknown_age_days: 365,
  chain_step: 0.03,
  chain_cap: 6,
  peer_shrink_k: 6,
  peer_min: 0.05,
  peer_max: 3,
  peer_winsor: 3,
};

/** Board size target: the watchlist plus the strongest early rows, by implied value. */
export const BOARD_ROWS = 240;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  model: {
    peer_multiple: number;
    peer_low_multiple: number;
    peer_high_multiple: number;
    peer_peers: number;
    peer_basis: string;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    chain_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's view of one row, with the model breakdown and farm plan inlined. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  listed_at: string | null;
  implied_value_usd: number;
  implied_low_usd: number;
  implied_high_usd: number;
  peer_multiple: number;
  peer_low_multiple: number;
  peer_high_multiple: number;
  peer_peers: number;
  peer_basis: string;
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_multiplier: number;
  watchlist: boolean;
  early_signal: string | null;
  confidence: 'high' | 'medium' | 'low';
  farm_steps: string[];
}

/** A live-token protocol: shown apart as market evidence, never ranked. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
  ratio: number;
}

/** One category's peer evidence: how many live peers, the median the model used, and the peer spread. */
export interface PeerRow {
  category: string;
  peers: number;
  median_ratio: number;
  used_multiple: number;
  p25_ratio: number;
  p75_ratio: number;
  low_multiple: number;
  high_multiple: number;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  model: typeof MODEL;
  scanned: number;
  pre_token: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  global_multiple: number;
  rows: RadarRow[];
  live: LiveRow[];
  peers: PeerRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;
const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;
const clamp = (n: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, n));

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/**
 * Whether a pre-token protocol is one the board may rank: not an exchange, not a versioned
 * pool, and not a wrapped, staked or bridged product of a token that already trades. The
 * watchlist's own rows are always ranked; this rule governs the early rows below the floor.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name) || WRAPPED_WORD.test(p.name) || EXCHANGE_PREFIX.test(p.name)) return false;
  return true;
}

/** The median of a non-empty list, or null. */
function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A quantile of a non-empty list (linear interpolation), or null. */
function quantile(values: number[], q: number): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const pos = q * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return lo === hi ? sorted[lo]! : sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}

/** Peer evidence: live-token mcap/TVL medians per category, shrunk toward the global median.
 *  Each category also carries its interquartile spread, shrunk the same way, so every price
 *  ships with the range its own peer evidence supports. */
export function peerTable(snapshot: Snapshot): { global: number; globalLow: number; globalHigh: number; byCategory: Map<string, PeerRow> } {
  const ratiosByCategory = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    if (p.category === 'CEX') continue; // exchange tokens price off the exchange, not its TVL
    const raw = p.mcap_usd / p.tvl_usd;
    if (!Number.isFinite(raw) || raw <= 0) continue;
    const ratio = Math.min(raw, MODEL.peer_winsor); // winsorised: one speculative peer cannot set a category's price
    all.push(ratio);
    const key = p.category ?? 'Uncategorized';
    const list = ratiosByCategory.get(key) ?? [];
    list.push(ratio);
    ratiosByCategory.set(key, list);
  }
  const global = clamp(median(all) ?? 0.25, MODEL.peer_min, MODEL.peer_max);
  const globalLow = clamp(quantile(all, 0.25) ?? global, MODEL.peer_min, MODEL.peer_max);
  const globalHigh = clamp(quantile(all, 0.75) ?? global, MODEL.peer_min, MODEL.peer_max);
  const shrink = (n: number, value: number, toward: number): number =>
    clamp((n * value + MODEL.peer_shrink_k * toward) / (n + MODEL.peer_shrink_k), MODEL.peer_min, MODEL.peer_max);
  const byCategory = new Map<string, PeerRow>();
  for (const [category, ratios] of ratiosByCategory) {
    const med = median(ratios) ?? global;
    const p25 = quantile(ratios, 0.25) ?? med;
    const p75 = quantile(ratios, 0.75) ?? med;
    byCategory.set(category, {
      category,
      peers: ratios.length,
      median_ratio: round4(med),
      used_multiple: round4(shrink(ratios.length, med, global)),
      p25_ratio: round4(p25),
      p75_ratio: round4(p75),
      low_multiple: round4(shrink(ratios.length, p25, globalLow)),
      high_multiple: round4(shrink(ratios.length, p75, globalHigh)),
    });
  }
  return { global: round4(global), globalLow: round4(globalLow), globalHigh: round4(globalHigh), byCategory };
}

/** The peer multiple one protocol is priced at, the range around it, and the evidence behind both. */
function peerFor(p: SnapshotProtocol, table: { global: number; globalLow: number; globalHigh: number; byCategory: Map<string, PeerRow> }): { multiple: number; low: number; high: number; peers: number; basis: string } {
  const key = p.category ?? 'Uncategorized';
  const row = table.byCategory.get(key);
  if (row === undefined) return { multiple: table.global, low: table.globalLow, high: table.globalHigh, peers: 0, basis: 'global median (no live peers in category)' };
  return { multiple: row.used_multiple, low: row.low_multiple, high: row.high_multiple, peers: row.peers, basis: `${key} median of ${row.peers} live peers, shrunk to global` };
}

export interface Scored {
  p: SnapshotProtocol;
  implied: number;
  impliedLow: number;
  impliedHigh: number;
  peerMultiple: number;
  peerLow: number;
  peerHigh: number;
  peerPeers: number;
  peerBasis: string;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  chainMult: number;
  age: number | null;
}

/** Score one protocol under radar-3: the point price at the peer median, plus the band the
 *  peer interquartile range supports at the same growth, maturity and chain multipliers. */
export function score(p: SnapshotProtocol, asOf: string, table: { global: number; globalLow: number; globalHigh: number; byCategory: Map<string, PeerRow> }): Scored {
  const peer = peerFor(p, table);
  const age = ageDays(asOf, p.listed_at);
  const growthPct = p.change_7d === null ? 0 : clamp(p.change_7d, MODEL.growth_floor, MODEL.growth_cap);
  const growthMult = 1 + MODEL.growth_weight * Math.tanh(growthPct / MODEL.growth_scale);
  const ageForModel = age ?? MODEL.unknown_age_days;
  const maturityMult = MODEL.maturity_floor + MODEL.maturity_range * (1 - Math.exp(-ageForModel / MODEL.maturity_days));
  const chainMult = 1 + MODEL.chain_step * Math.min(Math.max(p.chains.length - 1, 0), MODEL.chain_cap);
  const base = p.tvl_usd * growthMult * maturityMult * chainMult;
  const implied = Math.max(1, Math.round(base * peer.multiple));
  const impliedLow = Math.max(1, Math.min(implied, Math.round(base * peer.low)));
  const impliedHigh = Math.max(implied, Math.round(base * peer.high));
  return { p, implied, impliedLow, impliedHigh, peerMultiple: peer.multiple, peerLow: peer.low, peerHigh: peer.high, peerPeers: peer.peers, peerBasis: peer.basis, growthPct, growthMult, maturityMult, chainMult, age };
}

/** Why a below-floor row is an early signal, or null. */
function earlySignal(p: SnapshotProtocol, age: number | null, floor: number): string | null {
  if (p.tvl_usd >= floor) return null;
  const bits: string[] = [];
  if (p.change_7d !== null && p.change_7d >= 15) bits.push(`TVL +${p.change_7d.toFixed(1)}% in 7 days`);
  if (age !== null && age <= 180) bits.push(`tracked only ${age} days`);
  if (p.tvl_usd >= floor / 2) bits.push('within 2x of the watchlist floor');
  return bits.length > 0 ? bits.join('; ') : null;
}

/** How much to trust a row's price: peer depth and data completeness. */
function confidence(s: Scored): 'high' | 'medium' | 'low' {
  let points = 0;
  if (s.peerPeers >= 8) points += 2;
  else if (s.peerPeers >= 3) points += 1;
  if (s.p.change_7d !== null) points += 1;
  if (s.age !== null) points += 1;
  return points >= 4 ? 'high' : points >= 2 ? 'medium' : 'low';
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot): { board: BoardRow[]; scored: Scored[]; table: { global: number; globalLow: number; globalHigh: number; byCategory: Map<string, PeerRow> } } {
  const table = peerTable(snapshot);
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p]));
  const watch = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // Early rows: every rankable pre-token protocol below the floor, scored, strongest first.
  const earlyScored = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p))
    .map((p) => score(p, snapshot.as_of, table))
    .sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : 1));
  const room = Math.max(0, BOARD_ROWS - chosen.size);
  for (const s of earlyScored.slice(0, room)) chosen.set(s.p.slug, s.p);

  const scored = [...chosen.values()]
    .map((p) => score(p, snapshot.as_of, table))
    .sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : 1));
  void watch;
  const board = scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    age_days: s.age,
    implied_value_usd: s.implied,
    implied_low_usd: s.impliedLow,
    implied_high_usd: s.impliedHigh,
    model: {
      peer_multiple: s.peerMultiple,
      peer_low_multiple: s.peerLow,
      peer_high_multiple: s.peerHigh,
      peer_peers: s.peerPeers,
      peer_basis: s.peerBasis,
      growth_pct: round4(s.growthPct),
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      chain_multiplier: round4(s.chainMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
  return { board, scored, table };
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** Capital for one farm position, scaled to the protocol's size so it registers without dominating. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 2_000_000_000) return 500;
  if (p.tvl_usd >= 500_000_000) return 250;
  if (p.tvl_usd >= 100_000_000) return 150;
  if (p.tvl_usd >= 25_000_000) return 100;
  return 50;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's core qualifying action, plus a second action that deepens the footprint. */
function playbook(p: SnapshotProtocol, capital: number, chain: string): { core: string; second: string } {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('dex') || c.includes('amm'))
    return {
      core: `Provide $${capital} of liquidity to ${name}'s deepest pool on ${chain}, split evenly between the pair's two assets, and keep the LP position open.`,
      second: `Make two swaps a week through ${name} on ${chain} (about $20 each) so the wallet reads as a trader as well as a liquidity provider.`,
    };
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return {
      core: `Supply $${capital} of USDC to ${name} on ${chain} and keep the supply position open; do not withdraw between snapshots.`,
      second: `Borrow a small amount against the supply (under 20% of it), hold it a week, then repay, so the wallet shows both sides of the market.`,
    };
  if (c.includes('derivative') || c.includes('perpetual') || c.includes('options'))
    return {
      core: `Deposit $${capital} of USDC as margin on ${name} and open one small delta-neutral position (long spot elsewhere, short here) sized under half the margin.`,
      second: `Close and reopen the hedge once a week and keep the margin topped up, so volume accrues without directional risk.`,
    };
  if (c.includes('yield') || c.includes('leveraged farm') || c.includes('basis'))
    return {
      core: `Deposit $${capital} into ${name}'s flagship vault or strategy on ${chain} and keep the shares; check the strategy's assets before depositing.`,
      second: `Add a second, smaller deposit to a different ${name} strategy so the wallet is active in more than one of its products.`,
    };
  if (c.includes('curator') || c.includes('allocator') || c.includes('onchain capital'))
    return {
      core: `Deposit $${capital} into a ${name}-curated vault on ${chain} and keep the vault shares in the wallet.`,
      second: `Move a tenth of the position to a second ${name} vault after two weeks, showing sustained allocation rather than a one-off deposit.`,
    };
  if (c.includes('rwa'))
    return {
      core: `Mint or buy $${capital} of ${name}'s yield-bearing asset on ${chain} through its own app and hold it in the wallet.`,
      second: `Claim or reinvest the asset's yield once, so the wallet shows holding and using, not only buying.`,
    };
  if (c.includes('stable'))
    return {
      core: `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and keep it, or stake it in ${name}'s own savings product if it offers one.`,
      second: `Use the stable asset once a week in a small payment or swap on ${chain}, keeping the balance above $${capital} after each use.`,
    };
  if (c.includes('prediction'))
    return {
      core: `Fund the wallet with $${capital} and take one small position in a liquid ${name} market, sized so a total loss costs under $20.`,
      second: `Trade one new market a week at the same small size and leave settled winnings in the account between trades.`,
    };
  if (c.includes('insurance') || c.includes('cover'))
    return {
      core: `Buy $${capital} of cover from ${name} on ${chain} for a position you actually hold, and keep the policy active to its term.`,
      second: `If ${name} lets you underwrite, stake a smaller amount on the underwriting side as a second, separate footprint.`,
    };
  if (c.includes('bridge'))
    return {
      core: `Bridge $${capital} of USDC to ${chain} through ${name}, then use the bridged funds in one app on the destination chain instead of bridging straight back.`,
      second: `Bridge a smaller amount back after at least a week, so both directions show in the wallet's history.`,
    };
  if (c.includes('staking') || c.includes('restak'))
    return {
      core: `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token in the wallet.`,
      second: `Delegate or restake the receipt once if ${name} offers it, and claim rewards rather than auto-compounding blindly.`,
    };
  if (c.includes('nft') || c.includes('gaming') || c.includes('game'))
    return {
      core: `Spend $${capital} inside ${name} on ${chain} on its core item or entry, and keep the resulting asset in the wallet.`,
      second: `Return weekly for one small in-app action (a quest, a match, a listing) so activity spans several weeks.`,
    };
  return {
    core: `Deposit $${capital} of USDC into ${name} on ${chain} through its own app and keep the position open.`,
    second: `Make one further qualifying action each week (a deposit, a swap, a vote or a claim) so the wallet's activity spans the whole window.`,
  };
}

/**
 * A protocol's farm plan: seven steps derived from its own record (category, chains, TVL,
 * age, momentum), each with a cost and a time. Safety steps are part of the plan, not an
 * afterthought: one wallet, official links only, and an exit rule.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const { core, second } = playbook(p, capital, chain);
  const momentum =
    p.change_7d !== null && p.change_7d >= 20
      ? `TVL is up ${p.change_7d.toFixed(1)}% in 7 days: start this week, while the growth the model prices is still being recorded.`
      : p.change_7d !== null && p.change_7d <= -20
        ? `TVL is down ${Math.abs(p.change_7d).toFixed(1)}% in 7 days: halve the first deposit and add the rest only if TVL stabilises for two weeks.`
        : `Re-check TVL weekly: if it falls more than 25% from today, pause new deposits and keep only the existing position.`;
  return [
    {
      text: `Set up one fresh wallet for ${p.name} only, fund it on ${chain} with the farm capital plus gas, and keep the seed phrase offline. One wallet, honestly used, beats ten farmed ones.`,
      cost: 'under $3 of gas for the first transaction',
      time: '5 minutes',
    },
    { text: core, cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`, time: '15 minutes to set up' },
    { text: second, cost: 'about $2 of gas each time', time: '10 minutes a week' },
    {
      text: `Hold the position for at least ${hold} days and touch it weekly, so the activity is counted across more than one snapshot rather than in a single burst.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    { text: momentum, cost: 'nothing but attention', time: '5 minutes a week' },
    {
      text: `Check ${p.name}'s own points or rewards page weekly and claim only from links the protocol itself publishes. Never pay a fee to claim, and never sign from a DM or a reply.`,
      cost: 'no fee to check',
      time: '10 minutes',
    },
    {
      text: `Log the wallet, dates, amounts and transaction hashes, and set an exit rule now: unwind if the protocol pauses withdrawals, changes its points terms retroactively, or TVL halves.`,
      cost: 'nothing but the log',
      time: '5 minutes, then 2 minutes a week',
    },
  ];
}

/** Live-token protocols by market cap: the peer evidence, shown apart from the ranked board. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, 30)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      change_7d: p.change_7d,
      ratio: round4(p.mcap_usd! / p.tvl_usd),
    }));
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const { board, scored, table } = buildBoard(snapshot);
  const watch = new Set(snapshot.watchlist);
  const rows: RadarRow[] = scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    age_days: s.age,
    listed_at: s.p.listed_at,
    implied_value_usd: s.implied,
    implied_low_usd: s.impliedLow,
    implied_high_usd: s.impliedHigh,
    peer_multiple: s.peerMultiple,
    peer_low_multiple: s.peerLow,
    peer_high_multiple: s.peerHigh,
    peer_peers: s.peerPeers,
    peer_basis: s.peerBasis,
    growth_multiplier: round4(s.growthMult),
    maturity_multiplier: round4(s.maturityMult),
    chain_multiplier: round4(s.chainMult),
    watchlist: watch.has(s.p.slug),
    early_signal: earlySignal(s.p, s.age, snapshot.floor_usd),
    confidence: confidence(s),
    farm_steps: board[i]!.farm_steps,
  }));
  const peers = [...table.byCategory.values()].sort((a, b) => b.peers - a.peers || (a.category < b.category ? -1 : 1));
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    model: MODEL,
    scanned: snapshot.protocols.length,
    pre_token: snapshot.protocols.filter(isPreToken).length,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: rows.filter((r) => !r.watchlist).length,
    global_multiple: table.global,
    rows,
    live: liveRows(snapshot),
    peers,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board is not one the gate will take, or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0 || r.implied_value_usd > 100_000_000_000_000) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (!(r.implied_low_usd >= 1 && r.implied_low_usd <= r.implied_value_usd && r.implied_high_usd >= r.implied_value_usd)) return `${r.slug} has a broken value band ${r.implied_low_usd}..${r.implied_high_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
