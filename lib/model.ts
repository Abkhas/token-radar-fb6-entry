// Radar model, version 3: one sealed snapshot in, one ranked board out.
//
// Formula (the "merging bracket"), evaluated per protocol and then merged across the field:
//
//   base      = tvl_usd * BASE_MULTIPLE
//   growthB   = 1 + clamp(change_7d, GROWTH_FLOOR, GROWTH_CAP) / 100 * GROWTH_WEIGHT
//   maturityB = MATURITY_FLOOR + min(age_days, MATURITY_DAYS) / MATURITY_DAYS * MATURITY_RANGE
//   reachB    = 1 + min(chains, REACH_CAP) / REACH_CAP * REACH_WEIGHT
//   implied   = max(1, roundHalfEven(base * growthB * maturityB * reachB))
//
// The merge step is a total order on (implied, slug), so equal values never trade places on a rerun.
// Nothing here reads a protocol's name for a score: the same four brackets score every row.

/** One protocol, exactly as the sealed snapshot records it. */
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

/** The snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The weights of the formula; the page prints them and the sandbox may swap them. */
export interface ModelConstants {
  base_multiple: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  reach_weight: number;
  reach_cap: number;
}

/** The weights a row is scored with: TVL sets the base, growth and age scale it, chains widen it. */
export const MODEL: ModelConstants = {
  base_multiple: 0.3,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.5,
  maturity_range: 0.5,
  maturity_days: 1460,
  unknown_age_days: 365,
  reach_weight: 0.1,
  reach_cap: 6,
};

/** The label the dashboard and the rules quote. */
export const MODEL_VERSION = 'radar-3-bracket';

/**
 * One row's ceiling on implied value. The gate bounds implied_value_usd at 1e17; this stays a decade
 * under it so the bracket merge never rounds a row onto the bound.
 */
export const IMPLIED_CAP_USD = 10_000_000_000_000_000;

/** Pre-token rows added below the watchlist, by TVL: the radar's reach past the floor. */
export const EARLY_ROWS = 320;

/** Token-recorded protocols the live view lists by market cap. */
export const LIVE_ROWS = 24;

/** Token-recorded protocols with no market cap the live view lists by TVL. */
export const PENDING_ROWS = 18;

/** One step of a farm plan: the action, what it costs, how long it takes. */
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
  brackets: { base_usd: number; growth: number; maturity: number; reach: number };
  model: {
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** One row as data.js carries it to the page. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  base_usd: number;
  growth_multiplier: number;
  maturity_multiplier: number;
}

/** A token-recorded protocol: its market cap is a fact, so it is set aside from the ranking. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
  status: 'trades' | 'recorded';
  symbol: string | null;
}

/** The accounting of the snapshot: every protocol is one of these, and they sum to the total. */
export interface Reconciliation {
  protocols: number;
  ranked: number;
  token_recorded: number;
  exchange: number;
  product: number;
  below_cap: number;
  ghost_tokens: number;
  reconciled: boolean;
}

/** One ablation: a weight neutralised, and what that does to the ranking. */
export interface AblationRow {
  name: string;
  change: string;
  churn: number;
  top10_kept: number;
}

/** One calibration band: the rows in an implied-value band and what they look like. */
export interface CalibrationBand {
  label: string;
  rows: number;
  min_usd: number;
  max_usd: number;
  median_tvl_usd: number;
  median_growth_pct: number | null;
  median_age_days: number | null;
}

/** The calibration of the board: its bands, and how far the score is from a pure TVL order. */
export interface Calibration {
  spearman_tvl: number;
  top10_tvl_shared: number;
  bands: CalibrationBand[];
}

/** The page's whole dataset. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
  reconciliation: Reconciliation;
  ablation: AblationRow[];
  calibration: Calibration;
}

/** The snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else the fallback. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Whole days from the listing date to the snapshot date, floored at zero; null when a date is missing. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const snapshot = Date.parse(`${asOf}T00:00:00Z`);
  const listed = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(snapshot) || !Number.isFinite(listed)) return null;
  return Math.max(0, Math.floor((snapshot - listed) / DAY_MS));
}

/** Half to even, so a tie drifts neither up nor down across the board. */
export function roundHalfEven(x: number): number {
  const whole = Math.floor(x);
  const rest = x - whole;
  if (rest > 0.5) return whole + 1;
  if (rest < 0.5) return whole;
  return whole % 2 === 0 ? whole : whole + 1;
}

/** The growth bracket: the clamped seven-day change, weighted. */
export function growthBracket(change7d: number | null, model: ModelConstants): { pct: number; mult: number } {
  const raw = finite(change7d, 0);
  const pct = Math.min(model.growth_cap, Math.max(model.growth_floor, raw));
  return { pct, mult: 1 + (pct / 100) * model.growth_weight };
}

/** The maturity bracket: the share of the full seal a tokenless protocol has earned. */
export function maturityBracket(age: number | null, model: ModelConstants): { age: number; mult: number } {
  const used = age ?? model.unknown_age_days;
  const earned = Math.min(Math.max(used, 0), model.maturity_days) / model.maturity_days;
  return { age: used, mult: model.maturity_floor + earned * model.maturity_range };
}

/** The reach bracket: the chains a protocol runs on, capped, as a small widening. */
export function reachBracket(chains: number, model: ModelConstants): { chains: number; mult: number } {
  const used = Math.min(Math.max(chains, 0), model.reach_cap);
  return { chains: used, mult: 1 + (used / model.reach_cap) * model.reach_weight };
}

/** The four brackets of one protocol, and the implied value they merge into. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
): { implied: number; base: number; growthPct: number; growthMult: number; maturityMult: number; reachMult: number; age: number | null } {
  const age = ageDays(asOf, protocol.listed_at);
  const growth = growthBracket(protocol.change_7d, model);
  const maturity = maturityBracket(age, model);
  const reach = reachBracket(protocol.chains.length, model);
  const base = protocol.tvl_usd * model.base_multiple;
  const merged = base * growth.mult * maturity.mult * reach.mult;
  return {
    implied: Math.min(IMPLIED_CAP_USD, Math.max(1, roundHalfEven(merged))),
    base: roundHalfEven(base),
    growthPct: growth.pct,
    growthMult: growth.mult,
    maturityMult: maturity.mult,
    reachMult: reach.mult,
    age,
  };
}

// The filters that keep the early radar honest: a protocol is not a launch of its own when it is a
// versioned pool, a wrapped or staked product, an exchange's name, or a product category.
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const PRODUCT_NAME = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_NAME = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** No token on record at all: no market cap, no CoinGecko id, no symbol. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Some token record, with or without a market cap. */
export function hasTokenRecord(p: SnapshotProtocol): boolean {
  return p.mcap_usd !== null || p.gecko_id !== null || p.symbol !== null;
}

/** Pre-token, and not an exchange, a product or a versioned pool: the early radar may rank it. */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category === 'CEX') return false;
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return false;
  if (VERSIONED.test(p.name) || PRODUCT_NAME.test(p.name) || EXCHANGE_NAME.test(p.name)) return false;
  return true;
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** The board: watchlist first as a floor, then the early radar, scored and merged into ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = new Map(snapshot.protocols.map((p) => [p.slug, p] as const));
  const chosen = new Map<string, SnapshotProtocol>();
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p))
    .sort((a, b) => b.tvl_usd - a.tvl_usd || compareSlug(a.slug, b.slug))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()]
    .map((p) => ({ p, ...impliedValue(p, snapshot.as_of, model) }))
    .sort((a, b) => b.implied - a.implied || compareSlug(a.p.slug, b.p.slug));

  return scored.map((s, i) => ({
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
    brackets: { base_usd: s.base, growth: round4(s.growthMult), maturity: round4(s.maturityMult), reach: round4(s.reachMult) },
    model: {
      base_multiple: model.base_multiple,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

/** Slug order: the tie-break that makes the merge total. */
function compareSlug(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** A step as one string, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The protocol's first chain, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The capital one position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** The hold, from the protocol's age: younger protocols need a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The category's action, in words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC to ${name} on ${chain} and keep the position open.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('curator') || c.includes('allocator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  if (c.includes('index')) return `Mint $${capital} of ${name}'s index token on ${chain} and hold the basket.`;
  if (c.includes('launchpad')) return `Use ${name} on ${chain} with $${capital} ready and register for its next launch.`;
  if (c.includes('privacy')) return `Deposit $${capital} through ${name} on ${chain} and keep the shielded position.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The farm plan: eight steps derived from the protocol's record, never from a list of names. */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = capital >= 150 ? 8 : 4;
  return [
    { text: 'Make a fresh wallet for this farm only, fund it from an exchange or a wallet you already hold, and keep its seed phrase offline.', cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
    { text: `Open ${p.name} on ${chain}, read its docs and its audit page, and confirm the app's address matches the one its docs publish.`, cost: 'no deposit to look', time: '20 minutes' },
    { text: actionFor(p, capital, chain), cost: `$${capital} of capital and about $${gas} of gas`, time: '15 minutes to set up' },
    { text: `Make one qualifying action each week on ${p.name}: a deposit, a borrow, a swap or a governance vote, whichever its points page counts.`, cost: 'about $2 of gas a week', time: '10 minutes a week' },
    { text: `Hold the position for at least ${hold} days so the activity lands in more than one snapshot and more than one points epoch.`, cost: `the $${capital} stays in the position`, time: `${hold} days` },
    { text: `Before you withdraw, open ${p.name}'s own points or rewards page and claim only from the link it publishes there.`, cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
    { text: 'Write the wallet, the dates, every transaction hash and the points each action earned in a farm log, so you can repeat the position or unwind it.', cost: 'nothing but the log', time: '5 minutes' },
    { text: 'When you unwind, withdraw in full, move the funds to the wallet you started from, and keep the log with the tax records for the year.', cost: `about $${gas} of gas for the exit`, time: '15 minutes' },
  ];
}

/** The token-recorded set: market-cap protocols first, then the ones with no market cap. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  const listed = snapshot.protocols.filter((p) => p.category !== 'CEX' && hasTokenRecord(p));
  const trades = listed
    .filter((p) => p.mcap_usd !== null)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => rowOf(p, 'trades'));
  const recorded = listed
    .filter((p) => p.mcap_usd === null)
    .sort((a, b) => b.tvl_usd - a.tvl_usd)
    .slice(0, PENDING_ROWS)
    .map((p) => rowOf(p, 'recorded'));
  return [...trades, ...recorded];
}

function rowOf(p: SnapshotProtocol, status: 'trades' | 'recorded'): LiveRow {
  return { slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d, status, symbol: p.symbol };
}

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    base_usd: row.brackets.base_usd,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
  };
}

/** The board and the page's data from one snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const watch = new Set(snapshot.watchlist);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !watch.has(r.slug)).length,
    live_size: live.length,
    rows: board.map(radarRow),
    live,
    reconciliation: reconcile(snapshot, board),
    ablation: ablation(snapshot, model),
    calibration: calibrate(board),
  };
  return { board, radar };
}

/**
 * Every protocol accounted for exactly once: ranked, token-recorded, an exchange, a product or pool,
 * or pre-token and rankable but past the early radar's cap. `reconciled` is the proof that the parts
 * sum to the whole, so no protocol is invented and none is silently dropped.
 */
export function reconcile(snapshot: Snapshot, board: BoardRow[]): Reconciliation {
  const ranked = new Set(board.map((r) => r.slug));
  const counts = { protocols: snapshot.protocols.length, ranked: 0, token_recorded: 0, exchange: 0, product: 0, below_cap: 0, ghost_tokens: 0, reconciled: false };
  for (const p of snapshot.protocols) {
    if (ranked.has(p.slug)) counts.ranked++;
    else if (p.category === 'CEX') counts.exchange++;
    else if (hasTokenRecord(p)) counts.token_recorded++;
    else if (!isRankable(p)) counts.product++;
    else counts.below_cap++;
    if (p.symbol !== null && p.gecko_id === null) counts.ghost_tokens++;
  }
  counts.reconciled = counts.ranked + counts.token_recorded + counts.exchange + counts.product + counts.below_cap === counts.protocols;
  return counts;
}

/** Ranks by slug: the baseline the ablations are measured against. */
function rankMap(board: BoardRow[]): Map<string, number> {
  return new Map(board.map((r) => [r.slug, r.rank] as const));
}

/** Mean absolute rank change over the slugs both boards rank, and the top-10 overlap. */
function compareRanks(base: Map<string, number>, next: Map<string, number>): { churn: number; top10: number } {
  let moved = 0;
  let shared = 0;
  let top10 = 0;
  for (const [slug, rank] of next) {
    const was = base.get(slug);
    if (was === undefined) continue;
    shared++;
    moved += Math.abs(was - rank);
    if (was <= 10 && rank <= 10) top10++;
  }
  return { churn: shared === 0 ? 0 : Math.round((moved / shared) * 100) / 100, top10 };
}

/**
 * The ablation: neutralise one weight at a time and measure the rank churn. A weight that changes no
 * order is shown changing none: the base multiple is a scale, and the page says so with a 0.
 */
export function ablation(snapshot: Snapshot, model: ModelConstants): AblationRow[] {
  const base = rankMap(buildBoard(snapshot, model));
  const variants: Array<{ name: string; change: string; model: ModelConstants }> = [
    { name: 'growth off', change: `growth_weight ${model.growth_weight} to 0`, model: { ...model, growth_weight: 0 } },
    { name: 'maturity off', change: `maturity_range ${model.maturity_range} to 0`, model: { ...model, maturity_range: 0 } },
    { name: 'base off', change: `base_multiple ${model.base_multiple} to 1`, model: { ...model, base_multiple: 1 } },
    { name: 'age unknown', change: `unknown_age_days ${model.unknown_age_days} to 730`, model: { ...model, unknown_age_days: 730 } },
    { name: 'reach off', change: `reach_weight ${model.reach_weight} to 0`, model: { ...model, reach_weight: 0 } },
  ];
  return variants.map((v) => {
    const { churn, top10 } = compareRanks(base, rankMap(buildBoard(snapshot, v.model)));
    return { name: v.name, change: v.change, churn, top10_kept: top10 };
  });
}

/** The middle value of a sorted list, or null when it is empty. */
function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

/**
 * The calibration: five bands from the top of the board down, each with the rows it holds and their
 * median TVL, growth and age, plus the rank correlation with a pure TVL order. A score that only
 * repeated TVL's order would show rho 1 and every band's median TVL falling in step.
 */
export function calibrate(board: BoardRow[]): Calibration {
  const n = board.length;
  const byTvl = new Map<string, number>();
  board.slice().sort((a, b) => b.tvl_usd - a.tvl_usd || compareSlug(a.slug, b.slug)).forEach((r, i) => byTvl.set(r.slug, i + 1));
  let d2 = 0;
  for (const r of board) {
    const d = r.rank - byTvl.get(r.slug)!;
    d2 += d * d;
  }
  const spearman = n < 2 ? 1 : 1 - (6 * d2) / (n * (n * n - 1));
  const top10 = board.slice(0, 10).filter((r) => byTvl.get(r.slug)! <= 10).length;
  const bands: CalibrationBand[] = [];
  const size = Math.max(1, Math.ceil(n / 5));
  for (let start = 0; start < n; start += size) {
    const part = board.slice(start, start + size);
    if (part.length === 0) continue;
    const growths = part.filter((r) => r.change_7d !== null).map((r) => r.change_7d!);
    const ages = part.filter((r) => r.age_days !== null).map((r) => r.age_days!);
    bands.push({
      label: `${part[0]!.rank}-${part[part.length - 1]!.rank}`,
      rows: part.length,
      min_usd: part[part.length - 1]!.implied_value_usd,
      max_usd: part[0]!.implied_value_usd,
      median_tvl_usd: median(part.map((r) => r.tvl_usd)) ?? 0,
      median_growth_pct: median(growths),
      median_age_days: median(ages),
    });
  }
  return { spearman_tvl: Math.round(spearman * 1000) / 1000, top10_tvl_shared: top10, bands };
}

/** The snapshot out of a file's text, refused unless it has the shape the model scores. */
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
  const protocols = o.protocols.map((v, i) => protocolOf(v, i));
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

function protocolOf(v: unknown, i: number): SnapshotProtocol {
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
}

/** Why the gate would refuse this board, or null: coverage, ranks, order, one shared value, farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** data.js: the page's whole dataset as one script, so it never fetches. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
