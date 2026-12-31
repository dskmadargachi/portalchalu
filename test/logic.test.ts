import { test } from "node:test";
import assert from "node:assert/strict";
import { summarize, bestHourIst, checkReport, dedupeReports, type Report } from "../src/logic.ts";

const NOW = 1_800_000_000_000;
let seq = 0;
const r = (portal: string, fn: Report["fn"], ok: boolean, minsAgo = 5, voter = `v${seq++}`): Report => ({
  portal, fn, ok, at: NOW - minsAgo * 60_000, voter,
});
const portal = (reports: Report[], id: string) => summarize(reports, NOW).find((p) => p.portal === id)!;
const fnOf = (reports: Report[], id: string, fn: Report["fn"]) =>
  portal(reports, id).functions.find((f) => f.fn === fn)!;

test("no reports -> no-data", () => {
  const s = summarize([], NOW);
  assert.ok(s.every((p) => p.verdict === "no-data" && p.reports30m === 0 && !p.confirmed));
});

test("mostly failing OTP -> portal down, other functions no-data", () => {
  const reports = [r("svmcm", "otp", false), r("svmcm", "otp", false), r("svmcm", "otp", false), r("svmcm", "otp", true)];
  const svmcm = portal(reports, "svmcm");
  assert.equal(svmcm.verdict, "down");
  assert.equal(svmcm.confirmed, true);
  assert.equal(fnOf(reports, "svmcm", "login").verdict, "no-data");
  assert.equal(svmcm.reports30m, 4);
});

test("mixed when 30-60% failing, working below that", () => {
  const mixed = [r("csc", "login", false), r("csc", "login", true), r("csc", "login", true)];
  assert.equal(portal(mixed, "csc").verdict, "mixed");
  const fine = [r("csc", "login", false), ...Array.from({ length: 9 }, () => r("csc", "login", true))];
  assert.equal(portal(fine, "csc").verdict, "working");
});

test("ONE wrong report can never confirm a portal is down", () => {
  const one = portal([r("svmcm", "otp", false)], "svmcm");
  assert.equal(one.verdict, "down"); // shown as a hint…
  assert.equal(one.confirmed, false); // …but never as confirmed fact
  assert.equal(one.confidence, "low");
  const two = portal([r("svmcm", "otp", false), r("svmcm", "otp", false)], "svmcm");
  assert.equal(two.confirmed, false);
  const three = portal([r("svmcm", "otp", false), r("svmcm", "otp", false), r("svmcm", "otp", false)], "svmcm");
  assert.equal(three.confirmed, true);
});

test("majority wins: 10 say OTP down, 1 says up -> down, high confidence", () => {
  const reports = [...Array.from({ length: 10 }, () => r("smartpds", "otp", false)), r("smartpds", "otp", true)];
  const f = fnOf(reports, "smartpds", "otp");
  assert.equal(f.verdict, "down");
  assert.equal(f.confirmed, true);
  assert.equal(f.confidence, "high");
  assert.equal(f.agreement, 91);
  assert.equal(f.operators, 11);
});

test("same operator tapping 50 times counts once; changing mind corrects it", () => {
  const spam = Array.from({ length: 50 }, (_, i) => r("uidai", "login", false, 5 - i / 100, "same-person"));
  const f = fnOf(spam, "uidai", "login");
  assert.equal(f.operators, 1);
  assert.equal(f.fail, 1);
  assert.equal(f.confirmed, false);
  const corrected = [...spam, r("uidai", "login", true, 0, "same-person")];
  const f2 = fnOf(corrected, "uidai", "login");
  assert.equal(f2.ok, 1);
  assert.equal(f2.fail, 0);
  assert.equal(dedupeReports(corrected).length, 1);
});

test("expired reports (>45 min) are ignored; fresh reports outvote stale ones", () => {
  assert.equal(portal([r("uidai", "otp", false, 46)], "uidai").verdict, "no-data");
  // 3 stale "down" (40 min old) vs 2 fresh "working" (now): fresh wins.
  const reports = [
    r("pan", "submit", false, 40), r("pan", "submit", false, 40), r("pan", "submit", false, 40),
    r("pan", "submit", true, 0), r("pan", "submit", true, 0),
  ];
  assert.equal(fnOf(reports, "pan", "submit").verdict, "working");
});

test("spam guard: duplicate blocked, mind-change allowed, flood rate-limited", () => {
  const mine = [r("csc", "otp", false, 1, "me")];
  assert.equal(checkReport(mine, r("csc", "otp", false, 0, "me"), NOW).reason, "duplicate");
  assert.equal(checkReport(mine, r("csc", "otp", true, 0, "me"), NOW).allowed, true);
  const flood = Array.from({ length: 30 }, () => r("csc", "login", true, 1, "me"));
  assert.equal(checkReport(flood, r("pan", "login", true, 0, "me"), NOW).reason, "rate-limited");
});

test("best hour needs at least 5 reports in that hour", () => {
  assert.equal(bestHourIst([r("svmcm", "login", true)]), null);
  const many = Array.from({ length: 6 }, () => r("svmcm", "login", true, 0));
  const best = bestHourIst(many);
  assert.ok(best && best.okRatio === 1 && best.total === 6);
});

import { PORTALS, isFunctionForPortal, portalLogo } from "../src/portals.ts";

test("every portal logo is its real favicon on its official domain", () => {
  for (const p of PORTALS) {
    const logo = new URL(portalLogo(p));
    assert.equal(logo.protocol, "https:", p.id);
    // Same origin as the official portal URL — never a third-party icon CDN.
    assert.equal(logo.origin, new URL(p.url).origin, p.id);
    assert.ok(logo.pathname.length > 1, p.id);
  }
});

test("many portals, unique ids, official https links", () => {
  assert.ok(PORTALS.length >= 40, `only ${PORTALS.length} portals`);
  assert.equal(new Set(PORTALS.map((p) => p.id)).size, PORTALS.length);
  for (const p of PORTALS) {
    assert.ok(p.url.startsWith("https://"), p.id);
    assert.ok(p.functions.length >= 3, p.id);
  }
});

test("payment only where it applies; non-applicable reports rejected", () => {
  assert.equal(isFunctionForPortal("svmcm", "payment"), false); // free scholarship
  assert.equal(isFunctionForPortal("wbpms", "payment"), false); // free certificate
  assert.equal(isFunctionForPortal("irctc", "payment"), true);
  assert.equal(isFunctionForPortal("banglarbhumi", "payment"), true);
  assert.equal(isFunctionForPortal("pfms", "submit"), false); // track-only
  const svmcm = portal([], "svmcm");
  assert.ok(!svmcm.functions.some((f) => f.fn === "payment"));
  assert.ok(svmcm.functions.some((f) => f.fn === "upload"));
  assert.equal(svmcm.url, "https://svmcm.wb.gov.in");
});

import { classifyAuto } from "../src/logic.ts";
test("auto check classify: up / blocked / down", () => {
  assert.equal(classifyAuto(200), "up");
  assert.equal(classifyAuto(302), "up");
  assert.equal(classifyAuto(403), "blocked");
  assert.equal(classifyAuto(429), "blocked");
  assert.equal(classifyAuto(503), "down");
  assert.equal(classifyAuto(null), "unknown"); // timeout != proven down
});
