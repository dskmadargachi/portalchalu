import { PORTALS, CATEGORIES, getPortal, isPortalId, isPortalFunction, isFunctionForPortal, portalLogo } from "./portals.ts";
import { summarize, checkReport, WINDOW_MS, type Report } from "./logic.ts";

interface Env {
  DB?: D1Database;
  /** Optional secret salt for voter hashing. Set via `wrangler secret put VOTER_SALT`. */
  VOTER_SALT?: string;
}

// Fallback store for local dev without D1. Production uses D1 (see schema.sql).
const memory: Report[] = [];

async function loadReports(env: Env, now: number): Promise<Report[]> {
  if (!env.DB) return memory;
  const since = now - WINDOW_MS;
  const rows = await env.DB.prepare(
    "SELECT portal, fn, ok, at, voter FROM reports WHERE at >= ? ORDER BY at DESC LIMIT 5000",
  ).bind(since).all<{ portal: string; fn: Report["fn"]; ok: number; at: number; voter: string | null }>();
  return rows.results.map((x) => ({
    portal: x.portal, fn: x.fn, ok: x.ok === 1, at: x.at, voter: x.voter ?? undefined,
  }));
}

async function saveReport(env: Env, report: Report): Promise<void> {
  if (!env.DB) {
    memory.push(report);
    if (memory.length > 10000) memory.splice(0, memory.length - 10000);
    return;
  }
  await env.DB.prepare("INSERT INTO reports (portal, fn, ok, at, voter) VALUES (?, ?, ?, ?, ?)")
    .bind(report.portal, report.fn, report.ok ? 1 : 0, report.at, report.voter ?? null)
    .run();
}

/**
 * Anonymous operator id: a salted hash, never the raw IP or device id.
 * The browser keeps a random id in localStorage so one operator = one vote;
 * clearing it still faces the per-IP rate limit below. The salt rotates
 * daily (IST), so yesterday's hash cannot be linked to today's.
 */
async function voterHash(env: Env, request: Request, clientId: string, now: number): Promise<string> {
  const ip = request.headers.get("cf-connecting-ip") ?? "local";
  const dayIst = new Date(now + 5.5 * 3600 * 1000).toISOString().slice(0, 10);
  const seed = clientId ? `client:${clientId}` : `ip:${ip}|${request.headers.get("user-agent") ?? ""}`;
  const data = new TextEncoder().encode(`${env.VOTER_SALT ?? "portalchalu"}|${dayIst}|${seed}`);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].slice(0, 12).map((b) => b.toString(16).padStart(2, "0")).join("");
}

const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
};

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store", ...SECURITY_HEADERS },
  });

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const now = Date.now();

    if (url.pathname === "/api/health" && request.method === "GET") {
      return json({ ok: true, service: "portalchalu", version: "0.4.0" });
    }

    if (url.pathname === "/api/status" && request.method === "GET") {
      const reports = await loadReports(env, now);
      return json({ generatedAt: now, windowMinutes: WINDOW_MS / 60000, portals: summarize(reports, now) });
    }

    if (url.pathname === "/api/report" && request.method === "POST") {
      if (Number(request.headers.get("content-length") ?? 0) > 1024) {
        return json({ error: "body too large" }, 413);
      }
      let body: { portal?: string; fn?: string; ok?: boolean; clientId?: string };
      try {
        body = await request.json();
      } catch {
        return json({ error: "invalid json" }, 400);
      }
      if (!body.portal || !isPortalId(body.portal)) return json({ error: "unknown portal" }, 400);
      if (!body.fn || !isPortalFunction(body.fn)) return json({ error: "unknown function" }, 400);
      if (!isFunctionForPortal(body.portal, body.fn)) return json({ error: "function not applicable to this portal" }, 400);
      if (typeof body.ok !== "boolean") return json({ error: "ok must be true or false" }, 400);
      const clientId = typeof body.clientId === "string" && /^[a-zA-Z0-9-]{8,64}$/.test(body.clientId)
        ? body.clientId : "";
      const voter = await voterHash(env, request, clientId, now);
      const report: Report = { portal: body.portal, fn: body.fn, ok: body.ok, at: now, voter };
      const recent = await loadReports(env, now);
      const guard = checkReport(recent.filter((r) => r.voter === voter), report, now);
      if (!guard.allowed && guard.reason === "rate-limited") {
        return json({ error: "too many reports, wait a few minutes" }, 429);
      }
      if (guard.allowed) await saveReport(env, report);
      const portals = summarize(guard.allowed ? [...recent, report] : recent, now);
      return json({
        saved: guard.allowed,
        duplicate: guard.reason === "duplicate",
        portal: portals.find((p) => p.portal === body.portal),
      });
    }

    // Real portal logo, fetched from the portal's official domain only
    // (fixed portal list + fixed icon paths, so no SSRF surface) and
    // cached hard at the edge. The page first tries the official favicon
    // directly in the browser; this is the fallback, then initials.
    const logoMatch = url.pathname.match(/^\/logo\/([a-z0-9-]+)$/);
    if (logoMatch && request.method === "GET") {
      const portal = getPortal(logoMatch[1]);
      if (!portal) return json({ error: "unknown portal" }, 404);
      const origin = new URL(portal.url).origin;
      const candidates = [portalLogo(portal), `${origin}/favicon.png`, `${origin}/apple-touch-icon.png`];
      for (const candidate of [...new Set(candidates)]) {
        try {
          const upstream = await fetch(candidate, {
            headers: { accept: "image/*" },
            signal: AbortSignal.timeout(4000),
            cf: { cacheTtl: 604800, cacheEverything: true },
          } as RequestInit);
          const type = upstream.headers.get("content-type") ?? "";
          if (upstream.ok && type.startsWith("image/")) {
            return new Response(upstream.body, {
              headers: {
                "content-type": type,
                "cache-control": "public, max-age=604800, immutable",
                ...SECURITY_HEADERS,
              },
            });
          }
        } catch {
          // Portal unreachable — try the next icon path, then 404 so the
          // page falls back to initials.
        }
      }
      return json({ error: "logo unavailable" }, 404);
    }

    if (url.pathname === "/" && request.method === "GET") {
      return new Response(page(), {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store", ...SECURITY_HEADERS },
      });
    }

    return json({ error: "not found" }, 404);
  },
};

const FN_LABEL: Record<string, string> = {
  login: "Login", captcha: "Captcha", otp: "OTP", submit: "Submit", upload: "Upload",
  payment: "Payment", download: "Download", search: "Search / Status",
};
const FN_BN: Record<string, string> = {
  login: "লগইন", captcha: "ক্যাপচা", otp: "ওটিপি", submit: "সাবমিট", upload: "আপলোড",
  payment: "পেমেন্ট", download: "ডাউনলোড", search: "খোঁজা / স্ট্যাটাস",
};
const CAT_BN: Record<string, string> = {
  scholarship: "স্কলারশিপ", certificate: "সার্টিফিকেট", welfare: "সরকারি প্রকল্প", land: "জমি",
  jobs: "চাকরি", identity: "পরিচয়পত্র", transport: "যানবাহন / টিকিট", business: "ব্যবসা / ট্যাক্স",
  health: "স্বাস্থ্য", utility: "বিল / কর",
};
// Lucide-style stroke icons (no emoji), 24x24 viewBox.
const FN_ICON: Record<string, string> = {
  login: '<path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4"/><path d="m10 17 5-5-5-5"/><path d="M15 12H3"/>',
  captcha: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>',
  otp: '<rect x="5" y="2" width="14" height="20" rx="2"/><path d="M12 18h.01"/>',
  submit: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  payment: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20"/>',
  upload: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  search: '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
};
const icon = (paths: string, cls = "ic") =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;

function page(): string {
  const cards = PORTALS.map(
    (p) => `
    <section class="card" data-portal="${p.id}" data-category="${p.category}" data-search="${p.name.toLowerCase()} ${p.nameBn} ${CAT_BN[p.category]}">
      <header>
        <span class="avatar" aria-hidden="true"><span class="initials">${p.name.replace(/[^A-Za-z]/g, "").slice(0, 2).toUpperCase()}</span><img class="plogo" src="${portalLogo(p)}" alt="" loading="lazy" referrerpolicy="no-referrer" onerror="if(!this.dataset.p){this.dataset.p=1;this.src='/logo/${p.id}'}else{this.remove()}"></span>
        <div class="ttl"><h2>${p.name}</h2><p>${p.nameBn} · ${CAT_BN[p.category]}</p>
        <a class="go" href="${p.url}" target="_blank" rel="noopener noreferrer">পোর্টালে যান ${icon('<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5"/>', "ic sm")}</a></div>
        <span class="pill" data-pill><span class="dot" data-dot></span><span data-pill-text>রিপোর্ট নেই</span></span>
      </header>
      <p class="verdict" data-verdict></p>
      <p class="meta" data-count></p>
      <div class="fns">
        ${p.functions.map(
          (fn) => `<div class="fn">
            <div class="fn-head">${icon(FN_ICON[fn])}<span>${FN_LABEL[fn]} <small class="bn">${FN_BN[fn]}</small></span>
            <small class="fn-status" data-fn-status="${fn}"></small></div>
            <div class="btns">
              <button class="ok" data-report="${fn}:1" aria-label="${p.name} ${FN_LABEL[fn]} চলছে">${icon('<path d="M20 6 9 17l-5-5"/>', "ic sm")}চলছে</button>
              <button class="bad" data-report="${fn}:0" aria-label="${p.name} ${FN_LABEL[fn]} চলছে না">${icon('<path d="M18 6 6 18M6 6l12 12"/>', "ic sm")}চলছে না</button>
            </div></div>`,
        ).join("")}
      </div>
    </section>`,
  ).join("");

  return `<!doctype html>
<html lang="bn"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PortalChalu — পোর্টাল চালু আছে তো?</title>
<meta name="description" content="সরকারি পোর্টালের login, captcha, OTP, submit, upload, payment, download এখন চলছে কিনা — কাউন্টার অপারেটরদের live রিপোর্টে।">
<style>
  :root{--bg:#eef2f7;--card:#fff;--line:#dbe3ee;--text:#14213d;--muted:#5b6b82;--brand:#1e40af;--brand2:#2563eb;
    --ok:#15803d;--ok-bg:#e7f6ec;--bad:#b91c1c;--bad-bg:#fdecec;--warn:#b45309;--warn-bg:#fdf3e3;--grey:#64748b;--grey-bg:#eef2f7;
    --shadow:0 1px 2px rgba(20,33,61,.06),0 8px 24px -12px rgba(20,33,61,.18)}
  @media (prefers-color-scheme: dark){:root{--bg:#0b1220;--card:#121c2e;--line:#24334d;--text:#e8eef7;--muted:#9db0c9;--brand:#7aa5ff;--brand2:#3b82f6;
    --ok:#4ade80;--ok-bg:#12291c;--bad:#f87171;--bad-bg:#2e1616;--warn:#fbbf24;--warn-bg:#2c2210;--grey:#94a3b8;--grey-bg:#1a2639;
    --shadow:0 1px 2px rgba(0,0,0,.4),0 10px 28px -14px rgba(0,0,0,.7)}}
  *{box-sizing:border-box}
  body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;margin:0;background:var(--bg);color:var(--text);line-height:1.5}
  .ic{width:20px;height:20px;flex:none}.ic.sm{width:17px;height:17px}
  .hero{background:linear-gradient(135deg,#1e3a8a,#2563eb);color:#fff;padding:28px 16px 44px}
  .hero-in{max-width:920px;margin:0 auto}
  .logo{display:flex;align-items:center;gap:12px}
  .logo-badge{width:46px;height:46px;border-radius:13px;background:rgba(255,255,255,.16);display:grid;place-items:center}
  .logo-badge .ic{width:26px;height:26px}
  h1{font-size:30px;margin:0;letter-spacing:-.02em}
  .hero p{margin:10px 0 0;opacity:.92;max-width:620px;font-size:16px}
  .live{display:inline-flex;align-items:center;gap:7px;background:rgba(255,255,255,.16);border-radius:999px;padding:4px 12px;font-size:13px;font-weight:600;margin-top:14px}
  .live i{width:8px;height:8px;border-radius:50%;background:#4ade80;animation:pulse 1.8s infinite}
  @keyframes pulse{0%{box-shadow:0 0 0 0 rgba(74,222,128,.55)}70%{box-shadow:0 0 0 7px rgba(74,222,128,0)}100%{box-shadow:0 0 0 0 rgba(74,222,128,0)}}
  @media (prefers-reduced-motion: reduce){.live i{animation:none}*{transition:none!important}}
  main{max-width:920px;margin:-26px auto 0;padding:0 14px 52px;position:relative}
  .how{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:16px 18px;box-shadow:var(--shadow);display:flex;gap:14px;font-size:14.5px}
  .how .ic{width:26px;height:26px;color:var(--ok);margin-top:2px}
  .how b{color:var(--ok)}
  .search-wrap{position:sticky;top:10px;z-index:5;margin:16px 0 4px}
  .search-wrap .ic{position:absolute;left:16px;top:50%;transform:translateY(-50%);color:var(--muted)}
  #search{width:100%;min-height:52px;padding:12px 16px 12px 46px;border-radius:14px;border:1px solid var(--line);
    background:var(--card);color:var(--text);font-size:16px;box-shadow:var(--shadow);outline:none}
  #search:focus{border-color:var(--brand2);box-shadow:0 0 0 3px rgba(37,99,235,.25)}
  .go{display:inline-flex;align-items:center;gap:5px;margin-top:6px;font-size:13.5px;font-weight:700;color:var(--brand);text-decoration:none;
    border:1px solid var(--line);border-radius:999px;padding:5px 11px;background:var(--grey-bg)}
  .go:hover{border-color:var(--brand2)} .go .ic.sm{width:14px;height:14px}
  .chips{display:flex;gap:8px;overflow-x:auto;padding:12px 2px 4px;scrollbar-width:none}
  .chips::-webkit-scrollbar{display:none}
  .chip{flex:none;min-height:40px;padding:8px 15px;border-radius:999px;border:1px solid var(--line);background:var(--card);
    color:var(--text);font-size:14px;font-weight:600}
  .chip.on{background:var(--brand2);border-color:var(--brand2);color:#fff}
  .grid{display:grid;grid-template-columns:1fr;gap:14px;margin-top:14px}
  @media (min-width:760px){.grid{grid-template-columns:1fr 1fr}}
  .card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px;box-shadow:var(--shadow)}
  header{display:flex;align-items:flex-start;gap:12px}
  .avatar{width:44px;height:44px;border-radius:12px;flex:none;display:grid;place-items:center;font-weight:800;font-size:15px;
    background:var(--grey-bg);color:var(--brand);border:1px solid var(--line);position:relative;overflow:hidden}
  .plogo{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;padding:4px;background:#fff}
  .ttl{min-width:0;flex:1} h2{font-size:17.5px;margin:0;line-height:1.3}
  .ttl p{margin:2px 0 0;color:var(--muted);font-size:13.5px}
  .pill{display:inline-flex;align-items:center;gap:7px;border-radius:999px;padding:5px 11px;font-size:12.5px;font-weight:700;
    background:var(--grey-bg);color:var(--grey);white-space:nowrap}
  .pill.working{background:var(--ok-bg);color:var(--ok)} .pill.down{background:var(--bad-bg);color:var(--bad)}
  .pill.mixed{background:var(--warn-bg);color:var(--warn)}
  .dot{width:9px;height:9px;border-radius:50%;background:currentColor;flex:none}
  .dot.unconfirmed{opacity:.45}
  .verdict{margin:12px 0 0;font-size:14.5px;font-weight:600}
  .meta{margin:2px 0 4px;font-size:13px;color:var(--muted);min-height:18px}
  .fn{padding:11px 0;border-top:1px solid var(--line)}
  .fn-head{display:flex;align-items:center;gap:9px;font-weight:600;font-size:15px}
  .fn-head .ic{color:var(--brand)}
  .fn-head .bn{color:var(--muted);font-weight:400;font-size:13px}
  .fn-status{margin-left:auto;color:var(--muted);font-size:12.5px;text-align:right;font-weight:400}
  .btns{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:9px}
  button{display:inline-flex;align-items:center;justify-content:center;gap:7px;border:1.5px solid transparent;border-radius:12px;
    min-height:48px;padding:10px 12px;font-size:15.5px;font-weight:700;cursor:pointer;transition:transform .12s,filter .15s,background .15s}
  button:hover{filter:brightness(1.06)} button:active{transform:scale(.97)} button:disabled{opacity:.55}
  button:focus-visible{outline:3px solid var(--brand2);outline-offset:2px}
  .ok{background:var(--ok-bg);color:var(--ok);border-color:var(--ok)}
  .bad{background:var(--bad-bg);color:var(--bad);border-color:var(--bad)}
  button.mine.ok{background:var(--ok);color:#fff} button.mine.bad{background:var(--bad);color:#fff}
  @media (prefers-color-scheme: dark){button.mine.ok{color:#0b1220}button.mine.bad{color:#0b1220}}
  .foot{color:var(--muted);font-size:13.5px;text-align:center;margin-top:22px}
  #toast{position:fixed;left:50%;bottom:22px;transform:translate(-50%,80px);background:#14213d;color:#fff;border-radius:999px;
    padding:12px 20px;font-size:15px;font-weight:600;box-shadow:0 12px 32px rgba(0,0,0,.35);transition:transform .3s;z-index:20;max-width:92vw;text-align:center}
  #toast.show{transform:translate(-50%,0)}

  /* Compact layout: more portals in less space, buttons still tap-friendly */
  .hero{padding:18px 16px 34px} h1{font-size:25px} .hero p{font-size:14.5px;margin-top:6px}
  .logo-badge{width:38px;height:38px;border-radius:11px} .live{margin-top:9px;padding:3px 10px;font-size:12px}
  main{max-width:1180px;margin-top:-20px;padding:0 10px 40px}
  .how{padding:10px 14px;font-size:13.5px;gap:10px} .how .ic{width:20px;height:20px}
  .search-wrap{margin:10px 0 2px} #search{min-height:46px;font-size:15px}
  .chips{padding:8px 2px 2px;gap:6px} .chip{min-height:36px;padding:6px 12px;font-size:13.5px}
  .grid{gap:10px;margin-top:10px}
  @media (min-width:760px){.grid{grid-template-columns:1fr 1fr}}
  @media (min-width:1120px){.grid{grid-template-columns:1fr 1fr 1fr}}
  .card{padding:12px 14px;border-radius:14px}
  header{gap:9px} .avatar{width:36px;height:36px;border-radius:10px;font-size:13px}
  h2{font-size:15.5px} .ttl p{font-size:12.5px;margin-top:0}
  .go{margin-top:4px;padding:3px 9px;font-size:12.5px}
  .pill{padding:4px 9px;font-size:11.5px}
  .verdict{margin:8px 0 0;font-size:13.5px} .meta{font-size:12px;min-height:15px;margin:0 0 2px}
  .fn{display:grid;grid-template-columns:118px 1fr;align-items:center;gap:8px;padding:7px 0}
  .fn-head{font-size:13.5px;gap:6px;flex-wrap:wrap} .fn-head .ic{width:17px;height:17px}
  .fn-head .bn{font-size:11.5px} .fn-status{margin-left:0;width:100%;text-align:left;font-size:11px}
  .btns{margin-top:0;gap:7px}
  button{min-height:40px;padding:7px 8px;font-size:14px;border-radius:10px}
  @media (max-width:380px){.fn{grid-template-columns:96px 1fr}}
  .empty{display:none;text-align:center;color:var(--muted);padding:36px 0}

  /* App UI Master Prompt redesign: hierarchy (focal = live status + search),
     8-point grid (4/8/16/24/32/48), only 4 font sizes (32/20/16/12),
     layered glass, ambient light, one accent (blue), 44pt+ targets.
     Layout: hero focal -> glass trust card -> sticky glass search/chips ->
     glass portal cards. Palette: blue accent + neutrals, status green/red
     only for meaning. Compact kept: function name + buttons one row. */
  body{background:
    radial-gradient(90% 420px at 50% -80px,rgba(37,99,235,.38),transparent 70%),
    radial-gradient(70% 360px at 100% 320px,rgba(37,99,235,.14),transparent 70%),
    var(--bg)}
  .hero{background:transparent;color:var(--text);padding:32px 16px 48px}
  .hero p{font-size:16px;color:var(--muted);margin-top:8px;opacity:1}
  h1{font-size:32px}
  .logo-badge{width:48px;height:48px;border-radius:16px;background:var(--brand2);color:#fff;
    box-shadow:0 8px 24px rgba(37,99,235,.4)}
  .live{margin-top:16px;padding:4px 12px;font-size:12px;background:rgba(37,99,235,.12);color:var(--brand);
    border:1px solid rgba(37,99,235,.3)}
  main{margin-top:-32px;padding:0 16px 48px}
  .how,.card,#search,.chip{
    background:rgba(255,255,255,.72);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);
    border:1px solid rgba(255,255,255,.65);
    box-shadow:inset 0 1px 0 rgba(255,255,255,.7),0 8px 32px -12px rgba(20,33,61,.25)}
  @media (prefers-color-scheme: dark){
    .how,.card,#search,.chip{background:rgba(18,28,46,.72);border-color:rgba(255,255,255,.14);
      box-shadow:inset 0 1px 0 rgba(255,255,255,.12),0 8px 32px -12px rgba(0,0,0,.6)}
    .live{background:rgba(122,165,255,.16);border-color:rgba(122,165,255,.35)}
  }
  .how{border-radius:16px;padding:16px;gap:16px;font-size:16px}
  .how .ic{width:24px;height:24px}
  .search-wrap{margin:16px 0 8px}
  #search{min-height:48px;font-size:16px;border-radius:16px;padding:12px 16px 12px 48px}
  .chips{padding:8px 0;gap:8px}
  .chip{min-height:44px;padding:8px 16px;font-size:16px;border-radius:999px}
  .chip.on{background:var(--brand2);color:#fff;border-color:var(--brand2)}
  .grid{gap:16px;margin-top:8px}
  .card{border-radius:16px;padding:16px}
  header{gap:16px}
  .avatar{width:48px;height:48px;border-radius:16px;font-size:16px}
  h2{font-size:20px}
  .ttl p{font-size:12px;margin-top:4px}
  .go{margin-top:8px;padding:4px 12px;font-size:12px;min-height:32px}
  .pill{padding:4px 12px;font-size:12px}
  .verdict{margin:16px 0 0;font-size:16px}
  .meta{font-size:12px;min-height:16px;margin:4px 0 8px}
  .fn{grid-template-columns:128px 1fr;gap:8px;padding:8px 0}
  .fn-head{font-size:16px;gap:8px}
  .fn-head .ic{width:20px;height:20px}
  .fn-head .bn{font-size:12px}
  .fn-status{font-size:12px}
  .btns{gap:8px}
  button{min-height:48px;padding:8px 16px;font-size:16px;border-radius:16px}
  .foot{font-size:12px;margin-top:24px}
  .empty{font-size:16px;padding:32px 0}
  #toast{font-size:16px;padding:12px 24px;bottom:24px}
  @media (max-width:380px){.fn{grid-template-columns:104px 1fr}}
</style></head><body>
  <div class="hero"><div class="hero-in">
    <div class="logo"><span class="logo-badge">${icon('<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>')}</span><h1>PortalChalu</h1></div>
    <p>সরকারি পোর্টাল সত্যিই চালু আছে তো? কাউন্টার অপারেটরদের রিপোর্টে live অবস্থা।
    যেটা চলছে বা চলছে না, এক ট্যাপে জানিয়ে দিন।</p>
    <span class="live"><i></i>LIVE · প্রতি মিনিটে update</span>
  </div></div>
  <main>
  <div class="how">${icon('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>')}
    <div><b>ভুল রিপোর্টে ভুল দেখাবে না:</b> একজনের কথায় কোনো পোর্টালকে “বন্ধ” বলা হয় না।
    কমপক্ষে ৩ জন অপারেটর একমত হলেই অবস্থা নিশ্চিত ধরা হয়, তার আগে “নিশ্চিত নয়” লেখা থাকে।
    একই লোক বারবার ট্যাপ করলেও একবারই গোনা হয়, আর ৪৫ মিনিটের পুরনো রিপোর্ট নিজে থেকে বাদ হয়ে যায়।
    ভুল ট্যাপ হলে উল্টো বোতামে ট্যাপ করুন — আগেরটা ঠিক হয়ে যাবে।</div></div>
  <div class="search-wrap">${icon('<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>')}
    <input id="search" type="search" placeholder="পোর্টাল খুঁজুন… যেমন SVMCM, রেশন, আধার" aria-label="পোর্টাল খুঁজুন"></div>
  <div class="chips" role="group" aria-label="বিভাগ বাছুন">
    <button class="chip on" data-cat="">সব (${PORTALS.length})</button>
    ${CATEGORIES.map((c) => `<button class="chip" data-cat="${c}">${CAT_BN[c]} (${PORTALS.filter((p) => p.category === c).length})</button>`).join("")}
  </div>
  <div class="grid">${cards}</div>
  <p class="empty" id="empty">কোনো পোর্টাল মিলল না।</p>
  <p class="foot">রিপোর্টগুলো অপারেটরদের নিজের অভিজ্ঞতা, সরকারি ঘোষণা নয়।</p>
  </main>
  <div id="toast" aria-live="polite"></div>
<script>
  let clientId = localStorage.getItem("portalchalu-id");
  if(!clientId){ clientId = crypto.randomUUID(); localStorage.setItem("portalchalu-id", clientId); }
  const mine = JSON.parse(localStorage.getItem("portalchalu-mine") || "{}");
  const CONF = {none:"", low:"ভরসা কম", medium:"ভরসা মাঝারি", high:"ভরসা বেশি"};
  const PILL = {working:"চলছে", mixed:"সমস্যা আছে", down:"বন্ধ", "no-data":"রিপোর্ট নেই"};
  let toastTimer;
  function toast(msg){
    const t = document.getElementById("toast");
    t.textContent = msg; t.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(()=>t.classList.remove("show"), 3200);
  }
  function ago(ts){
    if(!ts) return "";
    const m = Math.max(0, Math.round((Date.now()-ts)/60000));
    return m===0 ? "এইমাত্র" : m+" মিনিট আগে";
  }
  function verdictText(p){
    if(p.verdict==="no-data") return "এখনো কোনো রিপোর্ট নেই — আপনি প্রথম জানান।";
    const word = {working:"চলছে", mixed:"কিছুটা সমস্যা", down:"বন্ধ / চলছে না"}[p.verdict];
    return p.confirmed
      ? word+" — নিশ্চিত ("+p.operators+" জন অপারেটর, "+CONF[p.confidence]+")"
      : word+" হতে পারে — নিশ্চিত নয়, মাত্র "+p.operators+" জনের রিপোর্ট";
  }
  async function refresh(){
    const data = await (await fetch("/api/status")).json();
    for (const p of data.portals){
      const card = document.querySelector('[data-portal="'+p.portal+'"]');
      if(!card) continue;
      card.querySelector("[data-pill]").className = "pill " + p.verdict;
      card.querySelector("[data-dot]").className =
        "dot" + (p.verdict!=="no-data" && !p.confirmed ? " unconfirmed" : "");
      card.querySelector("[data-pill-text]").textContent =
        PILL[p.verdict] + (p.verdict!=="no-data" && !p.confirmed ? "?" : "");
      card.querySelector("[data-count]").textContent =
        p.operators ? p.operators+" জন অপারেটর · শেষ রিপোর্ট "+ago(p.lastReportAt) : "";
      card.querySelector("[data-verdict]").textContent = verdictText(p);
      for (const f of p.functions){
        const el = card.querySelector('[data-fn-status="'+f.fn+'"]');
        if(el) el.textContent = f.operators
          ? ("চলছে "+f.ok+" · চলছে না "+f.fail+" · একমত "+f.agreement+"%"+(f.confirmed?" · নিশ্চিত":""))
          : "";
      }
    }
    markMine();
  }
  function markMine(){
    document.querySelectorAll("[data-report]").forEach((btn)=>{
      const [fn, ok] = btn.dataset.report.split(":");
      const portal = btn.closest("[data-portal]").dataset.portal;
      btn.classList.toggle("mine", mine[portal+":"+fn] === ok);
      btn.setAttribute("aria-pressed", mine[portal+":"+fn] === ok ? "true" : "false");
    });
  }
  document.addEventListener("click", async (e)=>{
    const btn = e.target.closest("[data-report]");
    if(!btn || btn.disabled) return;
    const [fn, ok] = btn.dataset.report.split(":");
    const portal = btn.closest("[data-portal]").dataset.portal;
    btn.disabled = true;
    try{
      const res = await fetch("/api/report",{method:"POST",headers:{"content-type":"application/json"},
        body:JSON.stringify({portal, fn, ok: ok==="1", clientId})});
      const data = await res.json();
      toast(res.status===429
        ? "অনেক রিপোর্ট হয়ে গেছে, একটু পরে আবার চেষ্টা করুন।"
        : data.duplicate ? "আপনার এই রিপোর্ট আগেই জমা আছে — একবারই গোনা হয়।"
        : "ধন্যবাদ, রিপোর্ট জমা হয়েছে।");
      if(res.ok){ mine[portal+":"+fn] = ok; localStorage.setItem("portalchalu-mine", JSON.stringify(mine)); }
    } finally { btn.disabled = false; }
    refresh();
  });
  let activeCat = "";
  function applyFilter(){
    const q = document.getElementById("search").value.trim().toLowerCase();
    let shown = 0;
    document.querySelectorAll("[data-portal]").forEach((card)=>{
      const hit = (!q || card.dataset.search.includes(q)) && (!activeCat || card.dataset.category === activeCat);
      card.style.display = hit ? "" : "none";
      if(hit) shown++;
    });
    document.getElementById("empty").style.display = shown ? "none" : "block";
  }
  document.getElementById("search").addEventListener("input", applyFilter);
  document.querySelectorAll("[data-cat]").forEach((chip)=>{
    chip.addEventListener("click", ()=>{
      activeCat = chip.dataset.cat;
      document.querySelectorAll("[data-cat]").forEach((c)=>c.classList.toggle("on", c === chip));
      applyFilter();
    });
  });
  refresh(); setInterval(refresh, 60000);
</script></body></html>`;
}
