import { PORTALS, type PortalFunction } from "./portals.ts";

export interface Report {
  portal: string;
  fn: PortalFunction;
  ok: boolean;
  at: number; // unix ms
  /** Hashed anonymous operator id. Never a raw IP / phone / account id. */
  voter?: string;
}

export type Verdict = "working" | "mixed" | "down" | "no-data";
export type Confidence = "none" | "low" | "medium" | "high";

export interface FunctionStatus {
  fn: PortalFunction;
  /** Distinct operators (after de-duplication), not raw taps. */
  ok: number;
  fail: number;
  operators: number;
  /** Share of operators agreeing with the majority, 0-100. */
  agreement: number;
  confidence: Confidence;
  /** True only when enough distinct operators agree — one wrong report
   *  can never confirm a portal as down or working. */
  confirmed: boolean;
  verdict: Verdict;
  lastReportAt: number | null;
}

export interface PortalStatus {
  portal: string;
  name: string;
  nameBn: string;
  url: string;
  category: string;
  verdict: Verdict;
  confirmed: boolean;
  confidence: Confidence;
  /** Distinct operators who reported on this portal in the window. */
  operators: number;
  reports30m: number; // kept for API compatibility (= reports in window)
  functions: FunctionStatus[];
  lastReportAt: number | null;
}

/** Reports older than this are expired and ignored completely. */
export const WINDOW_MS = 45 * 60 * 1000;
/** A report's weight halves every 15 minutes, so fresh reports outvote stale ones. */
export const HALF_LIFE_MS = 15 * 60 * 1000;
/** Distinct operators needed before a verdict is called "confirmed". */
export const MIN_OPERATORS_TO_CONFIRM = 3;

export function reportWeight(at: number, now: number): number {
  const age = Math.max(0, now - at);
  return Math.pow(0.5, age / HALF_LIFE_MS);
}

/**
 * One operator, one vote per portal function: only their latest report
 * counts, so tapping "চলছে না" 50 times still counts once, and tapping
 * the other button corrects their own earlier (possibly wrong) report.
 */
export function dedupeReports(reports: Report[]): Report[] {
  const latest = new Map<string, Report>();
  reports.forEach((r, i) => {
    const key = r.voter ? `${r.portal}|${r.fn}|${r.voter}` : `${r.portal}|${r.fn}|anon-${i}`;
    const prev = latest.get(key);
    if (!prev || r.at >= prev.at) latest.set(key, r);
  });
  return [...latest.values()];
}

function confidenceFor(operators: number, agreement: number): Confidence {
  if (operators === 0) return "none";
  if (operators >= 10 && agreement >= 75) return "high";
  if (operators >= 5 || (operators >= MIN_OPERATORS_TO_CONFIRM && agreement >= 80)) return "medium";
  return "low";
}

function statusFor(fn: PortalFunction, rows: Report[], now: number): FunctionStatus {
  const okRows = rows.filter((r) => r.ok);
  const failRows = rows.filter((r) => !r.ok);
  const ok = okRows.length;
  const fail = failRows.length;
  const operators = ok + fail;
  const lastReportAt = operators ? Math.max(...rows.map((r) => r.at)) : null;
  if (operators === 0) {
    return { fn, ok, fail, operators, agreement: 0, confidence: "none", confirmed: false, verdict: "no-data", lastReportAt };
  }
  // Majority is decided by recency-weighted votes, counts stay human-readable.
  const wOk = okRows.reduce((s, r) => s + reportWeight(r.at, now), 0);
  const wFail = failRows.reduce((s, r) => s + reportWeight(r.at, now), 0);
  const failRatio = wFail / (wOk + wFail);
  const agreement = Math.round((Math.max(ok, fail) / operators) * 100);
  let verdict: Verdict;
  if (failRatio >= 0.6) verdict = "down";
  else if (failRatio >= 0.3) verdict = "mixed";
  else verdict = "working";
  const confirmed =
    operators >= MIN_OPERATORS_TO_CONFIRM && (verdict === "mixed" ? operators >= 5 : agreement >= 60);
  return {
    fn, ok, fail, operators, agreement,
    confidence: confidenceFor(operators, agreement),
    confirmed, verdict, lastReportAt,
  };
}

const RANK: Record<Verdict, number> = { down: 3, mixed: 2, working: 1, "no-data": 0 };

export function summarize(reports: Report[], now: number): PortalStatus[] {
  const recent = dedupeReports(
    reports.filter((r) => now - r.at <= WINDOW_MS && r.at <= now),
  );
  return PORTALS.map((portal) => {
    const mine = recent.filter((r) => r.portal === portal.id);
    // Only functions this portal actually has (no payment on a free scholarship).
    const functions = portal.functions.map((fn) => statusFor(fn, mine.filter((r) => r.fn === fn), now));
    const worst = functions.reduce((acc, f) => (RANK[f.verdict] > RANK[acc.verdict] ? f : acc), functions[0]);
    const operators = new Set(mine.map((r, i) => r.voter ?? `anon-${i}`)).size;
    return {
      portal: portal.id,
      name: portal.name,
      nameBn: portal.nameBn,
      url: portal.url,
      category: portal.category,
      verdict: mine.length === 0 ? "no-data" : worst.verdict,
      confirmed: mine.length > 0 && worst.confirmed,
      confidence: mine.length === 0 ? "none" : worst.confidence,
      operators,
      reports30m: mine.length,
      functions,
      lastReportAt: mine.length ? Math.max(...mine.map((r) => r.at)) : null,
    };
  });
}

/**
 * Anti-spam guard, checked before saving a report.
 * - Same operator repeating the same answer within 5 minutes: duplicate.
 * - More than 30 reports from one operator in 10 minutes: rate-limited.
 * Changing one's mind (opposite answer) is always allowed — it corrects
 * a wrong report instead of adding a second vote.
 */
export function checkReport(
  recentByVoter: Report[],
  next: Report,
  now: number,
): { allowed: boolean; reason?: "duplicate" | "rate-limited" } {
  const last10m = recentByVoter.filter((r) => now - r.at <= 10 * 60 * 1000);
  if (last10m.length >= 30) return { allowed: false, reason: "rate-limited" };
  const same = recentByVoter
    .filter((r) => r.portal === next.portal && r.fn === next.fn)
    .sort((a, b) => b.at - a.at)[0];
  if (same && same.ok === next.ok && now - same.at <= 5 * 60 * 1000) {
    return { allowed: false, reason: "duplicate" };
  }
  return { allowed: true };
}

/** Hour of day (IST) with the highest ok-ratio, from all reports given. */
export function bestHourIst(reports: Report[]): { hour: number; okRatio: number; total: number } | null {
  const buckets = new Map<number, { ok: number; total: number }>();
  for (const r of dedupeReports(reports)) {
    const hour = new Date(r.at + 5.5 * 3600 * 1000).getUTCHours();
    const b = buckets.get(hour) ?? { ok: 0, total: 0 };
    b.total += 1;
    if (r.ok) b.ok += 1;
    buckets.set(hour, b);
  }
  let best: { hour: number; okRatio: number; total: number } | null = null;
  for (const [hour, b] of buckets) {
    if (b.total < 5) continue; // too little data to claim a best hour
    const okRatio = b.ok / b.total;
    if (!best || okRatio > best.okRatio) best = { hour, okRatio, total: b.total };
  }
  return best;
}

/** Automatic site check (no operator needed): server fetches the portal
 *  homepage on a cron. "up" = page answered, "blocked" = site is there
 *  but its WAF blocks our checker (403/429 — common on gov portals),
 *  "down" = 5xx / timeout / DNS failure. Site opening does NOT prove
 *  OTP/submit works — that stays with operator reports. */
export type AutoState = "up" | "blocked" | "down" | "unknown";
export interface AutoCheck { portal: string; state: AutoState; code: number | null; ms: number | null; at: number; fails: number }

export function classifyAuto(code: number | null): AutoState {
  // Timeout/no answer is NOT proof of down: many WB gov portals are
  // slow or block Cloudflare's edge IPs. Only a real 5xx is "down".
  if (code === null) return "unknown";
  if (code === 401 || code === 403 || code === 429) return "blocked";
  if (code >= 500) return "down";
  return "up";
}
