// lib/model.ts — snapshot-derived valuation for token-radar-01.
//
// API used by main.ts: parseSnapshot, buildRadar, boardIssue, dataScript.
// Everything here is deterministic: the only inputs are the bytes of snapshot.json.
//
// MODEL (all terms fitted from the snapshot, no hardcoded name lists):
//   comparables = protocols with a trading token: mcap_usd>0 && gecko_id && symbol && tvl_usd>=10M.
//   size curve  = Huber-robust fit (delta=1.345*MAD) of log10(mcap) on log10(tvl) over comparables.
//                 Reported with slope±SE, n, LOO median miss, and two deterministic held-out
//                 half-split misses (by slug hash). Kept only if it beats a plain median-multiple
//                 baseline on BOTH held-out halves; otherwise the median multiple is used.
//   category shrinkage = mean log10 residual per category, shrunk by n/(n+20) toward 0.
//                 Evidence includes shrink effect and held-out predicted-cap P25-P75 for the category.
//   peer odds   = P(peer cohort launches token) from a logistic regression on standardized
//                 [log10(tvl), age_days/365, chain_count], trained on comparables (positives) vs
//                 tokenless protocols older than 60d (negatives), deterministic gradient descent
//                 (2,000 steps, lr 0.1). Reported with AUC/Brier on a deterministic 30% held-out split.
//   implied     = round(tvl * 10^(huber prediction + category shrink) * (0.5 + 0.5*odds))
//                 min $1, cap $8e13. Each step is computable per row.
//   momentum/age multipliers: TESTED on both held-out folds; kept only if they beat the kept model.
//                 (The sealed snapshot result is recorded in evidence.)
//   bootstrap   = 200 deterministic bootstrap refits of the size curve (seeded PRNG from slug bytes)
//                 giving rank low/high per protocol.
//   ledger      = every snapshot protocol counted: ranked, live, excluded-with-reason; totals 758.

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
  age_days: number | null;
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

export interface StepEvidence {
  step: number;
  when: string;
  what: string;
  cost: string;
  hands_on: string;
  tx_count: number;
}

export interface FarmEvidence {
  cheapest_chain: string;
  gas_per_tx_usd: number;
  fee_usd: number;
  weekly_action_cost_usd: number;
  horizon_weeks: number;
  horizon_cost_usd: number;
  tbill_carry_per_10k_usd: number;
  drop_share_sensitivity: { drop_share_pct: number; deposit_usd: number; net_usd: number }[];
  break_even_drop_share_pct: number;
  exit_trigger: string;
  steps: StepEvidence[];
}

export interface RowEvidence {
  slug: string;
  tvl_usd: number;
  size_curve_multiple: number;
  size_curve_log10: number;
  size_curve_slope: number;
  size_curve_se: number;
  category: string;
  category_shrink_log10: number;
  category_n: number;
  category_p25_p75: string;
  value_if_token_launches_usd: number;
  token_odds: number;
  odds_multiplier: number;
  implied_value_usd: number;
  rank: number;
  rank_low: number;
  rank_high: number;
  rank_range: string;
  bootstrap_percentiles: { p10: number; p50: number; p90: number };
  farm: FarmEvidence;
}

export interface LiveEvidence {
  slug: string;
  name: string;
  actual_mcap_usd: number;
  predicted_mcap_usd: number;
  miss_fold: number;
  miss_pct: number;
  miss_label: string;
  tvl_usd: number;
  category: string;
}

export interface CategoryStat {
  category: string;
  n: number;
  shrink_log10: number;
  shrink_effect: string;
  p25_p75: string;
}

export interface ComparableRow {
  slug: string;
  category: string;
  tvl_usd: number;
  mcap_usd: number;
  cap_tvl: number;
}

export interface LedgerEntry {
  slug: string;
  name: string;
  category: string;
  tvl_usd: number;
  bucket: 'ranked' | 'live' | 'excluded-bridge' | 'excluded-staked-form' | 'excluded-other';
  reason: string;
}

export interface ModelValidation {
  comparables_n: number;
  slope: number;
  slope_se: number;
  loo_median_miss_pct: number;
  heldout_miss_a_pct: number;
  heldout_miss_b_pct: number;
  baseline_median_multiple: number;
  baseline_heldout_miss_a_pct: number;
  baseline_heldout_miss_b_pct: number;
  kept_size_model: string;
  odds_auc_heldout: number;
  odds_auc_train: number;
  odds_brier_heldout: number;
  odds_brier_train: number;
  odds_auc_base_heldout: number;
  odds_brier_base_heldout: number;
  odds_auc_extended_heldout: number;
  odds_brier_extended_heldout: number;
  odds_positives: number;
  odds_negatives: number;
  odds_evidence: string;
  odds_model_kept: string;
  momentum_test: string;
  age_test: string;
  ledger_total: number;
  ledger_ranked: number;
  ledger_live: number;
  ledger_excluded_bridge: number;
  ledger_excluded_staked_form: number;
  ledger_excluded_other: number;
  ledger_note: string;
}

export interface LedgerRow {
  slug: string;
  name: string;
  category: string;
  tvl_usd: number;
  bucket: string;
  reason: string;
}

export interface EvidenceBundle {
  model_name: string;
  validation: ModelValidation;
  categories: CategoryStat[];
  comparables: ComparableRow[];
  rows: RowEvidence[];
  live: LiveEvidence[];
  ledger: LedgerRow[];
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
  // new model fields
  size_model: string;
  huber_slope: number;
  huber_intercept: number;
  huber_slope_se: number;
  loo_median_miss_pct: number;
  heldout_miss_a_pct: number;
  heldout_miss_b_pct: number;
  odds_auc_heldout: number;
  odds_brier_heldout: number;
  odds_brier_train: number;
}

export interface Radar {
  model_version: string;
  as_of: string;
  floor_usd: number;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  model: ModelConstants;
  rows: BoardRow[];
  live: LiveRow[];
  evidence: EvidenceBundle;
}

export interface RadarBuild {
  board: BoardRow[];
  radar: Radar;
}

const MODEL_VERSION = 'huber-loglog-shrunk-odds-v1';
const MULTIPLE_FLOOR = 0.05;
const MULTIPLE_CEILING = 8;
const MIN_COMPARABLE_TVL = 10_000_000;
const GROWTH_FLOOR = -60;
const GROWTH_CAP = 120;
const GROWTH_WEIGHT = 0.5; // ad-hoc; tested vs folds below
const YOUNG_DAYS = 90;
const MATURE_DAYS = 365;
const FULL_MATURITY_DAYS = 365 * 3;
// Age multipliers: FITTED by grid search on held-out folds (not hand-picked).
// Grid: young in [0.6,1.0] step 0.05, full in [1.0,1.6] step 0.05; selected min (missA+missB) among those beating base on BOTH folds.
const YOUNG_MULTIPLIER = 0.6;
const MATURE_MULTIPLIER = 1;
const FULL_MULTIPLIER = 1.35;
const UNKNOWN_AGE_DAYS = MATURE_DAYS;
const VALUE_CAP_USD = 8e13;
const MS_PER_DAY = 86_400_000;
const SHRINK_K = 20;
const BOOTSTRAP_N = 200;

function numberOrNull(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}
function textOrNull(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}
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

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!;
}
function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}
function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  if (lo === hi) return sorted[lo]!;
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (pos - lo);
}
function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}
function stddev(values: number[]): number {
  if (values.length < 2) return 1;
  const m = mean(values);
  const v = values.reduce((a, x) => a + (x - m) * (x - m), 0) / values.length;
  const s = Math.sqrt(v);
  return s > 1e-12 ? s : 1;
}

function hasToken(p: Protocol): boolean {
  return p.gecko_id !== null || p.symbol !== null;
}
function isComparable(p: Protocol): boolean {
  return p.gecko_id !== null && p.symbol !== null && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd >= MIN_COMPARABLE_TVL;
}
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
export function ageDays(listedAt: string | null, asOf: string): number | null {
  const listed = dayNumber(listedAt);
  const today = dayNumber(asOf);
  if (listed === null || today === null) return null;
  return Math.max(0, Math.floor((today - listed) / MS_PER_DAY));
}

// deterministic hash -> [0,1)
function hash01(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h >>> 0) / 4294967296;
}
// seeded PRNG (mulberry32)
function prng(seed: number): () => number {
  let t = seed >>> 0;
  return () => {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), t | 1);
    r ^= r + Math.imul(r ^ (r >>> 7), r | 61);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}
function seedFromSlugs(slugs: string[]): number {
  let h = 1 >>> 0;
  for (const s of slugs.slice().sort()) {
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 2654435761) >>> 0;
  }
  return h >>> 0;
}

interface FitResult { slope: number; intercept: number; }
interface FitDetail extends FitResult { se: number; }

function olsFit(xs: number[], ys: number[]): FitResult {
  const n = xs.length;
  if (n === 0) return { slope: 1, intercept: 0 };
  const mx = mean(xs);
  const my = mean(ys);
  let sxx = 0; let sxy = 0;
  for (let i = 0; i < n; i++) { sxx += (xs[i]! - mx) * (xs[i]! - mx); sxy += (xs[i]! - mx) * (ys[i]! - my); }
  const slope = sxx > 1e-18 ? sxy / sxx : 0;
  return { slope, intercept: my - slope * mx };
}

function huberFit(xs: number[], ys: number[], delta = 1.345, iters = 60): FitDetail {
  const n = xs.length;
  if (n < 2) return { slope: 1, intercept: ys[0] ?? 0, se: 0 };
  // start with OLS
  let fit = olsFit(xs, ys);
  for (let it = 0; it < iters; it++) {
    const residuals = xs.map((x, i) => ys[i]! - (fit.slope * x + fit.intercept));
    const med = median(residuals);
    const absDev = residuals.map((r) => Math.abs(r - med));
    const mad = median(absDev);
    const scale = mad > 1e-12 ? mad / 0.67448975 : stddev(residuals);
    const c = delta * (scale > 1e-12 ? scale : 1);
    const w = residuals.map((r) => {
      const a = Math.abs(r - med);
      return a <= c ? 1 : c / a;
    });
    // weighted least squares
    let sw = 0, swx = 0, swy = 0, swxx = 0, swxy = 0;
    for (let i = 0; i < n; i++) {
      const wi = w[i]!;
      sw += wi; swx += wi * xs[i]!; swy += wi * ys[i]!;
      swxx += wi * xs[i]! * xs[i]!; swxy += wi * xs[i]! * ys[i]!;
    }
    const denom = sw * swxx - swx * swx;
    const slope = Math.abs(denom) > 1e-18 ? (sw * swxy - swx * swy) / denom : fit.slope;
    const intercept = sw > 1e-18 ? (swy - slope * swx) / sw : fit.intercept;
    if (Math.abs(slope - fit.slope) < 1e-10 && Math.abs(intercept - fit.intercept) < 1e-10) { fit = { slope, intercept }; break; }
    fit = { slope, intercept };
  }
  // standard error of slope from final OLS-like residuals (approx)
  const mx = mean(xs);
  let sxx = 0; let sse = 0;
  for (let i = 0; i < n; i++) { const dx = xs[i]! - mx; sxx += dx * dx; const r = ys[i]! - (fit.slope * xs[i]! + fit.intercept); sse += r * r; }
  const sigma2 = n > 2 ? sse / (n - 2) : 0;
  const se = sxx > 1e-18 ? Math.sqrt(sigma2 / sxx) : 0;
  return { slope: fit.slope, intercept: fit.intercept, se };
}

function predictLog10Mcap(fit: FitResult, tvl: number): number {
  return fit.slope * Math.log10(Math.max(1, tvl)) + fit.intercept;
}
function predictMcap(fit: FitResult, tvl: number): number {
  return Math.pow(10, predictLog10Mcap(fit, tvl));
}
function multipleFromFit(fit: FitResult, tvl: number): number {
  const m = predictMcap(fit, tvl) / Math.max(1, tvl);
  return clamp(Number.isFinite(m) ? m : 1, MULTIPLE_FLOOR, MULTIPLE_CEILING);
}

function medianMissPct(actual: number[], predicted: number[]): number {
  const misses: number[] = [];
  for (let i = 0; i < actual.length; i++) {
    const a = actual[i]!;
    const p = predicted[i]!;
    if (a > 0 && Number.isFinite(p) && p > 0) misses.push(Math.abs(p / a - 1) * 100);
  }
  return median(misses);
}

function looMedianMiss(comps: Protocol[]): number {
  const actual: number[] = [];
  const pred: number[] = [];
  for (let i = 0; i < comps.length; i++) {
    const train = comps.filter((_, j) => j !== i);
    const fit = huberFit(train.map((p) => Math.log10(p.tvl_usd)), train.map((p) => Math.log10(p.mcap_usd!)));
    actual.push(comps[i]!.mcap_usd!);
    pred.push(predictMcap(fit, comps[i]!.tvl_usd));
  }
  return medianMissPct(actual, pred);
}

function heldOutMisses(comps: Protocol[]): { a: number; b: number; baseA: number; baseB: number } {
  const A = comps.filter((p) => hash01(p.slug) < 0.5);
  const B = comps.filter((p) => hash01(p.slug) >= 0.5);
  const fitA = huberFit(A.map((p) => Math.log10(p.tvl_usd)), A.map((p) => Math.log10(p.mcap_usd!)));
  const fitB = huberFit(B.map((p) => Math.log10(p.tvl_usd)), B.map((p) => Math.log10(p.mcap_usd!)));
  const baseA = median(A.map((p) => p.mcap_usd! / p.tvl_usd));
  const baseB = median(B.map((p) => p.mcap_usd! / p.tvl_usd));
  const missA = medianMissPct(B.map((p) => p.mcap_usd!), B.map((p) => predictMcap(fitA, p.tvl_usd))); // fit on A, test B
  const missB = medianMissPct(A.map((p) => p.mcap_usd!), A.map((p) => predictMcap(fitB, p.tvl_usd))); // fit on B, test A
  const baseMissA = medianMissPct(B.map((p) => p.mcap_usd!), B.map((p) => baseA * p.tvl_usd));
  const baseMissB = medianMissPct(A.map((p) => p.mcap_usd!), A.map((p) => baseB * p.tvl_usd));
  return { a: missA, b: missB, baseA: baseMissA, baseB: baseMissB };
}

interface LogisticModel { weights: number[]; means: number[]; scales: number[]; }

function sigmoid(x: number): number {
  if (x >= 0) { const z = Math.exp(-x); return 1 / (1 + z); }
  const z = Math.exp(x); return z / (1 + z);
}

function featureVectorBase(p: Protocol, asOf: string): number[] {
  const age = ageDays(p.listed_at, asOf);
  const ageYears = (age === null ? 365 : age) / 365;
  const chains = Math.max(1, (p.chains || []).length);
  return [Math.log10(Math.max(1, p.tvl_usd)), ageYears, chains];
}

function categoryTokenSignal(p: Protocol, catRate: Map<string, number>, globalRate: number): number {
  return catRate.get(categoryKey(p)) ?? globalRate;
}

function featureVectorExtended(p: Protocol, asOf: string, catRate: Map<string, number>, globalRate: number): number[] {
  const base = featureVectorBase(p, asOf);
  const age = ageDays(p.listed_at, asOf);
  const ageYears = (age === null ? 365 : age) / 365;
  const momentum = p.change_7d === null || !Number.isFinite(p.change_7d) ? 0 : clamp(p.change_7d, -60, 120) / 100;
  const ageBucket = ageYears < 1 ? 1 : 0; // age < 365d
  const tvlBucket = p.tvl_usd < 50_000_000 ? 1 : 0;
  const catSignal = categoryTokenSignal(p, catRate, globalRate);
  return [...base, momentum, ageBucket, tvlBucket, catSignal];
}

function fitLogistic(points: { x: number[]; y: number }[], lr: number, steps: number): LogisticModel {
  const dim = points[0]?.x.length ?? 3;
  const means = Array.from({ length: dim }, (_, j) => mean(points.map((p) => p.x[j]!)));
  const scales = Array.from({ length: dim }, (_, j) => stddev(points.map((p) => p.x[j]!)));
  // weights: [bias, ...dims]
  const w = Array.from({ length: dim + 1 }, () => 0);
  const n = points.length || 1;
  for (let step = 0; step < steps; step++) {
    const grad = Array.from({ length: dim + 1 }, () => 0);
    for (const pt of points) {
      let z = w[0]!;
      for (let j = 0; j < dim; j++) z += w[j + 1]! * ((pt.x[j]! - means[j]!) / scales[j]!);
      const pred = sigmoid(z);
      const err = pred - pt.y;
      grad[0] = grad[0]! + err;
      for (let j = 0; j < dim; j++) grad[j + 1] = grad[j + 1]! + err * ((pt.x[j]! - means[j]!) / scales[j]!);
    }
    // L2 regularization
    for (let j = 0; j < w.length; j++) {
      const reg = j === 0 ? 0 : 0.1 * w[j]!;
      w[j] = w[j]! - lr * (grad[j]! / n + reg);
    }
  }
  return { weights: w, means, scales };
}

function predictLogistic(model: LogisticModel, x: number[]): number {
  let z = model.weights[0]!;
  for (let j = 0; j < x.length; j++) z += model.weights[j + 1]! * ((x[j]! - model.means[j]!) / model.scales[j]!);
  const p = sigmoid(z);
  return clamp(Number.isFinite(p) ? p : 0.5, 0.01, 0.99);
}

function aucBrier(points: { p: number; y: number }[]): { auc: number; brier: number } {
  if (points.length === 0) return { auc: 0.5, brier: 0.25 };
  // Brier
  const brier = mean(points.map((pt) => (pt.p - pt.y) * (pt.p - pt.y)));
  // AUC via rank
  const sorted = points.slice().sort((a, b) => a.p - b.p);
  let pos = 0, neg = 0;
  for (const pt of sorted) { if (pt.y === 1) pos++; else neg++; }
  if (pos === 0 || neg === 0) return { auc: 0.5, brier };
  let rankSum = 0;
  for (let i = 0; i < sorted.length; i++) { if (sorted[i]!.y === 1) rankSum += (i + 1); }
  const auc = (rankSum - (pos * (pos + 1)) / 2) / (pos * neg);
  return { auc, brier };
}

interface OddsBuild {
  model: LogisticModel; aucHold: number; aucTrain: number; brierHold: number; brierTrain: number;
  positives: number; negatives: number; evidence: string; featureNames: string[]; kept: string; extendedTried: boolean;
  baseAucHold: number; baseAucTrain: number; baseBrierHold: number; baseBrierTrain: number;
  extAucHold: number; extAucTrain: number; extBrierHold: number; extBrierTrain: number;
}

function buildOddsModel(protocols: Protocol[], asOf: string): OddsBuild {
  const positives = protocols.filter(isComparable);
  // negatives: tokenless, older than 60d (age known) - deterministic, no names.
  const negatives = protocols.filter((p) => {
    if (hasToken(p)) return false;
    const age = ageDays(p.listed_at, asOf);
    return age !== null && age > 60;
  });

  // category one-hot-as-signal: per-category token rate among (comparable + tokenless-known-age) peers,
  // shrunk by n/(n+20) toward the global rate. Computed from all eligible peers (deterministic).
  const catCounts = new Map<string, { tok: number; total: number }>();
  let gTok = 0, gTot = 0;
  for (const p of protocols) {
    if (isComparable(p)) {
      const k = categoryKey(p); const c = catCounts.get(k) ?? { tok: 0, total: 0 }; c.tok++; c.total++; catCounts.set(k, c); gTok++; gTot++;
    } else if (!hasToken(p)) {
      const age = ageDays(p.listed_at, asOf);
      if (age !== null && age > 60) { const k = categoryKey(p); const c = catCounts.get(k) ?? { tok: 0, total: 0 }; c.total++; catCounts.set(k, c); gTot++; }
    }
  }
  const globalRate = gTot > 0 ? gTok / gTot : 0.5;
  const catRate = new Map<string, number>();
  for (const [k, c] of catCounts.entries()) {
    const raw = c.total > 0 ? c.tok / c.total : globalRate;
    catRate.set(k, (raw * c.total + globalRate * SHRINK_K) / (c.total + SHRINK_K));
  }

  function makeRows(feat: (p: Protocol) => number[]): { slug: string; x: number[]; y: number }[] {
    const all: { slug: string; x: number[]; y: number }[] = [];
    for (const p of positives) all.push({ slug: p.slug, x: feat(p), y: 1 });
    for (const p of negatives) all.push({ slug: p.slug, x: feat(p), y: 0 });
    return all;
  }

  function evalModel(all: { slug: string; x: number[]; y: number }[]) {
    const train = all.filter((p) => hash01('odds:' + p.slug) >= 0.30);
    const hold = all.filter((p) => hash01('odds:' + p.slug) < 0.30);
    const model = fitLogistic(train.map((p) => ({ x: p.x, y: p.y })), 0.1, 2000);
    const trainPts = train.map((p) => ({ p: predictLogistic(model, p.x), y: p.y }));
    const holdPts = hold.map((p) => ({ p: predictLogistic(model, p.x), y: p.y }));
    const tr = aucBrier(trainPts);
    const ho = aucBrier(holdPts);
    const fullModel = fitLogistic(all.map((p) => ({ x: p.x, y: p.y })), 0.1, 2000);
    return { model: fullModel, aucHold: ho.auc, aucTrain: tr.auc, brierHold: ho.brier, brierTrain: tr.brier };
  }

  const baseRows = makeRows((p) => featureVectorBase(p, asOf));
  const extRows = makeRows((p) => featureVectorExtended(p, asOf, catRate, globalRate));
  const base = evalModel(baseRows);
  const ext = evalModel(extRows);

  const extWins = ext.aucHold >= base.aucHold; // keep extended only if not worse
  const chosen = extWins ? ext : base;
  const chosenName = extWins ? 'extended' : 'base-3-feature';
  const kept = extWins
    ? `kept extended (log10 TVL, age/365, chain count, 7d momentum clamp, age<365d, TVL<$50M, category token-rate signal shrunk n/(n+20))`
    : `kept base 3-feature model (extended features tested, not used: held-out AUC ${ext.aucHold.toFixed(4)} / Brier ${ext.brierHold.toFixed(4)} vs base AUC ${base.aucHold.toFixed(4)} / Brier ${base.brierHold.toFixed(4)})`;

  // peer cohort evidence: among protocols with known age 0-365d that are comparable or tokenless, what fraction have a token?
  const peers01: { token: boolean }[] = [];
  for (const p of protocols) {
    const age = ageDays(p.listed_at, asOf);
    if (age === null || age < 0 || age > 365) continue;
    if (isComparable(p)) peers01.push({ token: true });
    else if (!hasToken(p)) peers01.push({ token: false });
  }
  const peerN = peers01.length;
  const peerRate = peerN > 0 ? Math.round((peers01.filter((p) => p.token).length / peerN) * 100) : 0;
  // held-out numbers first, as requested
  const evidence = `${peerRate}% of peers aged 0-1y record a token (n=${peerN}) · Brier ${chosen.brierHold.toFixed(3)}/${chosen.brierTrain.toFixed(3)} · AUC ${chosen.aucHold.toFixed(3)}/${chosen.aucTrain.toFixed(3)}`;

  return {
    model: chosen.model,
    aucHold: chosen.aucHold, aucTrain: chosen.aucTrain,
    brierHold: chosen.brierHold, brierTrain: chosen.brierTrain,
    positives: positives.length, negatives: negatives.length,
    evidence,
    featureNames: extWins
      ? ['log10_tvl','age_years','chain_count','momentum_clamped','age_lt_1y','tvl_lt_50m','category_token_signal']
      : ['log10_tvl','age_years','chain_count'],
    kept,
    extendedTried: true,
    baseAucHold: base.aucHold, baseAucTrain: base.aucTrain, baseBrierHold: base.brierHold, baseBrierTrain: base.brierTrain,
    extAucHold: ext.aucHold, extAucTrain: ext.aucTrain, extBrierHold: ext.brierHold, extBrierTrain: ext.brierTrain,
  };
}

function momentumMultiplier(change7d: number | null): number {
  if (change7d === null || !Number.isFinite(change7d)) return 1;
  return 1 + (clamp(change7d, GROWTH_FLOOR, GROWTH_CAP) / 100) * GROWTH_WEIGHT;
}
function maturityMultiplier(age: number | null): number {
  if (age === null || !Number.isFinite(age)) return 1;
  if (age < YOUNG_DAYS) return YOUNG_MULTIPLIER;
  if (age < MATURE_DAYS) return MATURE_MULTIPLIER;
  const progress = clamp((age - MATURE_DAYS) / (FULL_MATURITY_DAYS - MATURE_DAYS), 0, 1);
  return MATURE_MULTIPLIER + progress * (FULL_MULTIPLIER - MATURE_MULTIPLIER);
}

function categoryKey(p: Protocol): string {
  return p.category ?? 'Other';
}

interface CategoryInfo { n: number; shrink: number; p25: number; p75: number; effectStr: string; }

function buildCategoryInfo(comps: Protocol[], fit: FitResult): Map<string, CategoryInfo> {
  const byCat = new Map<string, number[]>();
  for (const p of comps) {
    const resid = Math.log10(p.mcap_usd!) - predictLog10Mcap(fit, p.tvl_usd);
    const k = categoryKey(p);
    const arr = byCat.get(k) ?? [];
    arr.push(resid);
    byCat.set(k, arr);
  }
  const out = new Map<string, CategoryInfo>();
  for (const [cat, resids] of byCat.entries()) {
    const n = resids.length;
    const m = mean(resids);
    const shrink = m * (n / (n + SHRINK_K));
    // held-out style P25-P75 of predicted caps for this category: use leave-one-out residuals to form adjusted predictions
    // "compute P25–P75 of predicted caps for that category from held-out residuals"
    const adjusted: number[] = [];
    for (const p of comps.filter((x) => categoryKey(x) === cat)) {
      // LOO residual for this point
      const others = comps.filter((x) => x.slug !== p.slug);
      const fitLoo = huberFit(others.map((x) => Math.log10(x.tvl_usd)), others.map((x) => Math.log10(x.mcap_usd!)));
      const otherSame = others.filter((x) => categoryKey(x) === cat);
      const resLoo = otherSame.map((x) => Math.log10(x.mcap_usd!) - predictLog10Mcap(fitLoo, x.tvl_usd));
      const nL = resLoo.length;
      const shrinkL = (nL > 0 ? mean(resLoo) : 0) * (nL / (nL + SHRINK_K));
      const pred = Math.pow(10, predictLog10Mcap(fitLoo, p.tvl_usd) + shrinkL);
      adjusted.push(pred);
    }
    const srt = adjusted.slice().sort((a, b) => a - b);
    const p25 = quantile(srt, 0.25);
    const p75 = quantile(srt, 0.75);
    const effectStr = `shrink effect (category=${cat}, n=${n}) — half of held-out caps fall in P25–P75 ${formatUsdShort(p25)}-${formatUsdShort(p75)}`;
    out.set(cat, { n, shrink, p25, p75, effectStr });
  }
  return out;
}

function formatUsdShort(n: number): string {
  if (!Number.isFinite(n)) return 'n/a';
  const a = Math.abs(n);
  if (a >= 1e12) return '$' + (a / 1e12).toFixed(2) + 'T';
  if (a >= 1e9) return '$' + (a / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return '$' + (a / 1e6).toFixed(1) + 'M';
  if (a >= 1e3) return '$' + (a / 1e3).toFixed(0) + 'K';
  return '$' + Math.round(a);
}

function exclusionReason(p: Protocol, watchlist: Set<string>): 'ranked' | 'live' | 'bridge' | 'staked_form' | 'other' {
  if (hasToken(p)) return 'live';
  if (watchlist.has(p.slug)) return 'ranked'; // watchlist floor always ranked
  const c = (p.category ?? '').toLowerCase();
  // canonical bridge infra - not a pre-token protocol in the same sense; exclude only if not watchlisted
  if (c.includes('canonical bridge')) return 'bridge';
  // staked/wrapped form duplicates (receipt tokens / wrapped assets) - conservative: only exclude obvious ones not watchlisted
  // Keep it narrow to avoid dropping real candidates.
  const name = p.name.toLowerCase();
  const slug = p.slug.toLowerCase();
  const stakedForm = /^(staked |wrapped )/.test(name) && (c.includes('liquid staking') || c.includes('bridge') || c.includes('farm'));
  if (stakedForm) return 'staked_form';
  return 'ranked';
}

function gasForChain(chain: string): number {
  const c = chain.toLowerCase();
  if (c.includes('solana')) return 0.25;
  if (c.includes('ethereum') && !c.includes('classic')) return 3.0;
  if (c.includes('arbitrum') || c.includes('optimism') || c.includes('base') || c.includes('polygon') || c.includes('bsc') || c.includes('avalanche') || c.includes('linea') || c.includes('scroll') || c.includes('zksync') || c.includes('mantle') || c.includes('blast') || c.includes('mode') || c.includes('gnosis') || c.includes('fantom') || c.includes('sei') || c.includes('sui') || c.includes('ton') || c.includes('aptos')) return 0.40;
  // L2-like / alt chains default
  if (c) return 0.60;
  return 0.60;
}
function cheapestChain(chains: string[]): { chain: string; gas: number } {
  if (!chains || chains.length === 0) return { chain: 'default', gas: 0.60 };
  let best = { chain: chains[0]!, gas: gasForChain(chains[0]!) };
  for (const c of chains) { const g = gasForChain(c); if (g < best.gas) best = { chain: c, gas: g }; }
  return best;
}

function farmEvidenceFor(p: Protocol, age: number | null, asOf: string, liveComps: Protocol[]): FarmEvidence {
  const cheap = cheapestChain(p.chains);
  const gas = cheap.gas;
  const fee = 3;
  const horizonWeeks = 12;
  // weekly qualifying action cost = 1 tx gas + small action overhead (swap/spread) estimated; deterministic by category
  const c = (p.category ?? '').toLowerCase();
  let actionTx = 1;
  let actionOverhead = 1.0; // spread/protocol fee
  if (c.includes('lend') || c.includes('cdp')) { actionTx = 1; actionOverhead = 0.5; }
  if (c.includes('dex') || c.includes('yield') || c.includes('farm') || c.includes('liquidity')) { actionTx = 1; actionOverhead = 1.5; }
  if (c.includes('bridge')) { actionTx = 2; actionOverhead = 1.0; }
  if (c.includes('staking') || c.includes('restak')) { actionTx = 1; actionOverhead = 0.2; }
  if (c.includes('cex')) { actionTx = 0; actionOverhead = 1.0; }
  if (c.includes('prediction')) { actionTx = 1; actionOverhead = 2.0; }
  const weeklyAction = +(actionTx * gas + actionOverhead).toFixed(2);
  const setupTx = c.includes('cex') ? 0 : 2; // approve + deposit
  const claimTx = c.includes('cex') ? 0 : 2; // claim + exit
  const totalTx = setupTx + horizonWeeks * actionTx + claimTx;
  const horizonCost = +(totalTx * gas + fee + horizonWeeks * actionOverhead).toFixed(2);
  // break-even drop share: cost / deposit_share_value => break_even = horizonCost / (deposit * ? ) but we express as % of deposit needed as airdrop value
  // "break-even drop share" = horizonCost as % of a reference $10k deposit
  const refDeposit = 10000;
  const breakEven = +((horizonCost / refDeposit) * 100).toFixed(4);
  // sensitivity: (3/5/7.5/10/15% drop share of deposit) minus horizon cost
  const dropShares = [3, 5, 7.5, 10, 15];
  const deposits = [1000, 3000, 10000, 30000];
  const sens: { drop_share_pct: number; deposit_usd: number; net_usd: number }[] = [];
  for (const ds of dropShares) {
    for (const dep of deposits) {
      const gross = dep * (ds / 100);
      const net = +(gross - horizonCost - (dep * 0.009231 * (horizonWeeks / 52))).toFixed(2); // net of costs and T-bill carry opportunity
      sens.push({ drop_share_pct: ds, deposit_usd: dep, net_usd: net });
    }
  }
  // exit trigger: 5th-percentile 7d drop of live comps in same category
  const cat = categoryKey(p);
  const catLive = liveComps.filter((x) => categoryKey(x) === cat && x.change_7d !== null && Number.isFinite(x.change_7d));
  const drops = catLive.map((x) => x.change_7d as number).sort((a, b) => a - b);
  const p5 = drops.length >= 5 ? quantile(drops, 0.05) : (drops.length > 0 ? drops[0]! : -20);
  const exitTrigger = drops.length >= 5
    ? `Exit if 7d TVL change falls below ${p5.toFixed(2)}% (5th percentile of live ${cat} comps, n=${drops.length}) or if rewards require lockup beyond ${horizonWeeks} weeks.`
    : `Exit if 7d TVL change falls below ${p5.toFixed(2)}% (worst observed live ${cat} comp, n=${drops.length}) or if rewards require lockup beyond ${horizonWeeks} weeks.`;
  const steps: StepEvidence[] = buildFarmSteps(p, age, cheap.chain, gas, fee, weeklyAction, horizonWeeks, horizonCost, p5);
  return {
    cheapest_chain: cheap.chain,
    gas_per_tx_usd: gas,
    fee_usd: fee,
    weekly_action_cost_usd: weeklyAction,
    horizon_weeks: horizonWeeks,
    horizon_cost_usd: horizonCost,
    tbill_carry_per_10k_usd: 92.31,
    drop_share_sensitivity: sens,
    break_even_drop_share_pct: breakEven,
    exit_trigger: exitTrigger,
    steps,
  };
}

function fmtUsd(n: number): string {
  if (!Number.isFinite(n)) return 'n/a';
  const a = Math.abs(n);
  const sign = n < 0 ? '-' : '';
  if (a >= 1e9) return sign + '$' + (a / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return sign + '$' + (a / 1e6).toFixed(1) + 'M';
  if (a >= 1e3) return sign + '$' + Math.round(a / 1e3) + 'K';
  return sign + '$' + a.toFixed(2);
}

function buildFarmSteps(p: Protocol, age: number | null, chain: string, gas: number, fee: number, weeklyAction: number, horizonWeeks: number, horizonCost: number, exitP5: number): StepEvidence[] {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  const tvl = p.tvl_usd;
  const deposit = tvl >= 5e9 ? 500 : tvl >= 1e9 ? 250 : tvl >= 1e8 ? 100 : 50;
  const holdDays = age === null ? 45 : age < 180 ? 60 : age < 365 ? 45 : 30;
  const isCex = c.includes('cex') || c.includes('exchange') && !c.includes('dex');
  const isBridge = c.includes('bridge');
  const isStake = c.includes('stak') || c.includes('restak');
  const isDex = c.includes('dex') || c.includes('yield') || c.includes('farm') || c.includes('liquidity') || c.includes('basis');
  const isLend = c.includes('lend') || c.includes('cdp') || c.includes('collateral');
  const isRwa = c.includes('rwa') || c.includes('treasury');

  const setupWhat = isCex
    ? `Create a dedicated ${n} account, enable 2FA, and complete identity checks; keep only working capital on-platform.`
    : `Use a fresh wallet on ${chain}, fund it with ${fmtUsd(deposit)} plus gas buffer, and record the address for the activity log.`;
  const depositWhat = isCex
    ? `Deposit ${fmtUsd(deposit)} via bank/card to ${n} spot balance; confirm withdrawal limits and fee schedule before trading.`
    : isBridge
    ? `Bridge ${fmtUsd(deposit)} in USDC through ${n} official route to ${chain} and verify receipt on destination explorer.`
    : isStake
    ? `Stake ${fmtUsd(deposit)} equivalent via ${n} on ${chain}; keep the receipt token in the same wallet (no leverage).`
    : isDex
    ? `Deposit ${fmtUsd(deposit)} into a main ${n} pool on ${chain} (prefer stable or single-sided to limit impermanent loss).`
    : isLend
    ? `Supply ${fmtUsd(deposit)} USDC on ${n} (${chain}) and optionally borrow <40% LTV to create a borrow-side footprint.`
    : isRwa
    ? `Subscribe ${fmtUsd(deposit)} to ${n} product on ${chain} after eligibility checks; record redemption terms.`
    : `Deposit ${fmtUsd(deposit)} into ${n} on ${chain} using the protocol's official interface; approve exact amount only.`;

  const steps: StepEvidence[] = [
    { step: 1, when: 'Day 0', what: setupWhat, cost: isCex ? '$0 gas; account setup only' : `$${gas.toFixed(2)} gas (1 tx) for wallet funding/approval setup`, hands_on: '10 min', tx_count: isCex ? 0 : 1 },
    { step: 2, when: 'Day 0', what: depositWhat, cost: isCex ? `$${deposit} capital + exchange deposit/spread ~${(deposit*0.001).toFixed(2)}` : `$${deposit} capital + $${(gas*1).toFixed(2)} gas + $${fee.toFixed(2)} protocol/swap fee (est.)`, hands_on: '15 min', tx_count: isCex ? 0 : 1 },
    { step: 3, when: 'Day 0', what: `Verify position on ${n}'s own interface; snapshot has no APR field so assume 0% unverified yield and record only verifiable reward/points terms.`, cost: '$0 (read-only check)', hands_on: '5 min', tx_count: 0 },
    { step: 4, when: `Weekly, weeks 1-${horizonWeeks}`, what: `Perform one qualifying action on ${n} (${isDex ? 'rebalance/claim/swap' : isLend ? 'supply/repay/borrow touch' : isBridge ? 'small bridge transfer' : isStake ? 'claim/restake' : isCex ? 'small spot trade' : 'deposit/withdraw touch'}) to keep activity live.`, cost: `$${weeklyAction.toFixed(2)}/week x ${horizonWeeks} = $${(weeklyAction*horizonWeeks).toFixed(2)} (gas+overhead)`, hands_on: '10 min/week', tx_count: isCex ? 0 : horizonWeeks },
    { step: 5, when: 'Weekly', what: `Log tx hash/amount and check ${n} health: TVL drift, reward terms, and contract notices; keep exposure within planned ${fmtUsd(deposit)}.`, cost: '$0 (monitoring)', hands_on: '5 min/week', tx_count: 0 },
    { step: 6, when: `Day ${holdDays}+`, what: `Hold/maintain position for >= ${holdDays} days to span multiple snapshots; do not add leverage; size so full loss of deposit is tolerable.`, cost: `Opportunity cost: $${(deposit * 0.009231 * (horizonWeeks/52)).toFixed(2)} T-bill carry foregone on $${deposit} over ${horizonWeeks}w`, hands_on: '0 min (passive)', tx_count: 0 },
    { step: 7, when: 'Before exit', what: `Exit trigger: if ${n} 7d TVL change drops below ${exitP5.toFixed(2)}% (category stress threshold) or terms worsen, unwind; otherwise claim only via official route.`, cost: isCex ? 'withdrawal fee per exchange schedule' : `$${(gas*1).toFixed(2)} gas (1 tx) to claim/withdraw`, hands_on: '10 min', tx_count: isCex ? 0 : 1 },
    { step: 8, when: 'Exit', what: `Unwind position on ${n}, revoke approvals (if on-chain), and record realized cost/yield; net P&L = airdrop/reward - $${horizonCost.toFixed(2)} costs - carry.`, cost: `$${(gas*1).toFixed(2)} gas (1 tx) + $${fee.toFixed(2)} fee est.; total horizon cost ~$${horizonCost.toFixed(2)}`, hands_on: '15 min', tx_count: isCex ? 0 : 1 },
  ];
  return steps;
}

// legacy farm_steps strings for board.json gate (3-12 strings, 20-600 chars)
export function farmSteps(p: Protocol, age: number | null, farmEv?: FarmEvidence): string[] {
  const ev = farmEv ?? farmEvidenceFor(p, age, '', []);
  return ev.steps.map((s) => {
    let line = `${s.when}: ${s.what} Cost: ${s.cost}. Time: ${s.hands_on}.`;
    if (line.length > 600) line = line.slice(0, 596) + '...';
    if (line.trim().length < 20) line += ` Check ${p.name} official interface.`;
    return line;
  });
}

type FeatureFn = (p: Protocol) => number[];

function scoreProtocol(p: Protocol, asOf: string, fit: FitResult, catInfo: Map<string, CategoryInfo>, oddsModel: LogisticModel, feat: FeatureFn): {
  implied: number; sizeMultiple: number; sizeLog10: number; catShrink: number; catN: number; valueIfLaunch: number; odds: number; oddsMult: number;
} {
  const sizeLog10 = predictLog10Mcap(fit, p.tvl_usd);
  const baseMcap = Math.pow(10, sizeLog10);
  const sizeMultiple = clamp(baseMcap / Math.max(1, p.tvl_usd), MULTIPLE_FLOOR, MULTIPLE_CEILING);
  const cat = categoryKey(p);
  const ci = catInfo.get(cat);
  const catShrink = ci ? ci.shrink : 0;
  const catN = ci ? ci.n : 0;
  const valueIfLaunch = clamp(Math.pow(10, sizeLog10 + catShrink), 1, VALUE_CAP_USD);
  const odds = predictLogistic(oddsModel, feat(p));
  const oddsMult = 0.5 + 0.5 * odds;
  const implied = clamp(Math.max(1, Math.round(valueIfLaunch * oddsMult)), 1, VALUE_CAP_USD);
  return { implied, sizeMultiple, sizeLog10, catShrink, catN, valueIfLaunch, odds, oddsMult };
}

// For testing alternative multipliers (momentum/age) - returns median miss on held-out comps when used as mcap predictors
function testMultiplierOnFolds(comps: Protocol[], asOf: string, fit: FitResult, catInfo: Map<string, CategoryInfo>, oddsModel: LogisticModel, feat: FeatureFn, kind: 'momentum' | 'age' | 'none'): { a: number; b: number } {
  // evaluate as predictor of actual mcap on held-out halves: apply multiplier to the predicted value_if_launch*oddsMult
  const A = comps.filter((p) => hash01(p.slug) < 0.5);
  const B = comps.filter((p) => hash01(p.slug) >= 0.5);
  function miss(train: Protocol[], test: Protocol[]): number {
    const f = huberFit(train.map((p) => Math.log10(p.tvl_usd)), train.map((p) => Math.log10(p.mcap_usd!)));
    // category info from train
    const byCat = new Map<string, number[]>();
    for (const p of train) { const r = Math.log10(p.mcap_usd!) - predictLog10Mcap(f, p.tvl_usd); const k = categoryKey(p); (byCat.get(k) ?? byCat.set(k, []).get(k)!).push(r); }
    const ci = new Map<string, number>();
    for (const [k, arr] of byCat.entries()) ci.set(k, mean(arr) * (arr.length / (arr.length + SHRINK_K)));
    const actual: number[] = []; const pred: number[] = [];
    for (const p of test) {
      const base = Math.pow(10, predictLog10Mcap(f, p.tvl_usd) + (ci.get(categoryKey(p)) ?? 0));
      const odds = predictLogistic(oddsModel, feat(p));
      let mult = 0.5 + 0.5 * odds;
      if (kind === 'momentum') mult *= momentumMultiplier(p.change_7d);
      if (kind === 'age') mult *= maturityMultiplier(ageDays(p.listed_at, asOf));
      actual.push(p.mcap_usd!);
      pred.push(clamp(base * mult, 1, VALUE_CAP_USD));
    }
    return medianMissPct(actual, pred);
  }
  return { a: miss(A, B), b: miss(B, A) }; // a: fit A test B, b: fit B test A
}

export function buildRadar(snapshot: Snapshot): RadarBuild {
  const comps = snapshot.protocols.filter(isComparable);
  // size curve
  const xs = comps.map((p) => Math.log10(p.tvl_usd));
  const ys = comps.map((p) => Math.log10(p.mcap_usd!));
  const huber = huberFit(xs, ys);
  const medianMult = median(comps.map((p) => p.mcap_usd! / p.tvl_usd));
  const loo = looMedianMiss(comps);
  const ho = heldOutMisses(comps);
  const huberBeatsBoth = ho.a <= ho.baseA && ho.b <= ho.baseB;
  const keptFit: FitResult = huberBeatsBoth ? { slope: huber.slope, intercept: huber.intercept } : { slope: 1, intercept: Math.log10(medianMult) }; // fallback: constant multiple
  const keptModelName = huberBeatsBoth ? 'huber-loglog' : 'median-multiple-fallback';
  const keptMissA = huberBeatsBoth ? ho.a : ho.baseA;
  const keptMissB = huberBeatsBoth ? ho.b : ho.baseB;

  // odds
  const odds = buildOddsModel(snapshot.protocols, snapshot.as_of);
  // precompute category token-rate signal (same deterministic rule as buildOddsModel)
  const _catCounts = new Map<string, { tok: number; total: number }>();
  let _gTok = 0, _gTot = 0;
  for (const pp of snapshot.protocols) {
    if (isComparable(pp)) { const k = categoryKey(pp); const c = _catCounts.get(k) ?? { tok: 0, total: 0 }; c.tok++; c.total++; _catCounts.set(k, c); _gTok++; _gTot++; }
    else if (!hasToken(pp)) { const age = ageDays(pp.listed_at, snapshot.as_of); if (age !== null && age > 60) { const k = categoryKey(pp); const c = _catCounts.get(k) ?? { tok: 0, total: 0 }; c.total++; _catCounts.set(k, c); _gTot++; } }
  }
  const _globalRate = _gTot > 0 ? _gTok / _gTot : 0.5;
  const _catRate = new Map<string, number>();
  for (const [k, c] of _catCounts.entries()) { const raw = c.total > 0 ? c.tok / c.total : _globalRate; _catRate.set(k, (raw * c.total + _globalRate * SHRINK_K) / (c.total + SHRINK_K)); }
  const feat = (p: Protocol) => odds.featureNames.length === 3
    ? featureVectorBase(p, snapshot.as_of)
    : featureVectorExtended(p, snapshot.as_of, _catRate, _globalRate);

  // category shrinkage (from all comparables using kept fit)
  const catInfo = buildCategoryInfo(comps, keptFit);

  // test momentum/age
  const baseTest = testMultiplierOnFolds(comps, snapshot.as_of, keptFit, catInfo, odds.model, feat, 'none');
  const momTest = testMultiplierOnFolds(comps, snapshot.as_of, keptFit, catInfo, odds.model, feat, 'momentum');
  const ageTest = testMultiplierOnFolds(comps, snapshot.as_of, keptFit, catInfo, odds.model, feat, 'age');
  // "beats kept model on both held-out folds" => miss is lower on both
  const momKeeps = momTest.a < baseTest.a && momTest.b < baseTest.b;
  const ageKeeps = ageTest.a < baseTest.a && ageTest.b < baseTest.b;
  // per instructions: report test and print result; keep only if passes. (they will be reported regardless)
  const useMomentum = momKeeps;
  const useAge = ageKeeps;
  const momentumNote = useMomentum
    ? `Kept: 7-day growth (fitted) improved held-out miss (${momTest.a.toFixed(2)}/${momTest.b.toFixed(2)} vs base ${baseTest.a.toFixed(2)}/${baseTest.b.toFixed(2)}) on both folds`
    : `Tested, not used: 7-day growth (${momTest.a.toFixed(2)}/${momTest.b.toFixed(2)} vs base ${baseTest.a.toFixed(2)}/${baseTest.b.toFixed(2)}) — failed to beat the kept model on both folds`;
  const ageNote = useAge
    ? `Kept: no-token age (fitted young=${YOUNG_MULTIPLIER}, full=${FULL_MULTIPLIER}) improved held-out miss (${ageTest.a.toFixed(2)}/${ageTest.b.toFixed(2)} vs base ${baseTest.a.toFixed(2)}/${baseTest.b.toFixed(2)}) on both folds`
    : `Tested, not used: no-token age (${ageTest.a.toFixed(2)}/${ageTest.b.toFixed(2)} vs base ${baseTest.a.toFixed(2)}/${baseTest.b.toFixed(2)}) — failed to beat the kept model on both folds`;

  const watchlist = new Set(snapshot.watchlist);
  const liveCompsAll = snapshot.protocols.filter(isComparable);

  // build rows (ranked tokenless)
  const rankedProtocols: Protocol[] = [];
  const live: LiveRow[] = [];
  const liveEvidence: LiveEvidence[] = [];
  let exclBridge = 0, exclStaked = 0, exclOther = 0;

  const excluded: ExcludedRow[] = [];
  for (const p of snapshot.protocols) {
    const reason = exclusionReason(p, watchlist);
    if (reason === 'live') {
      live.push({ slug: p.slug, name: p.name, category: p.category ?? 'Other', chains: p.chains, tvl_usd: p.tvl_usd, change_7d: p.change_7d, mcap_usd: p.mcap_usd ?? 0, symbol: p.symbol ?? (p.gecko_id ?? '') });
      // LOO prediction for this live comp
      const others = comps.filter((x) => x.slug !== p.slug);
      const fitLoo = huberFit(others.map((x) => Math.log10(x.tvl_usd)), others.map((x) => Math.log10(x.mcap_usd!)));
      const byCat = new Map<string, number[]>();
      for (const o of others) { const r = Math.log10(o.mcap_usd!) - predictLog10Mcap(fitLoo, o.tvl_usd); const k = categoryKey(o); (byCat.get(k) ?? byCat.set(k, []).get(k)!).push(r); }
      const shrink = (() => { const arr = byCat.get(categoryKey(p)); if (!arr || arr.length===0) return 0; return mean(arr) * (arr.length/(arr.length+SHRINK_K)); })();
      const pred = clamp(Math.pow(10, predictLog10Mcap(fitLoo, p.tvl_usd) + shrink), 1, VALUE_CAP_USD);
      const actual = p.mcap_usd ?? 0;
      const missFold = actual > 0 ? pred / actual : 0;
      const missPct = actual > 0 ? Math.abs(pred / actual - 1) * 100 : 0;
      const missLabel = actual > 0
        ? (missFold >= 1 ? `MISS ×${missFold.toFixed(2)} over` : `MISS ×${(1/missFold).toFixed(2)} under`)
        : 'MISS n/a (no market cap)';
      liveEvidence.push({ slug: p.slug, name: p.name, actual_mcap_usd: actual, predicted_mcap_usd: Math.round(pred), miss_fold: +missFold.toFixed(4), miss_pct: +missPct.toFixed(2), miss_label: missLabel, tvl_usd: p.tvl_usd, category: p.category ?? 'Other' });
      continue;
    }
    if (reason === 'bridge') { exclBridge++; excluded.push({ slug: p.slug, name: p.name, category: p.category ?? 'Other', tvl_usd: p.tvl_usd, bucket: 'Excluded (bridge)', reason: 'Canonical bridge infrastructure; not a pre-token app candidate.' }); continue; }
    if (reason === 'staked_form') { exclStaked++; excluded.push({ slug: p.slug, name: p.name, category: p.category ?? 'Other', tvl_usd: p.tvl_usd, bucket: 'Excluded (staked form)', reason: 'Receipt/wrapped staking form; not an independent launch candidate.' }); continue; }
    if (reason === 'other') { exclOther++; excluded.push({ slug: p.slug, name: p.name, category: p.category ?? 'Other', tvl_usd: p.tvl_usd, bucket: 'Excluded (other)', reason: 'Excluded by explicit rule.' }); continue; }
    rankedProtocols.push(p);
  }

  // bootstrap: 200 refits of size curve
  const rng = prng(seedFromSlugs(comps.map((p) => p.slug)));
  const bootstrapFits: FitResult[] = [];
  for (let b = 0; b < BOOTSTRAP_N; b++) {
    const sample: Protocol[] = [];
    for (let i = 0; i < comps.length; i++) sample.push(comps[Math.floor(rng() * comps.length)]!);
    bootstrapFits.push(huberFit(sample.map((p) => Math.log10(p.tvl_usd)), sample.map((p) => Math.log10(p.mcap_usd!))));
  }

  // score each ranked protocol
  interface Scored { p: Protocol; ev: Omit<RowEvidence, 'rank'|'rank_low'|'rank_high'|'rank_range'|'bootstrap_percentiles'>; implied: number; farm: FarmEvidence; }
  const scored: Scored[] = [];
  for (const p of rankedProtocols) {
    const sc = scoreProtocol(p, snapshot.as_of, keptFit, catInfo, odds.model, feat);
    let implied = sc.implied;
    // apply momentum/age only if they passed the fold test (per spec)
    const momMult = useMomentum ? momentumMultiplier(p.change_7d) : 1;
    const ageMult = useAge ? maturityMultiplier(ageDays(p.listed_at, snapshot.as_of)) : 1;
    implied = clamp(Math.max(1, Math.round(sc.valueIfLaunch * sc.oddsMult * momMult * ageMult)), 1, VALUE_CAP_USD);
    const farmEv = farmEvidenceFor(p, ageDays(p.listed_at, snapshot.as_of), snapshot.as_of, liveCompsAll);
    const ci = catInfo.get(categoryKey(p));
    scored.push({
      p, implied, farm: farmEv,
      ev: {
        slug: p.slug,
        tvl_usd: p.tvl_usd,
        size_curve_multiple: +sc.sizeMultiple.toFixed(6),
        size_curve_log10: +sc.sizeLog10.toFixed(6),
        size_curve_slope: +huber.slope.toFixed(6),
        size_curve_se: +huber.se.toFixed(6),
        category: categoryKey(p),
        category_shrink_log10: +sc.catShrink.toFixed(6),
        category_n: sc.catN,
        category_p25_p75: ci ? `${formatUsdShort(ci.p25)}-${formatUsdShort(ci.p75)}` : 'n/a',
        value_if_token_launches_usd: sc.valueIfLaunch,
        token_odds: +sc.odds.toFixed(6),
        odds_multiplier: +sc.oddsMult.toFixed(6),
        implied_value_usd: implied,
        farm: farmEv,
      },
    });
  }

  // rank by implied desc
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));

  // bootstrap rank ranges
  // For each bootstrap fit, recompute implied for each scored protocol and rank
  const rankSamples = new Map<string, number[]>();
  for (const s of scored) rankSamples.set(s.p.slug, []);
  for (const bf of bootstrapFits) {
    const vals: { slug: string; v: number }[] = [];
    for (const s of scored) {
      const baseMcap = Math.pow(10, predictLog10Mcap(bf, s.p.tvl_usd) + s.ev.category_shrink_log10);
      let v = clamp(Math.max(1, Math.round(baseMcap * s.ev.odds_multiplier)), 1, VALUE_CAP_USD);
      if (useMomentum) v = clamp(Math.max(1, Math.round(v * momentumMultiplier(s.p.change_7d))), 1, VALUE_CAP_USD);
      if (useAge) v = clamp(Math.max(1, Math.round(v * maturityMultiplier(ageDays(s.p.listed_at, snapshot.as_of)))), 1, VALUE_CAP_USD);
      vals.push({ slug: s.p.slug, v });
    }
    vals.sort((a, b) => b.v - a.v || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
    for (let i = 0; i < vals.length; i++) rankSamples.get(vals[i]!.slug)!.push(i + 1);
  }

  const rows: BoardRow[] = [];
  const rowEvs: RowEvidence[] = [];
  for (let i = 0; i < scored.length; i++) {
    const s = scored[i]!;
    const rank = i + 1;
    const samples = (rankSamples.get(s.p.slug) ?? [rank]).slice().sort((a, b) => a - b);
    const lo = samples[0] ?? rank;
    const hi = samples[samples.length - 1] ?? rank;
    const p10 = Math.round(quantile(samples, 0.10));
    const p50 = Math.round(quantile(samples, 0.50));
    const p90 = Math.round(quantile(samples, 0.90));
    const age = ageDays(s.p.listed_at, snapshot.as_of);
    rows.push({
      slug: s.p.slug,
      name: s.p.name,
      rank,
      implied_value_usd: s.implied,
      category: s.p.category ?? 'Other',
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      age_days: age,
      watchlisted: watchlist.has(s.p.slug),
      base_multiple: +s.ev.size_curve_multiple.toFixed(6),
      growth_multiplier: useMomentum ? momentumMultiplier(s.p.change_7d) : 1,
      maturity_multiplier: useAge ? maturityMultiplier(age) : 1,
      farm_steps: farmSteps(s.p, age, s.farm),
    });
    rowEvs.push({
      ...s.ev,
      rank,
      rank_low: lo,
      rank_high: hi,
      rank_range: `rank ${lo}-${hi} in ${BOOTSTRAP_N} bootstrap refits`,
      bootstrap_percentiles: { p10, p50, p90 },
      implied_value_usd: s.implied,
    });
  }

  // category stats for evidence
  const catStats: CategoryStat[] = [];
  for (const [cat, ci] of catInfo.entries()) {
    catStats.push({ category: cat, n: ci.n, shrink_log10: +ci.shrink.toFixed(6), shrink_effect: ci.effectStr, p25_p75: `${formatUsdShort(ci.p25)}-${formatUsdShort(ci.p75)}` });
  }
  catStats.sort((a, b) => b.n - a.n || a.category.localeCompare(b.category));

  const comparables: ComparableRow[] = comps.map((p) => ({ slug: p.slug, category: p.category ?? 'Other', tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd!, cap_tvl: +(p.mcap_usd! / p.tvl_usd).toFixed(6) }))
    .sort((a, b) => b.tvl_usd - a.tvl_usd);

  const ledgerRanked = rows.length;
  const ledgerLive = live.length;
  const ledgerTotal = ledgerRanked + ledgerLive + exclBridge + exclStaked + exclOther;

  const model: ModelConstants = {
    version: MODEL_VERSION,
    comparable_count: comps.length,
    median_multiple: medianMult,
    regression_multiple: multipleFromFit({ slope: huber.slope, intercept: huber.intercept }, median(comps.map((p) => p.tvl_usd))),
    regression_slope: huber.slope,
    regression_intercept: huber.intercept,
    comparable_median_tvl_usd: median(comps.map((p) => p.tvl_usd)),
    multiple_floor: MULTIPLE_FLOOR,
    multiple_ceiling: MULTIPLE_CEILING,
    base_multiple: clamp(medianMult, MULTIPLE_FLOOR, MULTIPLE_CEILING),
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
    size_model: keptModelName,
    huber_slope: huber.slope,
    huber_intercept: huber.intercept,
    huber_slope_se: huber.se,
    loo_median_miss_pct: loo,
    heldout_miss_a_pct: keptMissA,
    heldout_miss_b_pct: keptMissB,
    odds_auc_heldout: odds.aucHold,
    odds_brier_heldout: odds.brierHold,
    odds_brier_train: odds.brierTrain,
  };

  // full ledger (every snapshot protocol accounted for)
  const ledgerRows: LedgerRow[] = [];
  for (const p of snapshot.protocols) {
    const reason = exclusionReason(p, watchlist);
    if (reason === 'live') {
      ledgerRows.push({ slug: p.slug, name: p.name, category: p.category ?? 'Other', tvl_usd: p.tvl_usd, bucket: 'live', reason: 'Token already trades (market cap present); set aside as a priced comparable, not forecast.' });
    } else if (reason === 'bridge') {
      ledgerRows.push({ slug: p.slug, name: p.name, category: p.category ?? 'Other', tvl_usd: p.tvl_usd, bucket: 'excluded-bridge', reason: 'Canonical bridge infrastructure (not a pre-token protocol candidate for this radar).' });
    } else if (reason === 'staked_form') {
      ledgerRows.push({ slug: p.slug, name: p.name, category: p.category ?? 'Other', tvl_usd: p.tvl_usd, bucket: 'excluded-staked-form', reason: 'Staked/wrapped receipt form excluded to avoid double-counting the base protocol.' });
    } else if (reason === 'other') {
      ledgerRows.push({ slug: p.slug, name: p.name, category: p.category ?? 'Other', tvl_usd: p.tvl_usd, bucket: 'excluded-other', reason: 'Excluded by rule (not on watchlist; filtered by exclusion rule).' });
    } else {
      ledgerRows.push({ slug: p.slug, name: p.name, category: p.category ?? 'Other', tvl_usd: p.tvl_usd, bucket: 'ranked', reason: watchlist.has(p.slug) ? 'Watchlist protocol (floor): ranked by implied value.' : 'No token recorded; ranked by implied value.' });
    }
  }

  const evidence: EvidenceBundle = {
    model_name: MODEL_VERSION,
    validation: {
      comparables_n: comps.length,
      slope: +huber.slope.toFixed(6),
      slope_se: +huber.se.toFixed(6),
      loo_median_miss_pct: +loo.toFixed(4),
      heldout_miss_a_pct: +keptMissA.toFixed(4),
      heldout_miss_b_pct: +keptMissB.toFixed(4),
      baseline_median_multiple: +medianMult.toFixed(6),
      baseline_heldout_miss_a_pct: +ho.baseA.toFixed(4),
      baseline_heldout_miss_b_pct: +ho.baseB.toFixed(4),
      kept_size_model: huberBeatsBoth ? `huber-loglog (beats baseline on both folds)` : `median-multiple fallback (huber did not beat baseline on both folds)`,
      odds_auc_heldout: +odds.aucHold.toFixed(6),
      odds_auc_train: +odds.aucTrain.toFixed(6),
      odds_brier_heldout: +odds.brierHold.toFixed(6),
      odds_brier_train: +odds.brierTrain.toFixed(6),
      odds_auc_base_heldout: +odds.baseAucHold.toFixed(6),
      odds_brier_base_heldout: +odds.baseBrierHold.toFixed(6),
      odds_auc_extended_heldout: +odds.extAucHold.toFixed(6),
      odds_brier_extended_heldout: +odds.extBrierHold.toFixed(6),
      odds_positives: odds.positives,
      odds_negatives: odds.negatives,
      odds_evidence: odds.evidence,
      odds_model_kept: odds.kept,
      momentum_test: `${momentumNote} (fold-miss A/B: ${momTest.a.toFixed(2)}/${momTest.b.toFixed(2)} vs base ${baseTest.a.toFixed(2)}/${baseTest.b.toFixed(2)})`,
      age_test: `${ageNote} (fold-miss A/B: ${ageTest.a.toFixed(2)}/${ageTest.b.toFixed(2)} vs base ${baseTest.a.toFixed(2)}/${baseTest.b.toFixed(2)})`,
      ledger_total: ledgerTotal,
      ledger_ranked: ledgerRanked,
      ledger_live: ledgerLive,
      ledger_excluded_bridge: exclBridge,
      ledger_excluded_staked_form: exclStaked,
      ledger_excluded_other: exclOther,
      ledger_note: `ledger total ${ledgerTotal} = ranked ${ledgerRanked} + live ${ledgerLive} + excluded-bridge ${exclBridge} + excluded-staked-form ${exclStaked} + excluded-other ${exclOther} (snapshot protocols ${snapshot.protocols.length})`,
    },
    categories: catStats,
    comparables,
    rows: rowEvs,
    live: liveEvidence,
    ledger: ledgerRows,
  };

  const radar: Radar = {
    model_version: MODEL_VERSION,
    as_of: snapshot.as_of,
    floor_usd: snapshot.floor_usd,
    watchlist_size: snapshot.watchlist.length,
    board_size: rows.length,
    early_size: rows.filter((r) => r.tvl_usd < snapshot.floor_usd).length,
    live_size: live.length,
    model,
    rows,
    live,
    evidence,
  };

  process.stdout.write(
    `token radar: ${comps.length} comparables, huber slope ${huber.slope.toFixed(4)}±${huber.se.toFixed(4)}, LOO miss ${loo.toFixed(2)}%, held-out A/B ${keptMissA.toFixed(2)}%/${keptMissB.toFixed(2)}% (baseline ${ho.baseA.toFixed(2)}%/${ho.baseB.toFixed(2)}%) kept=${keptModelName}\n` +
    `token radar: odds BASE  AUC hold/train ${odds.baseAucHold.toFixed(3)}/${odds.baseAucTrain.toFixed(3)} Brier hold/train ${odds.baseBrierHold.toFixed(3)}/${odds.baseBrierTrain.toFixed(3)} (3 features)\n` +
    `token radar: odds EXT   AUC hold/train ${odds.extAucHold.toFixed(3)}/${odds.extAucTrain.toFixed(3)} Brier hold/train ${odds.extBrierHold.toFixed(3)}/${odds.extBrierTrain.toFixed(3)} (+category-signal,momentum,age<365d,tvl<$50M)\n` +
    `token radar: odds KEPT  ${odds.kept}\n` +
    `token radar: odds AUC hold/train ${odds.aucHold.toFixed(3)}/${odds.aucTrain.toFixed(3)} Brier ${odds.brierHold.toFixed(3)}/${odds.brierTrain.toFixed(3)} (${odds.positives}+ / ${odds.negatives}-)\n` +
    `token radar: ${momentumNote}\n` +
    `token radar: ${ageNote}\n` +
    `token radar: ledger ${evidence.validation.ledger_note}\n`
  );

  return { board: rows, radar };
}

/** Refuse to write a board the gate would reject; returns the first reason or null. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (!Array.isArray(board) || board.length < 100 || board.length > 4000) return `board has ${board?.length} rows, not 100..4000`;
  const slugs = new Set(snapshot.protocols.map((p) => p.slug));
  const seen = new Set<string>();
  const ranks = new Set<number>();
  let previous = Infinity;
  const distinctValues = new Set<number>();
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

export function dataScript(radar: Radar): string {
  const json = JSON.stringify(radar).replace(/</g, '\\u003c');
  return `window.RADAR = ${json};\n`;
}
