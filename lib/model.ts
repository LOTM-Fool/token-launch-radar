// Token launch radar — peer-median value model.
//
// Idea in one line: a protocol that records no token is worth what the
// market already pays, per dollar of TVL, for live-token protocols doing
// the same kind of work. So each category gets its own multiple from its
// own live peers, and every pre-token row is priced with that multiple,
// then nudged by its recent TVL growth and by how long it has run.
//
// No protocol name is ever looked up. One function prices every row from
// the snapshot's own numbers: tvl_usd, change_7d, listed_at, mcap_usd
// and category. A protocol the snapshot says has no token is described
// as "records no token" — the record is not proof it has none.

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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

export interface PeerEntry {
  category: string;
  peer_multiple: number;
  peers: number;
  fallback: boolean;
}

export interface RowModel {
  peer_multiple: number;
  growth_mult: number;
  maturity_mult: number;
  age_days: number | null;
  base_value_usd: number;
}

export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  model: RowModel;
  farm_steps: string[];
}

export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  change_7d: number | null;
}

export interface ExcludedRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  model: RowModel;
  reason: string;
}

export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  watchlist: string[];
  watchlist_size: number;
  board_size: number;
  live_size: number;
  excluded_size: number;
  peers: PeerEntry[];
  rows: BoardRow[];
  live: LiveRow[];
  excluded: ExcludedRow[];
}

export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SnapshotError";
  }
}

export const MODEL_VERSION = "peer-median-1";

/**
 * Categories that are not a farmable token launch, so they never enter
 * the ranked board — the same exclusion the house's watchlist rule uses.
 * A centralised exchange, a bridge, or a liquid-staking / restaking
 * receipt is not a new token a farmer can position for: a CEX already
 * trades elsewhere, a bridge moves value between chains, and a staking
 * receipt is a wrapped or staked product of an asset that already
 * trades. Their implied values are still priced with the same formula
 * and shown separately, as reference only, so the number is honest
 * without letting a $10B exchange top a launch ranking.
 */
export const NON_FARMABLE_CATEGORIES: readonly string[] = [
  "CEX",
  "Bridge",
  "Canonical Bridge",
  "Liquid Staking",
  "Liquid Restaking",
  "Restaked BTC",
];

/** True when the category is one of the non-farmable launch categories. */
export function isNonFarmableCategory(category: string | null): boolean {
  return category !== null && NON_FARMABLE_CATEGORIES.includes(category);
}

/** One line saying why a protocol in this category is not ranked. */
export function exclusionReason(category: string | null): string {
  switch (category) {
    case "CEX":
      return "Centralised exchange: its token, if any, is not a new on-chain launch to farm.";
    case "Bridge":
    case "Canonical Bridge":
      return "Bridge: it moves value between chains rather than launching a farmable token.";
    case "Liquid Staking":
      return "Liquid-staking receipt: a staked product of an asset that already trades.";
    case "Liquid Restaking":
      return "Liquid-restaking receipt: a restaked product of an asset that already trades.";
    case "Restaked BTC":
      return "Restaked BTC receipt: a wrapped/restaked product of BTC, which already trades.";
    default:
      return "Not a farmable token launch.";
  }
}
const DAY_MS = 86_400_000;
const MATURITY_DAYS = 1095;

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

/** Middle value of a sorted list (average of the two middles when even). */
export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid]!;
  return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** Whole days from listed_at up to as_of, or null when either date is missing. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const end = Date.parse(`${asOf}T00:00:00Z`);
  const start = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(end) || !Number.isFinite(start)) return null;
  return Math.max(0, Math.floor((end - start) / DAY_MS));
}

/**
 * Peer multiples: for each category, the median mcap/tvl of the protocols
 * in that category whose token already trades. A category with fewer than
 * three live peers borrows the median across every live protocol instead,
 * so a thin category never gets a multiple from one or two outliers.
 * Every multiple is clamped to [0.05, 5].
 */
export function peerMultiples(protocols: SnapshotProtocol[]): { byCategory: Map<string, number>; global: number; table: PeerEntry[] } {
  const live = protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const global = clamp(median(live.map((p) => p.mcap_usd! / p.tvl_usd)), 0.05, 5);
  const byCategory = new Map<string, number>();
  const table: PeerEntry[] = [];
  const cats = [...new Set(protocols.map((p) => p.category ?? "Uncategorised"))].sort();
  for (const cat of cats) {
    const peers = live.filter((p) => (p.category ?? "Uncategorised") === cat);
    if (peers.length >= 3) {
      const m = clamp(median(peers.map((p) => p.mcap_usd! / p.tvl_usd)), 0.05, 5);
      byCategory.set(cat, m);
      table.push({ category: cat, peer_multiple: round4(m), peers: peers.length, fallback: false });
    } else {
      byCategory.set(cat, global);
      table.push({ category: cat, peer_multiple: round4(global), peers: peers.length, fallback: true });
    }
  }
  return { byCategory, global, table };
}

/** Growth nudge: +7d TVL change, clamped to [-50, +100]%, worth half its size. */
export function growthMultiplier(change7d: number | null): number {
  const pct = change7d === null ? 0 : clamp(change7d, -50, 100);
  return 1 + (pct / 100) * 0.5;
}

/** Maturity nudge: ramps 0.8 at listing day to 1.3 at three years; unknown age is 1.0. */
export function maturityMultiplier(age: number | null): number {
  if (age === null) return 1;
  return 0.8 + (Math.min(age, MATURITY_DAYS) / MATURITY_DAYS) * 0.5;
}

/** One protocol's implied value plus the breakdown the detail view shows. */
export function priceProtocol(p: SnapshotProtocol, asOf: string, peerMultiple: number): { implied: number; model: RowModel } {
  const age = ageDays(asOf, p.listed_at);
  const growthMult = growthMultiplier(p.change_7d);
  const maturityMult = maturityMultiplier(age);
  const base = p.tvl_usd * peerMultiple;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult));
  return {
    implied,
    model: {
      peer_multiple: round4(peerMultiple),
      growth_mult: round4(growthMult),
      maturity_mult: round4(maturityMult),
      age_days: age,
      base_value_usd: Math.round(base),
    },
  };
}

/** A protocol records no token when the snapshot carries no market cap for it. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null;
}

function capitalFor(tvl: number): number {
  if (tvl >= 1_000_000_000) return 250;
  if (tvl >= 250_000_000) return 150;
  if (tvl >= 50_000_000) return 100;
  return 50;
}

function gasNote(chain: string): string {
  const c = chain.toLowerCase();
  if (c.includes("solana")) return "sekitar $0.05";
  if (c.includes("ethereum")) return "sekitar $8";
  if (c.includes("base") || c.includes("arbitrum") || c.includes("optimism")) return "sekitar $1";
  if (c.includes("polygon") || c.includes("bnb") || c.includes("bsc")) return "sekitar $0.30";
  if (c.includes("avalanche")) return "sekitar $1";
  return "sekitar $2";
}

function holdDays(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

function familyOf(category: string | null): string {
  const c = (category ?? "").toLowerCase();
  if (c.includes("lend") || c.includes("cdp") || c.includes("collateral")) return "lending";
  if (c.includes("dex") || c.includes("yield")) return "liquidity";
  if (c.includes("bridge")) return "bridge";
  if (c.includes("staking") || c.includes("restak")) return "staking";
  if (c.includes("derivative") || c.includes("perpetual") || c.includes("options")) return "derivatives";
  if (c.includes("rwa")) return "rwa";
  if (c.includes("stable")) return "stable";
  if (c.includes("prediction")) return "prediction";
  return "general";
}

function mainAction(family: string, name: string, chain: string, capital: number): string {
  switch (family) {
    case "lending":
      return `Supply $${capital} of USDC to ${name} on ${chain}, then borrow a small amount against it so both sides of the position are active.`;
    case "liquidity":
      return `Provide $${capital} of liquidity to the main pool of ${name} on ${chain}, split evenly between the two pool assets, and keep the position open.`;
    case "bridge":
      return `Bridge $${capital} of USDC into ${chain} through ${name}, then use the bridged funds inside the destination app instead of bridging straight back.`;
    case "staking":
      return `Stake $${capital} of the chain asset through ${name} on ${chain} and keep the staking receipt token in the same wallet.`;
    case "derivatives":
      return `Deposit $${capital} of USDC as margin on ${name} on ${chain} and open one small hedged position, then close it after a few days.`;
    case "rwa":
      return `Mint $${capital} of the yield-bearing asset offered by ${name} on ${chain} and hold it in the farming wallet.`;
    case "stable":
      return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain} and keep it parked in the protocol.`;
    case "prediction":
      return `Fund the wallet with $${capital} and place one small market position on ${name}, then settle or close it before expiry.`;
    default:
      return `Deposit $${capital} of USDC into the main feature of ${name} on ${chain} and keep the position open so usage is recorded.`;
  }
}

function weeklyAction(family: string, name: string): string {
  switch (family) {
    case "lending": return `Once a week, add or repay a small amount on ${name} so the position shows fresh activity in each weekly window.`;
    case "liquidity": return `Once a week, check the pool on ${name} and rebalance or claim fees if the range has drifted out.`;
    case "bridge": return `Once a week, bridge a small amount through ${name} in either direction so the wallet keeps a regular bridging history.`;
    case "staking": return `Once a week, check the staking rewards on ${name} and restake them instead of withdrawing.`;
    case "derivatives": return `Once a week, open and close one small position on ${name} to keep trading activity steady.`;
    default: return `Once a week, do one real action on ${name} — a deposit, a swap or a vote — so the wallet stays active.`;
  }
}

/**
 * Farm plan from category, chain, TVL and age only. Six steps: set up,
 * the family's main action, a weekly repeat, the hold, a risk check and
 * the claim/log step. Costs name a dollar capital and an approximate gas
 * figure per chain; durations name days or weeks.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = p.chains.length > 0 ? p.chains[0]! : "its main chain";
  const capital = capitalFor(p.tvl_usd);
  const gas = gasNote(chain);
  const hold = holdDays(age);
  const family = familyOf(p.category);
  const steps = [
    `Set up a fresh wallet holding only the funds you plan to farm, write its seed phrase on paper, and fund it with $${capital} plus gas money. Cost: ${gas} per transaction. Time: 10 minutes.`,
    `${mainAction(family, p.name, chain, capital)} Cost: $${capital} of capital plus ${gas} of gas. Time: 20 minutes to set up.`,
    `${weeklyAction(family, p.name)} Cost: ${gas} of gas each week. Time: 10 minutes a week.`,
    `Hold the position for at least ${hold} days without withdrawing everything, so the activity spans more than one snapshot window. Cost: the $${capital} stays locked in the position. Time: ${hold} days.`,
    `Check the risk before adding more: read ${p.name}'s own docs, confirm the contract address from its official page, and never approve an unlimited spend. Cost: nothing but the check. Time: 15 minutes.`,
    `Before withdrawing, open ${p.name}'s own points or rewards page from its official site, claim only there, and log the wallet, dates and transactions. Cost: ${gas} of gas to claim. Time: 15 minutes.`,
  ];
  return steps.map((s) => (s.length > 600 ? `${s.slice(0, 597)}...` : s));
}

/** Every pre-token protocol, priced with the same formula, best first. */
function pricedPreToken(snapshot: Snapshot): { p: SnapshotProtocol; implied: number; model: RowModel }[] {
  const { byCategory } = peerMultiples(snapshot.protocols);
  return snapshot.protocols
    .filter(isPreToken)
    .map((p) => {
      const multiple = byCategory.get(p.category ?? "Uncategorised") ?? 0.25;
      const { implied, model } = priceProtocol(p, snapshot.as_of, multiple);
      return { p, implied, model };
    })
    .sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
}

/**
 * Every farmable pre-token protocol, ranked by implied value.
 * Protocols in a non-farmable category are priced too, but they are
 * not ranked here — see buildExcluded.
 */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  return pricedPreToken(snapshot)
    .filter((s) => !isNonFarmableCategory(s.p.category))
    .map((s, i) => ({
      rank: i + 1,
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      listed_at: s.p.listed_at,
      age_days: s.model.age_days,
      implied_value_usd: s.implied,
      model: s.model,
      farm_steps: farmSteps(s.p, s.model.age_days),
    }));
}

/**
 * Pre-token protocols in a non-farmable category, priced with the same
 * formula and sorted by implied value, but never ranked: reference
 * only, with the reason each one is kept off the board. No farm plan
 * is written for them, because there is no farmable launch to plan.
 */
export function buildExcluded(snapshot: Snapshot): ExcludedRow[] {
  return pricedPreToken(snapshot)
    .filter((s) => isNonFarmableCategory(s.p.category))
    .map((s) => ({
      slug: s.p.slug,
      name: s.p.name,
      category: s.p.category,
      chains: s.p.chains,
      tvl_usd: s.p.tvl_usd,
      change_7d: s.p.change_7d,
      listed_at: s.p.listed_at,
      age_days: s.model.age_days,
      implied_value_usd: s.implied,
      model: s.model,
      reason: exclusionReason(s.p.category),
    }));
}

/** Live-token protocols by market cap, kept apart from the ranking. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => p.mcap_usd !== null && p.mcap_usd > 0)
    .sort((a, b) => b.mcap_usd! - a.mcap_usd! || b.tvl_usd - a.tvl_usd)
    .slice(0, 60)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd!,
      change_7d: p.change_7d,
    }));
}

/** Everything the dashboard renders, from one snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData; excluded: ExcludedRow[] } {
  const board = buildBoard(snapshot);
  const live = liveRows(snapshot);
  const excluded = buildExcluded(snapshot);
  const { table } = peerMultiples(snapshot.protocols);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    watchlist: [...snapshot.watchlist].sort(),
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    live_size: live.length,
    excluded_size: excluded.length,
    peers: table,
    rows: board,
    live,
    excluded,
  };
  return { board, radar, excluded };
}

/** Parse and check the snapshot's shape before scoring it. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError("snapshot.json is not JSON");
  }
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new SnapshotError("snapshot.json is not a JSON object");
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError("snapshot.json has no as_of date");
  if (typeof o.source !== "string") throw new SnapshotError("snapshot.json has no source");
  if (typeof o.floor_usd !== "number" || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError("snapshot.json has no floor_usd");
  if (!Array.isArray(o.protocols)) throw new SnapshotError("snapshot.json has no protocols array");
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== "string")) throw new SnapshotError("snapshot.json has no watchlist of slugs");
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== "object" || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== "string" || typeof p.name !== "string" || typeof p.tvl_usd !== "number" || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === "string" ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === "string") : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === "number" && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === "number" && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === "string" ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === "string" ? p.gecko_id : null,
      symbol: typeof p.symbol === "string" ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** First reason this board would fail the gate, or null when it is clean. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(", ")}`;
  const stray = board.find((r) => isNonFarmableCategory(r.category));
  if (stray !== undefined) return `board ranks ${stray.slug}, a ${stray.category} protocol that is not a farmable launch`;
  if (board.length < 100 || board.length > 4000) return `board has ${board.length} rows`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) return "all rows share one implied value";
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const s of r.farm_steps) {
      const t = s.trim();
      if (t.length < 20 || t.length > 600) return `${r.slug} has a farm step of ${t.length} characters`;
    }
  }
  return null;
}

/** The dashboard's dataset as one script tag's contents: window.RADAR. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
