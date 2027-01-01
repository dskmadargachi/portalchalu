# PortalChalu

**Downdetector for Indian government portals — reported by the operators who sit at the counter, function by function.**

Generic down-checkers only ping the homepage. A portal can open fine while login,
captcha, OTP, submit, or payment is dead. PortalChalu lets CSC / cyber-cafe
operators report, in one tap, which part is working and which is not:

- **Login** · **Captcha** · **OTP** · **Submit** · **Upload** · **Payment** · **Download** · **Search/Status**

Only the functions a portal actually has are shown — a free scholarship has
no payment step, so it gets no payment buttons. Every card links to the
official portal, each card shows the portal's real logo (its own favicon
from its official domain, edge-cached via `/logo/<id>`; initials only if
that fails), and portals are grouped by category (scholarship,
certificate, welfare, land, jobs, identity, transport, business, health,
utility) with a filter.

40+ West Bengal + central portals used at CSC / Digital Seva counters:
SVMCM, Aikyashree, OASIS, Kanyashree, NSP, Student Credit Card, WBCAP,
WBPMS, e-District, caste & birth/death certificates, SmartPDS ration,
Lakshmir Bhandar, Swasthya Sathi, Krishak Bandhu, Rupashree, PM-KISAN,
e-Shram, PMFBY, Jeevan Pramaan, PFMS, Banglarbhumi, property tax, WBSEDCL,
Employment Bank, WBPSC, Aadhaar, PAN, voter, DigiLocker, passport,
Sarathi, Vahan, IRCTC, CSC, Udyam, trade licence, GST, income tax, EPFO,
Ayushman, ABHA.

## ভুল রিপোর্টে ভুল দেখাবে না (wrong reports can't fake a verdict)

Operator reports can be wrong — or malicious. PortalChalu is built so one
wrong report never becomes a false "portal is down":

- **Consensus:** a verdict is only *confirmed* when at least **3 distinct
  operators** agree (majority ≥ 60%). Below that the UI clearly says
  "নিশ্চিত নয়" (not confirmed) with the operator count.
- **One operator, one vote:** only each operator's latest report per
  function counts. Tapping 50 times counts once; tapping the other button
  corrects your own earlier report.
- **Confidence:** every function shows operator count, agreement % and a
  confidence level (low / medium / high).
- **Expiry + recency:** reports older than **45 minutes** are ignored, and a
  report's weight halves every 15 minutes — fresh reports outvote stale ones,
  so a morning's bad news can't haunt the whole day.
- **Spam guard:** repeating the same answer within 5 minutes is a duplicate;
  more than 30 reports in 10 minutes from one operator is rate-limited (429).
- **Privacy:** operators are identified only by a salted, daily-rotating hash
  of a random browser id. No IP, phone number, or account id is stored.

## Run locally

```bash
npm test          # logic tests (Node's built-in runner, no install needed)
npx wrangler dev  # local server
```

## Deploy (Cloudflare Workers + D1)

```bash
npx wrangler d1 create portalchalu
# paste the printed database_id into wrangler.toml
npx wrangler d1 execute portalchalu --file schema.sql --remote
npx wrangler secret put VOTER_SALT   # any long random string
npx wrangler deploy
```

## Automatic deploy (GitHub push = deploy)

Connected once in the Cloudflare dashboard (Workers & Pages → portalchalu →
Settings → Builds → Connect → GitHub → `dskmadargachi/portalchalu`, branch
`main`, build command: none/empty, deploy command: `npx wrangler deploy`).
After that, every push to `main` builds and deploys automatically — no
manual Cloudflare step. The Worker name in `wrangler.toml` must stay
`portalchalu` to match the dashboard.

## API

- `GET /api/status` — aggregated status per portal: verdict, confirmed,
  confidence, distinct operators, per-function ok/fail/agreement
- `POST /api/report` — `{ "portal": "svmcm", "fn": "otp", "ok": false, "clientId": "<random id>" }`
  returns the portal's updated status; `duplicate: true` if already counted,
  `429` if rate-limited
- `GET /api/health` — `{ "ok": true, "version": "0.5.1" }`

## Roadmap

- Telegram bot: one-tap reports + "portal is back up" alerts
- Best-time-to-apply graph per portal (hourly success ratio)
- Daily open-data JSON dump
- More states, Hindi UI

Reports are operators' own experience, not an official government statement.
MIT licensed. By [rajeshshop.in](https://rajeshshop.in).

## Automatic check (operator ছাড়া) + alerts + favourites (v0.5)

- **Auto check:** Cloudflare Cron every 10 minutes fetches each portal's
  homepage from the server: `সাইট খুলছে` (up), `সাইট আছে, বট আটকাচ্ছে`
  (403/429 WAF block), or `সাইট খুলছে না` (5xx/timeout). This only proves
  the site opens — OTP/submit still needs operator reports.
  Quota: 144 cron runs/day, 43 subrequests each, ~12k D1 writes/day —
  inside free limits.
- **Downtime by hour:** each check increments an IST hourly counter;
  cards show e.g. "সাধারণত 9 AM-এর দিকে বেশি বন্ধ থাকে (45%)" once
  enough data exists.
- **Telegram alert (optional):** set secrets `TG_BOT_TOKEN` and
  `TG_CHAT_ID` (`wrangler secret put …`, never in chat/repo). A portal
  down for 2 consecutive checks sends one Telegram message, and one
  more when it recovers. WhatsApp alerts are not possible without the
  official WhatsApp Business API.
- **Favourites:** tap ★ on a card to keep that portal on top
  (remembered on that phone).
