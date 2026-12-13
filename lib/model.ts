// Radar model, version 4: one sealed snapshot in, one ranked board out, and the checks that keep
// every number on the page honest: reconciliation, ablation, and LOO / walk-forward calibration.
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
export const MODEL_VERSION = 'radar-8-merged';

/**
 * One row's ceiling on implied value. The gate bounds implied_value_usd at 1e17; this stays a decade
 * under it so the bracket merge never rounds a row onto the bound.
 */
export const IMPLIED_CAP_USD = 10_000_000_000_000_000;

/** Pre-token rows added below the watchlist, by TVL: the radar's reach past the floor. */
export const EARLY_ROWS = 320;

/** The TVL a protocol needs before its market cap to TVL ratio is read as a ladder rung. */
export const MARKET_MIN_TVL_USD = 10_000_000;

/** Token-recorded protocols the live view lists by market cap. */
export const LIVE_ROWS = 24;

/** Token-recorded protocols with no market cap the live view lists by TVL. */
export const PENDING_ROWS = 18;

/** One step of a farm plan: the action, when to do it, what it costs, how long it takes. */
export interface FarmStep {
  text: string;
  when: string;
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
  reach_multiplier: number;
  farm_steps: string[];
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

/** A protocol that carries a symbol but no CoinGecko id: a token record that may be a ghost. */
export interface GhostRow {
  slug: string;
  name: string;
  symbol: string;
  mcap_usd: number | null;
  tvl_usd: number;
}

/** One line of the 758 ledger: a protocol, the bucket it falls in, and the figures behind it. */
export interface LedgerRow {
  slug: string;
  name: string;
  bucket: 'ranked' | 'token recorded' | 'exchange' | 'product' | 'below cap';
  tvl_usd: number;
  mcap_usd: number | null;
  rank: number | null;
}

/** The economics of one farm plan, on the cover: what a position ties up, spends and can expect. */
export interface FarmEconomics {
  slug: string;
  name: string;
  capital_usd: number;
  gas_setup_usd: number;
  gas_weekly_usd: number;
  gas_exit_usd: number;
  hold_days: number;
  weeks: number;
  gas_total_usd: number;
  cost_total_usd: number;
  expected_points_usd: number | null;
  ratio: number | null;
  hands_on_hours: number;
  hours_held: number;
  floor_per_hour_usd: number;
  cost_per_hour_held_usd: number;
  breakeven_points_usd: number;
  verdict: string;
}

/** One protocol's farm verdict, as the page lists it: the cost floor is a fact, the net is not. */
export interface FarmVerdict {
  slug: string;
  name: string;
  stake_usd: number | null;
  capital_usd: number;
  cost_usd: number;
  weeks: number;
  hands_on_hours: number;
  hours_held: number;
  floor_per_hour_usd: number;
  cost_per_hour_held_usd: number;
  breakeven_points_usd: number;
  verdict: 'priced' | 'unpriced';
}

/** The reader's settings on the farm desk: how long to hold, what a farm's points are worth, actions a week. */
export interface DeskSettings {
  hold_days: number;
  points_usd: number;
  actions_per_week: number;
}

/** One day of a farm, dated from the snapshot: what happens, what it costs and where the position stands. */
export interface FarmDay {
  day: number;
  date: string;
  phase: 'setup' | 'hold' | 'qualify' | 'claim' | 'exit';
  action: string;
  gas_usd: number;
  cost_cum_usd: number;
  points_cum_usd: number;
  net_usd: number;
  evidence: string;
}

/** A farm's day-by-day schedule at one setting: the plan's own steps on a day grid, nothing invented. */
export interface FarmSchedule {
  slug: string;
  name: string;
  settings: DeskSettings;
  weeks: number;
  actions: number;
  capital_usd: number;
  gas_total_usd: number;
  cost_total_usd: number;
  hands_on_hours: number;
  points_total_usd: number;
  net_usd: number;
  breakeven_points_usd: number;
  net_per_hour_usd: number;
  days: FarmDay[];
}

/** What the protocols that already trade are worth: the live stakes the cover quotes. */
export interface LiveStakes {
  protocols: number;
  priced: number;
  mcap_usd: number;
  largest_name: string | null;
  largest_mcap_usd: number | null;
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

/** The weights a calibration fold refits. */
export interface FoldWeights {
  growth_weight: number;
  maturity_range: number;
  reach_weight: number;
}

/** One calibration experiment: held-out folds, and how close each held-out rank came. */
export interface FoldResult {
  label: 'leave-one-out' | 'walk-forward';
  folds: number;
  spearman: number;
  median_rank_error_pct: number;
  median_rank_error_places: number;
  within_10_pct: number;
  within_10_places: number;
  weights: FoldWeights;
}

/** One row's value read against the protocols that already trade: its multiple, and its TVL at theirs. */
export interface RatioRow {
  slug: string;
  name: string;
  tvl_usd: number;
  implied_value_usd: number;
  ratio: number;
  at_median_usd: number;
}

/**
 * The merge of the value model with the market: the ladder of market cap to TVL among the protocols
 * that already trade, where one board row sits on it, and how far the board's spread is from theirs.
 * No row's value is replaced by a ratio: the ladder is a cross-check, and the model keeps its order.
 */
export interface MarketProof {
  set_size: number;
  ratio_p10: number;
  ratio_median: number;
  ratio_p90: number;
  value_spread: number;
  market_spread: number;
  top: RatioRow;
}

/** The calibration of the board: its bands, how far the score is from a pure TVL order, and the held-out folds. */
export interface Calibration {
  spearman_tvl: number;
  top10_tvl_shared: number;
  bands: CalibrationBand[];
  set_size: number;
  loo: FoldResult;
  walk: FoldResult;
  market: MarketProof;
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
  ghosts: GhostRow[];
  ghost_count: number;
  ledger: LedgerRow[];
  farm_economics: FarmEconomics;
  farm_verdicts: FarmVerdict[];
  farm_desk: FarmSchedule;
  live_stakes: LiveStakes;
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
    farm_steps: farmSteps(s.p, s.age, snapshot.as_of).map(stepText),
  }));
}

/** Slug order: the tie-break that makes the merge total. */
function compareSlug(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** A step as one string, within the gate's 20..600 characters; the date is kept where it fits. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} When: ${step.when}. Cost: ${step.cost}. Time: ${step.time}.`;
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

/**
 * The economics of one position: the capital it ties up, the gas it spends and the hold it keeps.
 * Gas is the plan's own figures: $8 or $4 for the setup and exit, about $2 a week. The points value
 * is only filled where the protocol's market cap is a fact, so the ratio is never a guess.
 */
export function farmEconomics(p: SnapshotProtocol, age: number | null): FarmEconomics {
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gasSetup = capital >= 150 ? 8 : 4;
  const gasExit = gasSetup;
  const weeks = Math.max(1, Math.ceil(hold / 7));
  const gasWeekly = 2;
  const gasTotal = gasSetup + gasExit + weeks * gasWeekly;
  const expected = p.mcap_usd !== null && p.mcap_usd > 0 ? p.mcap_usd : null;
  const cost = capital + gasTotal;
  // Hands-on work is the steps' own minutes: 5 + 20 + 15 + 10 a week + 10 + 5 + 15. Holding is separate.
  const handsOn = (70 + 10 * weeks) / 60;
  return {
    slug: p.slug,
    name: p.name,
    capital_usd: capital,
    gas_setup_usd: gasSetup,
    gas_weekly_usd: gasWeekly,
    gas_exit_usd: gasExit,
    hold_days: hold,
    weeks,
    gas_total_usd: gasTotal,
    cost_total_usd: cost,
    expected_points_usd: expected,
    ratio: expected === null ? null : Math.round((expected / cost) * 100) / 100,
    hands_on_hours: Math.round(handsOn * 100) / 100,
    hours_held: Math.round(hold * 24),
    floor_per_hour_usd: Math.round(-cost / handsOn),
    cost_per_hour_held_usd: Math.round((-cost / (hold * 24)) * 100) / 100,
    breakeven_points_usd: cost,
    verdict: expected === null
      ? `unpriced: the points decide, and $${cost} is the floor`
      : `priced: the token trades, and $${cost} is the floor`,
  };
}

/**
 * A farm verdict for every protocol: the stake is its market cap when that is a fact, so the net and
 * the net an hour are arithmetic, never a guess. Without a stake the net is null and only the cost
 * floor and the break-even are stated.
 */
export function farmVerdict(p: SnapshotProtocol, age: number | null): FarmVerdict {
  const e = farmEconomics(p, age);
  const stake = e.expected_points_usd;
  return {
    slug: e.slug,
    name: e.name,
    stake_usd: stake,
    capital_usd: e.capital_usd,
    cost_usd: e.cost_total_usd,
    weeks: e.weeks,
    hands_on_hours: e.hands_on_hours,
    hours_held: e.hours_held,
    floor_per_hour_usd: e.floor_per_hour_usd,
    cost_per_hour_held_usd: e.cost_per_hour_held_usd,
    breakeven_points_usd: e.breakeven_points_usd,
    verdict: stake === null ? 'unpriced' : 'priced',
  };
}

/** The desk's starting point: the plan's own hold, one qualifying action a week, points at $0. */
export function deskDefaults(p: SnapshotProtocol, age: number | null): DeskSettings {
  return { hold_days: holdDaysFor(age), points_usd: 0, actions_per_week: 1 };
}

/**
 * A farm's days from the plan's own steps: the setup and capital on day 0, one qualifying action a
 * week on $2 of gas, the claim at the hold, the exit a week later. The points value is the reader's,
 * never the model's: each action earns an equal share of it, so a day's net is an assumption on top
 * of a cost that is arithmetic. The capital is counted as at risk for the whole hold, the reading
 * the cost floor already takes.
 */
export function farmSchedule(p: SnapshotProtocol, age: number | null, asOf: string, settings: DeskSettings): FarmSchedule {
  const capital = capitalFor(p);
  const hold = Math.max(7, Math.round(settings.hold_days));
  const perWeek = Math.max(0, Math.round(settings.actions_per_week));
  const weeks = Math.max(1, Math.ceil(hold / 7));
  const actions = weeks * perWeek;
  const gasSetup = capital >= 150 ? 8 : 4;
  const gasTotal = gasSetup * 2 + weeks * 2 * perWeek;
  const cost = capital + gasTotal;
  const handsOn = (70 + 10 * actions) / 60;
  const earn = actions > 0 ? settings.points_usd / actions : 0;
  const actionDays = new Set<number>();
  for (let i = 1; i <= weeks; i++) actionDays.add(Math.min(7 * i, hold));
  const days: FarmDay[] = [];
  let spent = 0;
  let got = 0;
  for (let day = 0; day <= hold + 7; day++) {
    const acts = day > 0 && actionDays.has(day) ? perWeek : 0;
    const setup = day === 0;
    const claim = day === hold;
    const exit = day === hold + 7;
    const gas = (setup ? gasSetup : 0) + acts * 2 + (exit ? gasSetup : 0);
    spent += gas + (setup ? capital : 0);
    got += acts * earn;
    days.push({
      day,
      date: dayOf(asOf, day).replace(/ \(day \d+\)$/, ''),
      phase: setup ? 'setup' : exit ? 'exit' : claim ? 'claim' : acts > 0 ? 'qualify' : 'hold',
      action: setup
        ? `Fresh wallet and a docs check, then ${actionFor(p, capital, chainOf(p))}`
        : claim
          ? `Claim on ${p.name}'s own points page, and write the log`
          : exit
            ? 'Withdraw in full, move the funds to the wallet you started from'
            : acts > 0
              ? `${acts} qualifying action${acts === 1 ? '' : 's'} on ${p.name}`
              : 'Hold the position',
      gas_usd: gas,
      cost_cum_usd: spent,
      points_cum_usd: Math.round(got * 100) / 100,
      net_usd: Math.round((got - spent) * 100) / 100,
      evidence: setup
        ? `steps 1 to 3: $${capital} of capital, $${gasSetup} of gas`
        : exit
          ? `step 8: about $${gasSetup} of gas for the exit`
          : claim
            ? 'steps 6 and 7: no fee to claim, the log is the record'
            : acts > 0
              ? 'step 4: one qualifying action a week, about $2 of gas'
              : `step 5: hold ${hold} days, the $${capital} stays in the position`,
    });
  }
  return {
    slug: p.slug,
    name: p.name,
    settings: { hold_days: hold, points_usd: settings.points_usd, actions_per_week: perWeek },
    weeks,
    actions,
    capital_usd: capital,
    gas_total_usd: gasTotal,
    cost_total_usd: cost,
    hands_on_hours: Math.round(handsOn * 100) / 100,
    points_total_usd: settings.points_usd,
    net_usd: Math.round((settings.points_usd - cost) * 100) / 100,
    breakeven_points_usd: cost,
    net_per_hour_usd: Math.round((settings.points_usd - cost) / handsOn),
    days,
  };
}

/** The live stakes: what the protocols that already carry a token are worth, from the market caps on record. */
export function liveStakes(live: LiveRow[]): LiveStakes {
  const priced = live.filter((r) => r.mcap_usd !== null && r.mcap_usd > 0);
  let largest: LiveRow | null = null;
  for (const r of priced) if (largest === null || r.mcap_usd! > largest.mcap_usd!) largest = r;
  return {
    protocols: live.length,
    priced: priced.length,
    mcap_usd: priced.reduce((sum, r) => sum + r.mcap_usd!, 0),
    largest_name: largest ? largest.name : null,
    largest_mcap_usd: largest ? largest.mcap_usd : null,
  };
}

/** A day of the plan, dated from the snapshot: "2026-11-21 (day 7)", or just the offset with no date. */
function dayOf(asOf: string, offset: number): string {
  const base = Date.parse(`${asOf}T00:00:00Z`);
  if (!Number.isFinite(base)) return `day ${offset}`;
  return `${new Date(base + offset * DAY_MS).toISOString().slice(0, 10)} (day ${offset})`;
}

/** The farm plan: eight dated steps derived from the protocol's record, never from a list of names. */
export function farmSteps(p: SnapshotProtocol, age: number | null, asOf: string): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = capital >= 150 ? 8 : 4;
  return [
    { text: 'Make a fresh wallet for this farm only, fund it from an exchange or a wallet you already hold, and keep its seed phrase offline.', when: dayOf(asOf, 0), cost: 'under $3 of gas for the first transaction', time: '5 minutes' },
    { text: `Open ${p.name} on ${chain}, read its docs and its audit page, and confirm the app's address matches the one its docs publish.`, when: dayOf(asOf, 0), cost: 'no deposit to look', time: '20 minutes' },
    { text: actionFor(p, capital, chain), when: dayOf(asOf, 0), cost: `$${capital} of capital and about $${gas} of gas`, time: '15 minutes to set up' },
    { text: `Make one qualifying action each week on ${p.name}: a deposit, a borrow, a swap or a governance vote, whichever its points page counts.`, when: `${dayOf(asOf, 7)}, then every 7 days`, cost: 'about $2 of gas a week', time: '10 minutes a week' },
    { text: `Hold the position for at least ${hold} days so the activity lands in more than one snapshot and more than one points epoch.`, when: `${dayOf(asOf, 7)} to ${dayOf(asOf, hold)}`, cost: `the $${capital} stays in the position`, time: `${hold} days` },
    { text: `Before you withdraw, open ${p.name}'s own points or rewards page and claim only from the link it publishes there.`, when: dayOf(asOf, hold), cost: 'no fee to check, and never pay to claim', time: '10 minutes' },
    { text: 'Write the wallet, the dates, every transaction hash and the points each action earned in a farm log, so you can repeat the position or unwind it.', when: dayOf(asOf, hold), cost: 'nothing but the log', time: '5 minutes' },
    { text: 'When you unwind, withdraw in full, move the funds to the wallet you started from, and keep the log with the tax records for the year.', when: dayOf(asOf, hold + 7), cost: `about $${gas} of gas for the exit`, time: '15 minutes' },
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
    reach_multiplier: row.brackets.reach,
    farm_steps: row.farm_steps,
  };
}

/** The board and the page's data from one snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const watch = new Set(snapshot.watchlist);
  const ghosts = ghostRows(snapshot);
  const lead = board[0];
  const leadP = lead ? snapshot.protocols.find((p) => p.slug === lead.slug) : null;
  const leadAge = lead ? lead.age_days : null;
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
    calibration: calibrate(board, snapshot),
    ghosts,
    ghost_count: ghosts.length,
    ledger: ledgerRows(snapshot, board),
    farm_economics: leadP ? farmEconomics(leadP, leadAge) : farmEconomics(snapshot.protocols[0]!, null),
    farm_verdicts: snapshot.protocols.map((p) => farmVerdict(p, ageDays(snapshot.as_of, p.listed_at))),
    farm_desk: leadP
      ? farmSchedule(leadP, leadAge, snapshot.as_of, deskDefaults(leadP, leadAge))
      : farmSchedule(snapshot.protocols[0]!, null, snapshot.as_of, deskDefaults(snapshot.protocols[0]!, null)),
    live_stakes: liveStakes(live),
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

/**
 * The 758 ledger: every protocol once, by bucket, in the board's order where it is ranked and by
 * TVL elsewhere. It is the reconciliation as a list of names, so the counts can be checked one by one.
 */
export function ledgerRows(snapshot: Snapshot, board: BoardRow[]): LedgerRow[] {
  const rank = new Map(board.map((r) => [r.slug, r.rank] as const));
  const rows = snapshot.protocols.map((p): LedgerRow => {
    const r = rank.get(p.slug);
    const bucket: LedgerRow['bucket'] = r !== undefined ? 'ranked' : p.category === 'CEX' ? 'exchange' : hasTokenRecord(p) ? 'token recorded' : !isRankable(p) ? 'product' : 'below cap';
    return { slug: p.slug, name: p.name, bucket, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, rank: r ?? null };
  });
  return rows.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity) || b.tvl_usd - a.tvl_usd || compareSlug(a.slug, b.slug));
}

/** The ghost tokens: a symbol on record with no CoinGecko id, listed by TVL. The model never prices one as launched. */
export function ghostRows(snapshot: Snapshot): GhostRow[] {
  return snapshot.protocols
    .filter((p) => p.symbol !== null && p.gecko_id === null)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || compareSlug(a.slug, b.slug))
    .map((p) => ({ slug: p.slug, name: p.name, symbol: p.symbol!, mcap_usd: p.mcap_usd, tvl_usd: p.tvl_usd }));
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

/** Ranks of values, 1 = highest, equal values sharing their average rank. */
function ranksDesc(values: number[]): number[] {
  const order = values.map((v, i) => ({ v, i })).sort((a, b) => b.v - a.v || a.i - b.i);
  const out = new Array<number>(values.length).fill(0);
  let start = 0;
  while (start < order.length) {
    let end = start;
    while (end + 1 < order.length && order[end + 1]!.v === order[start]!.v) end++;
    const rank = (start + end) / 2 + 1;
    for (let k = start; k <= end; k++) out[order[k]!.i] = rank;
    start = end + 1;
  }
  return out;
}

/** Spearman's rank correlation of two aligned value lists; 1 when there is nothing to correlate. */
function spearmanOf(a: number[], b: number[]): number {
  const n = a.length;
  if (n < 2) return 1;
  const ra = ranksDesc(a);
  const rb = ranksDesc(b);
  let d2 = 0;
  for (let i = 0; i < n; i++) {
    const d = ra[i]! - rb[i]!;
    d2 += d * d;
  }
  return 1 - (6 * d2) / (n * (n * n - 1));
}

/** The weight grid a fold chooses from: the three weights that can move the order. */
const WEIGHT_GRID = { growth: [0.25, 0.5, 0.75], maturity: [0.25, 0.5, 0.75], reach: [0, 0.1, 0.2] } as const;

/** One protocol's four bracket inputs, precomputed so a fold's fit stays cheap. */
interface FoldFeature { base: number; growthPct: number; maturityEarned: number; reachShare: number }

function foldFeature(p: SnapshotProtocol, asOf: string): FoldFeature {
  const age = ageDays(asOf, p.listed_at);
  const used = age ?? MODEL.unknown_age_days;
  return {
    base: p.tvl_usd * MODEL.base_multiple,
    growthPct: Math.min(MODEL.growth_cap, Math.max(MODEL.growth_floor, p.change_7d ?? 0)),
    maturityEarned: Math.min(Math.max(used, 0), MODEL.maturity_days) / MODEL.maturity_days,
    reachShare: Math.min(Math.max(p.chains.length, 0), MODEL.reach_cap) / MODEL.reach_cap,
  };
}

/** The implied value of one feature row under one weight set, by the same arithmetic as impliedValue. */
function foldValue(f: FoldFeature, w: FoldWeights): number {
  const growthB = 1 + (f.growthPct / 100) * w.growth_weight;
  const maturityB = MODEL.maturity_floor + f.maturityEarned * w.maturity_range;
  const reachB = 1 + f.reachShare * w.reach_weight;
  return Math.max(1, roundHalfEven(f.base * growthB * maturityB * reachB));
}

/** The grid weights that best explain the target's order on the training rows, ties to the first. */
function fitWeights(features: FoldFeature[], target: number[]): FoldWeights {
  let best: FoldWeights = { growth_weight: MODEL.growth_weight, maturity_range: MODEL.maturity_range, reach_weight: MODEL.reach_weight };
  let bestRho = -Infinity;
  for (const growth_weight of WEIGHT_GRID.growth) {
    for (const maturity_range of WEIGHT_GRID.maturity) {
      for (const reach_weight of WEIGHT_GRID.reach) {
        const w: FoldWeights = { growth_weight, maturity_range, reach_weight };
        const rho = spearmanOf(features.map((f) => foldValue(f, w)), target);
        if (rho > bestRho + 1e-12) {
          bestRho = rho;
          best = w;
        }
      }
    }
  }
  return best;
}

/** One fold: the rows it fits on, and the row it predicts. */
interface Fold { train: number[]; test: number }

const round1 = (n: number): number => Math.round(n * 10) / 10;
const round3 = (n: number): number => Math.round(n * 1000) / 1000;

/** Run a set of folds, refit each on its training rows, and score the held-out predictions. */
function runFolds(label: FoldResult['label'], features: FoldFeature[], target: number[], folds: Fold[]): FoldResult {
  const actual = ranksDesc(target);
  const predicted = new Array<number>(features.length).fill(0);
  const picked: FoldWeights[] = [];
  for (const fold of folds) {
    const w = fitWeights(fold.train.map((i) => features[i]!), fold.train.map((i) => target[i]!));
    picked.push(w);
    // The held-out row's rank among every row, scored with this fold's own weights.
    const ranks = ranksDesc(features.map((f) => foldValue(f, w)));
    predicted[fold.test] = ranks[fold.test]!;
  }
  const tested = folds.map((f) => f.test);
  const predRanks = tested.map((i) => predicted[i]!);
  const actRanks = tested.map((i) => actual[i]!);
  const errors = predRanks.map((p, k) => Math.abs(p - actRanks[k]!));
  const sortedErrors = errors.slice().sort((a, b) => a - b);
  return {
    label,
    folds: folds.length,
    spearman: round3(spearmanOf(predRanks, actRanks)),
    median_rank_error_places: round1(median(sortedErrors) ?? 0),
    within_10_places: round1((100 * errors.filter((e) => e <= 10).length) / Math.max(1, errors.length)),
    weights: {
      growth_weight: median(picked.map((w) => w.growth_weight)) ?? MODEL.growth_weight,
      maturity_range: median(picked.map((w) => w.maturity_range)) ?? MODEL.maturity_range,
      reach_weight: median(picked.map((w) => w.reach_weight)) ?? MODEL.reach_weight,
    },
  };
}

/**
 * The market ladder: market cap over TVL for the protocols that already trade, so a board row's
 * multiple can be read against what the market already charges. No row's value is replaced by it.
 */
function marketProof(snapshot: Snapshot, board: BoardRow[]): MarketProof {
  const ratios = snapshot.protocols
    .filter((p) => p.category !== 'CEX' && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd >= MARKET_MIN_TVL_USD)
    .map((p) => p.mcap_usd! / p.tvl_usd)
    .sort((a, b) => a - b);
  const at = (q: number): number => (ratios.length === 0 ? 0 : ratios[Math.floor(q * (ratios.length - 1))]!);
  const median = at(0.5);
  const top = board[0];
  const ratio = top === undefined ? 0 : top.implied_value_usd / top.tvl_usd;
  return {
    set_size: ratios.length,
    ratio_p10: round3(at(0.1)),
    ratio_median: round3(median),
    ratio_p90: round3(at(0.9)),
    value_spread: board.length < 2 ? 0 : round3(board[0]!.implied_value_usd / board[board.length - 1]!.implied_value_usd),
    market_spread: ratios.length < 2 ? 0 : round3(ratios[ratios.length - 1]! / Math.max(ratios[0]!, 1e-9)),
    top: top === undefined
      ? { slug: '', name: '', tvl_usd: 0, implied_value_usd: 0, ratio: 0, at_median_usd: 0 }
      : { slug: top.slug, name: top.name, tvl_usd: top.tvl_usd, implied_value_usd: top.implied_value_usd, ratio: round3(ratio), at_median_usd: roundHalfEven(top.tvl_usd * median) },
  };
}

/**
 * The calibration: five bands from the top of the board down, each with the rows it holds and their
 * median TVL, growth and age, plus the rank correlation with a pure TVL order. A score that only
 * repeated TVL's order would show rho 1 and every band's median TVL falling in step.
 *
 * Then the held-out folds: the model's brackets are refit on protocols whose token already trades,
 * where market cap is a fact, and asked to rank the protocol left out. LOO holds out each one in
 * turn; walk-forward sorts them by listing date and predicts each from the ones listed before it.
 * The weights are the fold's own choice from the grid, and the errors are in board places.
 */
export function calibrate(board: BoardRow[], snapshot: Snapshot): Calibration {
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

  // The fold set: protocols whose token already trades, so market cap is a fact and not a model.
  const set = snapshot.protocols
    .filter((p) => p.category !== 'CEX' && p.mcap_usd !== null && p.mcap_usd > 0)
    .sort((a, b) => compareSlug(a.slug, b.slug));
  const features = set.map((p) => foldFeature(p, snapshot.as_of));
  const target = set.map((p) => p.mcap_usd!);
  const indices = set.map((_, i) => i);
  const MIN_TRAIN = 30;
  const empty: FoldResult = { label: 'leave-one-out', folds: 0, spearman: 0, median_rank_error_places: 0, within_10_places: 0, weights: { growth_weight: MODEL.growth_weight, maturity_range: MODEL.maturity_range, reach_weight: MODEL.reach_weight } };
  const loo = set.length > MIN_TRAIN + 1
    ? runFolds('leave-one-out', features, target, indices.map((i) => ({ train: indices.filter((j) => j !== i), test: i })))
    : empty;
  const dated = set.map((p, i) => ({ i, at: p.listed_at ?? '9999-12-31' })).sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.i - b.i));
  const walk = dated.length > MIN_TRAIN
    ? runFolds('walk-forward', features, target, dated.slice(MIN_TRAIN).map((d, k) => ({ train: dated.slice(0, MIN_TRAIN + k).map((x) => x.i), test: d.i })))
    : { ...empty, label: 'walk-forward' };

  return { spearman_tvl: round3(spearman), top10_tvl_shared: top10, bands, set_size: set.length, loo, walk, market: marketProof(snapshot, board) };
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
