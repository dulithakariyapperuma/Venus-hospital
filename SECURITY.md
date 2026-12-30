# Security runbook

How to handle a vulnerability report on this project — from Hostinger's scanner,
`npm audit`, GitHub Dependabot, or anywhere else.

---

## 1. Why reports kept reappearing

Three causes, all now fixed. If reports start piling up again, check these first.

**`package.json` and `package-lock.json` drifted apart.** Hostinger's bot
(`hostinger[bot]`) raises versions in `package.json` but does not regenerate the
lockfile. The repo ended up declaring `vite ^5.4.21` while the lockfile pinned
`5.4.19`. `npm ci` fails outright on that mismatch, so the deploy fell back to
`npm install`, which re-resolves every `^` range freely. Local, CI and
production were each free to run different code, and the lockfile protected
nothing.

> **Rule:** after *anything* edits `package.json`, run `npm install` and commit
> the regenerated `package-lock.json` in the same commit. Never merge a bot PR
> that touches only `package.json`.

**Build tools were installed in production.** `start` used to run
`npm run build && node server/index.js`, so the server needed `vite`, `eslint`,
`tailwind` and `concurrently` present at runtime. The scanner saw all of them
and reported their CVEs — including a *critical* Vite dev-server RCE that could
never fire, because production never runs `vite dev`.

> **Rule:** build before deploying, not on the server. `dist/` is committed.
> Production installs with `npm ci --omit=dev` and runs `node server/index.js`.

**Unused packages were still declared.** `zod` carried a high-severity advisory
and was never imported anywhere in the codebase. Same for `@hookform/resolvers`.

> **Rule:** before upgrading anything, check whether it is used at all.
> `grep -rn "from \"<pkg>\"" src/ server/` — if nothing comes back, delete it.

---

## 2. Triage: does this report actually matter?

Most scanner rows do not describe a risk to this site. Work through these four
questions in order before touching any code.

### Q1 — Is it in production, or only in the build?

```bash
npm audit --omit=dev     # production only: these are the ones that matter
npm audit                # everything, including build tooling
```

`npm audit --omit=dev` should report **0 vulnerabilities**. If it does, nothing
reachable by a visitor is affected, however alarming the full list looks.

### Q2 — Does the CVE apply to this platform?

Read the advisory title. Several past reports said *"on Windows"* — every
`cross-spawn` one did. The server runs Linux, so they could not apply. A
critical rating on an inapplicable CVE is still not a risk here.

### Q3 — Is the vulnerable code path one this app actually uses?

Find out where the package is used and whether the specific function is called:

```bash
grep -rn "<package-name>" src/ server/ --include=*.js --include=*.jsx
```

Worked example — nodemailer's `GHSA-7pv9-32cg-2c45` ("a connection URL can
select the sendmail transport and run a command") sounds like remote code
execution. It requires passing a connection **URL string** to
`createTransport`. [`server/routes/contact.js`](server/routes/contact.js) passes
a config object built from discrete environment variables, so the path was never
reachable. **Keep it that way: never introduce a single `SMTP_URL` variable.**

### Q4 — Is user input reachable from it?

A parser DoS in a library only matters if untrusted input reaches that parser.
The public entry points are:

| Endpoint | Who can reach it | Untrusted input |
|---|---|---|
| `POST /api/contact` | anyone | `name`, `email`, `phone`, `message` |
| `POST /api/auth/login` | anyone | `email`, `password` |
| `GET /api/news`, `/api/services`, `/api/settings` | anyone | query params only |
| everything else | admins only (`requireAuth`) | — |

Anything behind `requireAuth` needs an admin session first, which lowers the
severity but does not make it harmless.

---

## 3. Fixing it

Once you have decided a report is real:

```bash
npm install <package>@latest
```

Then always, in this order:

```bash
npm audit --omit=dev      # expect: found 0 vulnerabilities
npx eslint .              # expect: clean
npm run build             # expect: build succeeds
```

Then smoke-test by hand, because an audit pass does not mean the site works:

- the contact form sends and arrives
- admin login works, and the dashboard loads
- an image upload succeeds and the image displays
- a news article renders with its formatting intact

Commit `package.json` and `package-lock.json` **together**, plus a rebuilt
`dist/` if any frontend dependency changed.

### Majors need more care

`npm audit fix --force` will happily install breaking changes. Prefer deliberate
upgrades. Ones already done here, for reference: `nodemailer` 9→11,
`multer` 1→2, `vite` 5→6, `react-router-dom` 6→7. Each needed a build and a
manual check, and none needed code changes.

---

## 4. Deploying

**Build locally, deploy the build.** Never build on the server.

```bash
npm ci                    # exact lockfile versions
npm run build             # regenerates dist/
git add dist && git commit -m "chore: rebuild dist"
git push
```

On Hostinger:

```bash
npm ci --omit=dev
node server/index.js
```

`npm ci` (not `npm install`) is what makes the deployed tree match the lockfile.
`--omit=dev` keeps build tooling off the server entirely.

---

## 5. Required environment

The server refuses to start without these. See `.env.example`.

| Variable | Notes |
|---|---|
| `JWT_SECRET` | ≥32 chars, from `openssl rand -hex 32`. Startup fails if shorter. |
| `DB_*` | Database credentials. |
| `SMTP_*` | Mail. Discrete variables only — **never** a single connection URL. |
| `TRUST_PROXY_HOPS` | Proxy hops in front of Node (normally `1`). Never `true`. |
| `NODE_ENV` | `production` in production — this is what sets the `secure` cookie flag and HSTS. |

**`NODE_ENV=production` requires working HTTPS.** With it set, the admin session
cookie carries the `secure` flag, so the browser will not send it over plain
HTTP and admin login silently fails. If HTTPS is down, fix the certificate —
don't unset `NODE_ENV`, which would push session cookies over cleartext.

---

## 6. Routine checks

Monthly, and before any release:

```bash
npm audit --omit=dev
npm outdated
```

Certificate expiry is worth a calendar reminder — the Let's Encrypt certificate
lapsed on 2026-11-09 and the site fell back to plain HTTP:

```bash
echo | openssl s_client -connect venus.lk:443 -servername venus.lk 2>/dev/null \
  | openssl x509 -noout -dates
```

---

## 7. What is deliberately in place

Don't remove these without understanding what they stop.

- **`server/lib/sanitizeHtml.js`** — news content is rendered with
  `dangerouslySetInnerHTML`, so article HTML is filtered to a presentational
  subset on both write *and* read. The read-side filter is what protects
  against rows written before it existed.
- **Magic-byte checks in `server/routes/media.js`** — upload type is decided by
  inspecting file bytes, and the stored extension comes from that check, never
  from the uploaded filename or `Content-Type` (both attacker-controlled). SVG
  is refused: it is XML that can carry `<script>`.
- **`server/middleware/rateLimit.js`** — login is both a password-guessing
  oracle and a CPU-exhaustion vector (bcrypt cost 12 ≈ 250 ms per attempt); the
  contact form is otherwise a free spam relay through the hospital's mailbox.
- **Helmet CSP in `server/index.js`** — the backstop if any XSS filter is ever
  bypassed.
- **`app.set("trust proxy", N)` with a fixed hop count** — `true` makes `req.ip`
  spoofable through a forged `X-Forwarded-For`, which would defeat the rate
  limiters.
- **Dummy bcrypt comparison in `server/routes/auth.js`** — equalises response
  time so timing no longer reveals which email addresses are real accounts.
