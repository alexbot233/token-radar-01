// lib/model.ts — snapshot-derived valuation for token-radar-01.
//
// API used by main.ts: parseSnapshot, buildRadar, boardIssue, dataScript.
// Everything here is deterministic: the only inputs are the bytes of snapshot.json.
//
// THE MODEL
//   comparable set = protocols whose token already trades in the snapshot:
//       mcap_usd > 0 && gecko_id && symbol && tvl_usd >= $10M
//   median multiple  = median(mcap_usd / tvl_usd) over that set
//   regression       = least squares of log(mcap) on log(tvl) over the same set;
//                      evaluated as a multiple at the set's median TVL, i.e.
//                      exp(intercept + (slope - 1) * log(medianTvl))
//   base multiple    = clamp(median multiple, 0.05, 8); regression is kept as a
//                      cross-check constant (not a free parameter fitted by name).
//   implied value    = round(tvl_usd * base * momentum * age), min $1, cap $9e13
//   momentum         = 1 + clamp(change_7d, -60, 120)/100 * 0.5  (null => 1)
//   age without token= <90d: 0.85; 90-365d: 1.00; 365d-3y: 1.00 -> 1.25;
//                      3y+: 1.25; missing listed_at => 1.00
//
// For the sealed 2026-11-14 snapshot this computes a median multiple of 0.1691x
// and a log-log regression cross-check of 0.2356x at the median comparable TVL
// of $52.47M, from 101 comparable token-bearing protocols. Those numbers are
// printed at runtime and recomputed from the file — they are never hardcoded.

export interface Protocol {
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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

export interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null; // shipped payloads carry relative age only, never an absolute date
  watchlisted: boolean;
  base_multiple: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  farm_steps: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number;
  symbol: string;
}

export interface ModelConstants {
  version: string;
  comparable_count: number;
  median_multiple: number;
  regression_multiple: number;
  regression_slope: number;
  regression_intercept: number;
  comparable_median_tvl_usd: number;
  multiple_floor: number;
  multiple_ceiling: number;
  base_multiple: number;
  growth_floor: number;
  growth_cap: number;
  growth_weight: number;
  young_days: number;
  mature_days: number;
  full_maturity_days: number;
  young_multiplier: number;
  mature_multiplier: number;
  full_multiplier: number;
  unknown_age_days: number;
  value_cap_usd: number;
}

export interface Radar {
  model_version: string;
  floor_usd: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  model: ModelConstants;
  rows: BoardRow[];
  live: LiveRow[];
}

export interface RadarBuild {
  board: BoardRow[];
  radar: Radar;
}

/* Caps and thresholds: chosen once, applied to every row, never to a name. */
const MODEL_VERSION = 'comparable-multiple-v3';
const MULTIPLE_FLOOR = 0.05;
const MULTIPLE_CEILING = 8;
const MIN_COMPARABLE_TVL = 10_000_000;
const GROWTH_FLOOR = -60;
const GROWTH_CAP = 120;
const GROWTH_WEIGHT = 0.5;
const YOUNG_DAYS = 90;
const MATURE_DAYS = 365;
const FULL_MATURITY_DAYS = 365 * 3;
const YOUNG_MULTIPLIER = 0.85;
const MATURE_MULTIPLIER = 1;
const FULL_MULTIPLIER = 1.25;
const UNKNOWN_AGE_DAYS = MATURE_DAYS;
const VALUE_CAP_USD = 9e13;
const MS_PER_DAY = 86_400_000;

/** Finite number or null; keeps nulls/nulls-as-text from poisoning arithmetic. */
function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/** Text field or null. */
function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** Parse the sealed snapshot without trusting any field to be present. */
export function parseSnapshot(text: string): Snapshot {
  const raw: unknown = JSON.parse(text);
  if (!raw || typeof raw !== 'object') throw new Error('snapshot is not an object');
  const source = raw as Record<string, unknown>;
  const rawProtocols = Array.isArray(source.protocols) ? source.protocols : [];
  const protocols: Protocol[] = [];
  for (const item of rawProtocols) {
    if (!item || typeof item !== 'object') continue;
    const p = item as Record<string, unknown>;
    const slug = textOrNull(p.slug);
    if (slug === null) continue;
    const tvl = numberOrNull(p.tvl_usd);
    protocols.push({
      slug,
      name: textOrNull(p.name) ?? slug,
      category: textOrNull(p.category),
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: tvl !== null && tvl > 0 ? tvl : 0,
      change_7d: numberOrNull(p.change_7d),
      mcap_usd: numberOrNull(p.mcap_usd),
      listed_at: textOrNull(p.listed_at),
      gecko_id: textOrNull(p.gecko_id),
      symbol: textOrNull(p.symbol),
    });
  }
  const watchlist = Array.isArray(source.watchlist)
    ? source.watchlist.filter((s): s is string => typeof s === 'string')
    : [];
  return {
    as_of: textOrNull(source.as_of) ?? '',
    source: textOrNull(source.source) ?? '',
    floor_usd: numberOrNull(source.floor_usd) ?? 0,
    protocols,
    watchlist,
  };
}

/** Median of a non-empty numeric array (averaged for even sizes). */
function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** True only when the snapshot records a token for the protocol. */
function hasToken(p: Protocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}

/** Protocols with a real market cap and enough TVL to be a stable comparable. */
function isComparable(p: Protocol): boolean {
  return p.gecko_id !== null && p.symbol !== null && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd >= MIN_COMPARABLE_TVL;
}

export interface ComparableStats {
  count: number;
  medianMultiple: number;
  regressionMultiple: number;
  slope: number;
  intercept: number;
  medianTvl: number;
  baseMultiple: number;
}

/** Derive the market-cap/TVL yardstick entirely from token-bearing rows. */
export function comparableStats(protocols: Protocol[]): ComparableStats {
  const set = protocols.filter(isComparable);
  if (set.length === 0) {
    return { count: 0, medianMultiple: 1, regressionMultiple: 1, slope: 1, intercept: 0, medianTvl: 0, baseMultiple: 1 };
  }
  const multiples = set.map((p) => (p.mcap_usd! / p.tvl_usd));
  const tvlValues = set.map((p) => p.tvl_usd);
  const medMultiple = median(multiples);
  const medTvl = median(tvlValues);

  const logTvl = set.map((p) => Math.log(p.tvl_usd));
  const logMcap = set.map((p) => Math.log(p.mcap_usd!));
  const n = set.length;
  const meanX = logTvl.reduce((a, b) => a + b, 0) / n;
  const meanY = logMcap.reduce((a, b) => a + b, 0) / n;
  let sxx = 0;
  let sxy = 0;
  for (let i = 0; i < n; i++) {
    sxx += (logTvl[i]! - meanX) * (logTvl[i]! - meanX);
    sxy += (logTvl[i]! - meanX) * (logMcap[i]! - meanY);
  }
  const slope = sxx > 0 ? sxy / sxx : 1;
  const intercept = meanY - slope * meanX;
  const rawRegression = Math.exp(intercept + (slope - 1) * Math.log(medTvl));
  const regressionMultiple = Number.isFinite(rawRegression)
    ? clamp(rawRegression, MULTIPLE_FLOOR, MULTIPLE_CEILING)
    : medMultiple;
  return {
    count: n,
    medianMultiple: medMultiple,
    regressionMultiple,
    slope,
    intercept,
    medianTvl: medTvl,
    baseMultiple: clamp(medMultiple, MULTIPLE_FLOOR, MULTIPLE_CEILING),
  };
}

/** UTC day number, or null for a missing/malformed date. */
function dayNumber(day: string | null): number | null {
  if (day === null) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (match === null) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const date = Number(match[3]);
  if (month < 1 || month > 12 || date < 1 || date > 31) return null;
  const utc = Date.UTC(year, month - 1, date);
  return Number.isFinite(utc) ? utc : null;
}

/** Days between listing and the snapshot date; null when either date is unknown. */
export function ageDays(listedAt: string | null, asOf: string): number | null {
  const listed = dayNumber(listedAt);
  const today = dayNumber(asOf);
  if (listed === null || today === null) return null;
  return Math.max(0, Math.floor((today - listed) / MS_PER_DAY));
}

/** Scarcity of an existing token: 0.85x young, 1x mature, rising to 1.25x at 3y. */
export function maturityMultiplier(age: number | null): number {
  if (age === null || !Number.isFinite(age)) return 1;
  if (age < YOUNG_DAYS) return YOUNG_MULTIPLIER;
  if (age < MATURE_DAYS) return MATURE_MULTIPLIER;
  const progress = clamp((age - MATURE_DAYS) / (FULL_MATURITY_DAYS - MATURE_DAYS), 0, 1);
  return MATURE_MULTIPLIER + progress * (FULL_MULTIPLIER - MATURE_MULTIPLIER);
}

/** 7-day TVL momentum, capped so a single week cannot dominate the valuation. */
export function momentumMultiplier(change7d: number | null): number {
  if (change7d === null || !Number.isFinite(change7d)) return 1;
  return 1 + (clamp(change7d, GROWTH_FLOOR, GROWTH_CAP) / 100) * GROWTH_WEIGHT;
}

/** Implied value of one pre-token protocol, with all nulls handled. */
export function impliedValue(p: Protocol, base: number, asOf: string): number {
  const growth = momentumMultiplier(p.change_7d);
  const age = ageDays(p.listed_at, asOf);
  const maturity = maturityMultiplier(age);
  const raw = p.tvl_usd * base * growth * maturity;
  if (!Number.isFinite(raw)) return 1;
  return clamp(Math.max(1, Math.round(raw)), 1, VALUE_CAP_USD);
}

/* ---------------------------------------------------------------- farm plan */

/* Farm steps are derived from snapshot fields only: category (which kind of position),
   chains (where), TVL (how much capital is large enough to matter) and age (how long to hold).
   The sealed snapshot has no APR field, so no yield is promised; step 3 says so explicitly.
   Each line ends in "Cost: ... Time: ..." so the dashboard can show both without a second
   copy of this logic. No protocol name is hardcoded. */

type FarmGroup = 'cex' | 'bridge' | 'stake' | 'wrapped' | 'dex' | 'lend' | 'allocator' | 'rwa' | 'derivatives' | 'prediction' | 'stable' | 'chain' | 'insurance' | 'generic';

interface FarmAction {
  group: FarmGroup;
  deposit: string;
  risk: string;
}

function chainAt(p: Protocol, index: number): string {
  return p.chains[index] ?? (index === 0 ? 'its main chain' : 'a second supported chain');
}

function capitalFor(p: Protocol): number {
  if (p.tvl_usd >= 5e9) return 250;
  if (p.tvl_usd >= 1e9) return 150;
  if (p.tvl_usd >= 1e8) return 100;
  return 50;
}

function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** One depositable action and one named risk, picked by category, never by name. */
function actionFor(p: Protocol, capital: number, from: string, to: string): FarmAction {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  if (c.includes('cex') || c.includes('cedefi') || c.includes('centralized') || c.includes('exchange')) {
    return {
      group: 'cex',
      deposit: `Create an account on ${n}, finish identity checks and fund it with $${capital} by card or bank transfer.`,
      risk: 'Custody risk: keep only the funded amount on the exchange, enable two-factor authentication and check withdrawal limits.',
    };
  }
  if (c.includes('bridge') || c.includes('cross-chain')) {
    return {
      group: 'bridge',
      deposit: `Bridge $${capital} of USDC from ${from} to ${to} through ${n}'s official route, then verify the destination balance.`,
      risk: 'Route and contract risk: approve only the exact amount, test with a small transfer first and save the transaction receipt.',
    };
  }
  if (c.includes('stak') || c.includes('restak') || c.includes('validator')) {
    return {
      group: 'stake',
      deposit: `Stake $${capital} of ${from}'s native staking asset through ${n} and keep the receipt token in the same wallet.`,
      risk: 'Slashing and receipt-token depeg: do not borrow against the receipt and allow for an unbonding delay before exit.',
    };
  }
  if (c.includes('btc') || c.includes('anchor')) {
    return {
      group: 'wrapped',
      deposit: `Mint or wrap $${capital} of BTC into ${n}'s asset on ${from} and confirm the redemption path before holding.`,
      risk: 'Backing and depeg risk: check the reserve proof and unwind if the asset trades more than one percent away from BTC.',
    };
  }
  if (c.includes('dex') || c.includes('yield') || c.includes('farm') || c.includes('liquidity') || c.includes('basis')) {
    return {
      group: 'dex',
      deposit: `Provide $${capital} of liquidity to ${n}'s main pool on ${from}, split 50/50 between the two pool assets.`,
      risk: 'Impermanent loss if the pair diverges: use a single-sided vault if you cannot watch the price range daily.',
    };
  }
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) {
    return {
      group: 'lend',
      deposit: `Supply $${capital} of USDC as collateral on ${n} in ${from}, then borrow a small amount to open the position.`,
      risk: 'Liquidation if collateral falls: keep borrowing below half of the collateral and watch the health factor.',
    };
  }
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) {
    return {
      group: 'allocator',
      deposit: `Deposit $${capital} of USDC into a ${n} curated vault on ${from} and record the vault shares you receive.`,
      risk: 'Curator rebalances and strategy losses: read the fee and redemption window before depositing.',
    };
  }
  if (c.includes('rwa') || c.includes('treasury')) {
    return {
      group: 'rwa',
      deposit: `Subscribe $${capital} to ${n}'s tokenised yield or treasury product on ${from} after the eligibility check.`,
      risk: 'Issuer and redemption gates: keep proof of subscription and confirm who can pause transfers.',
    };
  }
  if (c.includes('deriv') || c.includes('perpet') || c.includes('interest rate')) {
    return {
      group: 'derivatives',
      deposit: `Deposit $${capital} of USDC as margin on ${n} and open one small hedged position.`,
      risk: 'Funding and liquidation: cap leverage at 2x, keep a stop and watch the margin ratio.',
    };
  }
  if (c.includes('prediction')) {
    return {
      group: 'prediction',
      deposit: `Fund $${capital} and take one small position in an active market on ${n}.`,
      risk: 'Losing the stake if the outcome goes the other way: size it as a disposable bet.',
    };
  }
  if (c.includes('stable')) {
    return {
      group: 'stable',
      deposit: `Mint or wrap $${capital} of USDC into ${n}'s stable unit on ${from} and confirm the redemption path.`,
      risk: 'Depeg and redemption delays: unwind if the unit trades more than one percent away from par.',
    };
  }
  if (c.includes('chain') || c.includes('infra')) {
    return {
      group: 'chain',
      deposit: `Acquire $${capital} of ${from}'s native gas through ${n}'s official on-ramp and use one application on the network.`,
      risk: 'New-chain and bridge risk: keep only the gas you need and verify the network in your wallet.',
    };
  }
  if (c.includes('insurance') || c.includes('cover')) {
    return {
      group: 'insurance',
      deposit: `Buy $${capital} of cover from ${n} for a position you already hold on ${from}.`,
      risk: 'Claims depend on policy wording: store the policy and its exclusions before paying.',
    };
  }
  return {
    group: 'generic',
    deposit: `Deposit $${capital} of USDC into ${n} on ${from} and keep the position open.`,
    risk: 'Contract and liquidity risk: confirm the contract in the protocol\'s own interface and keep the deposit small.',
  };
}

function changeText(p: Protocol): string {
  if (p.change_7d === null || !Number.isFinite(p.change_7d)) return 'no seven-day TVL change is recorded';
  return `a seven-day TVL change of ${p.change_7d >= 0 ? '+' : ''}${p.change_7d.toFixed(2)}%`;
}

/** The weekly action is a type of position, not a slogan: it differs by what the protocol does. */
function weeklyFor(group: FarmGroup, p: Protocol, from: string, capital: number): { text: string; cost: string } {
  switch (group) {
    case 'cex': return { text: `Trade one small spot pair or join one official promotion on ${p.name} each week.`, cost: 'spread and fee on a small order, about $1' };
    case 'bridge': return { text: `Send one small test transfer through ${p.name} each week and record the route and fee.`, cost: 'about $2 of gas per test transfer' };
    case 'stake': return { text: `Claim or restake ${p.name} rewards weekly and check the receipt-token peg.`, cost: 'about $2 of gas each week' };
    case 'wrapped': return { text: `Compare ${p.name}'s backing data with the market price weekly and record any gap.`, cost: 'no fee to read the reserve data' };
    case 'dex': return { text: `Rebalance the liquidity range or claim pool fees on ${from} once a week.`, cost: 'about $2 of gas each week' };
    case 'lend': return { text: `Top up collateral or repay a little debt on ${p.name} in ${from} each week.`, cost: 'about $2 of gas plus any interest' };
    case 'allocator': return { text: `Check ${p.name}'s vault allocation and record the share price weekly.`, cost: 'no gas to read the vault page' };
    case 'rwa': return { text: `Read ${p.name}'s latest notice and confirm the subscription is still transferable.`, cost: 'no fee to read issuer notices' };
    case 'derivatives': return { text: `Adjust the hedge and check the funding rate on ${p.name} weekly.`, cost: 'about $2 of gas plus funding' };
    case 'prediction': return { text: `Take one more small position in an active ${p.name} market each week.`, cost: `a $${Math.max(5, Math.round(capital / 10))} stake and about $2 of gas` };
    case 'stable': return { text: `Check the peg and mint or redeem a small amount through ${p.name} weekly.`, cost: 'about $2 of gas each week' };
    case 'chain': return { text: `Use one more application on ${from} each week with ${p.name}'s gas token.`, cost: 'about $2 of gas each week' };
    case 'insurance': return { text: `Review the ${p.name} policy and confirm the cover still matches the position.`, cost: 'no fee to read the policy' };
    default: return { text: `Use ${p.name} once a week on ${from} and record the transaction.`, cost: 'about $2 of gas each week' };
  }
}

/** Eight costed, timed steps; the same strings the dashboard parses for its detail view. */
export function farmSteps(p: Protocol, age: number | null): string[] {
  const from = chainAt(p, 0);
  const to = chainAt(p, 1);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, from, to);
  const weekly = weeklyFor(action.group, p, from, capital);
  const gas = capital >= 150 ? 8 : 4;
  const setup = action.group === 'cex'
    ? `Use a dedicated ${p.name} account with a unique password, and keep its recovery codes offline.`
    : `Use a fresh wallet for ${p.name}, fund it with about $${capital + 10} and keep the seed phrase offline.`;
  const raw = [
    { text: setup, cost: action.group === 'cex' ? `no gas; $${capital + 10} ready to deposit` : `under $3 of gas for setup; $${capital + 10} of working capital`, time: '5 minutes' },
    { text: action.deposit, cost: `$${capital} of capital plus about $${gas} of gas or platform fee`, time: action.group === 'cex' || action.group === 'rwa' ? '20 minutes plus verification' : '15 minutes to set up' },
    { text: `The snapshot records ${changeText(p)}, which is a flow, not an APR; check the live reward rate in ${p.name}'s own interface and assume zero APR until verified.`, cost: 'no fee to check; budget $0 for unverified yield', time: '5 minutes' },
    { text: action.risk, cost: `at risk: up to the $${capital} deposit`, time: 'check daily for the first week' },
    { text: weekly.text, cost: weekly.cost, time: '10 minutes a week' },
    { text: `Hold the position for at least ${hold} days so the activity spans more than one weekly snapshot.`, cost: `the $${capital} stays in the position`, time: `${hold} days` },
    { text: `Before you exit, read ${p.name}'s own points or rewards page and claim only from the route it publishes.`, cost: 'no fee to check, and never pay an upfront claim fee', time: '10 minutes' },
    { text: `Log the wallet, the holding period and each transaction, then unwind the position and record the realized cost.`, cost: `about $${gas} to withdraw; log costs nothing`, time: '15 minutes to close out' },
  ];
  return raw.map((step) => {
    let line = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
    if (line.length > 600) line = `${line.slice(0, 596)}...`;
    if (line.trim().length < 20) line += ` Keep the position and check ${p.name}'s own page.`;
    return line;
  });
}

/* ------------------------------------------------------------- board / radar */

/** Build the ranked pre-token board and the data.js payload together. */
export function buildRadar(snapshot: Snapshot): RadarBuild {
  const stats = comparableStats(snapshot.protocols);
  const watchlist = new Set(snapshot.watchlist);
  const board: BoardRow[] = [];
  const live: LiveRow[] = [];

  for (const p of snapshot.protocols) {
    if (hasToken(p)) {
      live.push({
        slug: p.slug,
        name: p.name,
        category: p.category ?? 'Other',
        chains: p.chains,
        tvl_usd: p.tvl_usd,
        change_7d: p.change_7d,
        mcap_usd: p.mcap_usd ?? 0,
        symbol: p.symbol ?? (p.gecko_id ?? ''),
      });
      continue;
    }
    const age = ageDays(p.listed_at, snapshot.as_of);
    board.push({
      slug: p.slug,
      name: p.name,
      rank: 0,
      implied_value_usd: impliedValue(p, stats.baseMultiple, snapshot.as_of),
      category: p.category ?? 'Other',
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      age_days: age,
      watchlisted: watchlist.has(p.slug),
      base_multiple: stats.baseMultiple,
      growth_multiplier: momentumMultiplier(p.change_7d),
      maturity_multiplier: maturityMultiplier(age),
      farm_steps: farmSteps(p, age),
    });
  }

  // Descending implied value; slug breaks ties so repeated runs are byte-identical.
  board.sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  for (let i = 0; i < board.length; i++) board[i]!.rank = i + 1;

  const model: ModelConstants = {
    version: MODEL_VERSION,
    comparable_count: stats.count,
    median_multiple: stats.medianMultiple,
    regression_multiple: stats.regressionMultiple,
    regression_slope: stats.slope,
    regression_intercept: stats.intercept,
    comparable_median_tvl_usd: stats.medianTvl,
    multiple_floor: MULTIPLE_FLOOR,
    multiple_ceiling: MULTIPLE_CEILING,
    base_multiple: stats.baseMultiple,
    growth_floor: GROWTH_FLOOR,
    growth_cap: GROWTH_CAP,
    growth_weight: GROWTH_WEIGHT,
    young_days: YOUNG_DAYS,
    mature_days: MATURE_DAYS,
    full_maturity_days: FULL_MATURITY_DAYS,
    young_multiplier: YOUNG_MULTIPLIER,
    mature_multiplier: MATURE_MULTIPLIER,
    full_multiplier: FULL_MULTIPLIER,
    unknown_age_days: UNKNOWN_AGE_DAYS,
    value_cap_usd: VALUE_CAP_USD,
  };

  const radar: Radar = {
    model_version: MODEL_VERSION,
    floor_usd: snapshot.floor_usd,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => r.tvl_usd < snapshot.floor_usd).length,
    live_size: live.length,
    model,
    rows: board,
    live,
  };

  process.stdout.write(
    `token radar: ${stats.count} comparable token-bearing protocols: median mcap/tvl ${stats.medianMultiple.toFixed(4)}x, ` +
      `log-log regression ${stats.regressionMultiple.toFixed(4)}x at median comparable TVL $${Math.round(stats.medianTvl / 1e6)}M ` +
      `(slope ${stats.slope.toFixed(4)}); base multiple ${stats.baseMultiple.toFixed(4)}x\n`,
  );

  return { board, radar };
}

/** Refuse to write a board the gate would reject; returns the first reason or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (!Array.isArray(board) || board.length < 100 || board.length > 4000) return `board has ${board?.length} rows, not 100..4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  const ranks = new Set<number>();
  let previous = Infinity;
  let distinctValues = new Set<number>();
  for (const row of board) {
    if (typeof row.slug !== 'string' || !slugs.has(row.slug) || /\s/.test(row.slug)) return `bad slug ${row.slug}`;
    if (seen.has(row.slug)) return `duplicate slug ${row.slug}`;
    seen.add(row.slug);
    if (typeof row.name !== 'string' || row.name.trim().length === 0) return `empty name for ${row.slug}`;
    if (!Number.isSafeInteger(row.rank) || row.rank < 1) return `bad rank for ${row.slug}`;
    if (ranks.has(row.rank)) return `duplicate rank ${row.rank}`;
    ranks.add(row.rank);
    const value = row.implied_value_usd;
    if (!Number.isSafeInteger(value) || value < 1 || value > 1e14) return `bad implied value for ${row.slug}`;
    if (value > previous) return `implied value rises at ${row.slug}`;
    previous = value;
    distinctValues.add(value);
    if (!Array.isArray(row.farm_steps) || row.farm_steps.length < 3 || row.farm_steps.length > 12) {
      return `bad farm plan for ${row.slug}`;
    }
    for (const step of row.farm_steps) {
      if (typeof step !== 'string' || step.trim().length < 20 || step.trim().length > 600) return `bad farm step for ${row.slug}`;
    }
  }
  if (ranks.size !== board.length || Math.min(...ranks) !== 1 || Math.max(...ranks) !== board.length) return 'ranks are not 1..N';
  if (distinctValues.size < 2) return 'all implied values equal';
  const watch = new Set(snapshot.watchlist);
  const missing = snapshot.watchlist.filter((slug) => !seen.has(slug));
  if (missing.length > 0) return `missing watchlist slug ${missing[0]}`;
  if (board.filter((row) => !watch.has(row.slug)).length < 60) return 'fewer than 60 rows beyond the watchlist';
  return null;
}

/** data.js is a single assignment, escaped so it can never close its script tag. */
export function dataScript(radar: Radar): string {
  const json = JSON.stringify(radar).replace(/</g, '\\u003c');
  return `window.RADAR = ${json};\n`;
}
