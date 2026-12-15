# Surveil-Me-Not — Sidecar Portal, WorkOS AuthKit + OIDC Broker & Thin-Fork Architecture Plan

Status: **DECISIONS LOCKED — Phase 0 Repo Setup Completed (`/Users/fdp/surveil-portal`), Ready for Phase 1 Implementation.**
Date: 2026-12-08 (Updated with locked decisions, WorkOS AuthKit, `$1` Free Trial + Paid Trial Top-Ups, and live VPS audit of `srv2090953`).
Repos:
- Public open-source thin LibreChat fork + configs + audit module: `/Users/fdp/surveil-me-not` (`github.com/fdpitney2000/Surveil-Me-Not`)
- Private sidecar service: `/Users/fdp/surveil-portal` (`github.com/fdpitney2000/surveil-portal`, initialized locally; push once private GitHub repo is created)

Marketing copy, legal disclosures, FAQs, and privacy policy verbiage remain intentionally out of scope here and will be drafted after capabilities settle. Stripe PII opt-out / transaction-ID-to-OIDC linkage is preserved as a clean architectural seam while cutting over the existing Stripe payment flow to **live production Stripe dollars** for Beta.

---

## 0. Locked Architectural Decisions

| # | Decision | Locked Choice |
| --- | --- | --- |
| 1 | Repository layout | **Two repos:** public `surveil-me-not` (thin LibreChat fork + `librechat.yaml` + `Caddyfile` + `deploy-surveil.yml` + `PATCHES.md` + synced audit module) and private `surveil-portal` (Portal, WorkOS AuthKit + OIDC Broker, Gateway, Billing, Admin/Support). |
| 2 | Sidecar database | **Zero extra DB engine:** dedicated MongoDB database `surveil_portal` on the existing `surveil-mongodb` container (strictly separate DB name from LibreChat's `LibreChat` DB). |
| 3 | Domain split | **`surveil-me-not.com`** (Landing, Auth/WorkOS callback, OIDC IdP, Account/Billing, Support, Admin) and **`chat.surveil-me-not.com`** (LibreChat) with automated Caddy TLS. |
| 4 | LibreChat frontend patch thickness | **Option A (Minimal, ~3–5 files):** static branding (`index.html`/icons), `Change` + chevron model picker cue, tier subtitle descriptions, web-search default ON, `multiConvo` header fix, and an "Account & Billing" link to `https://surveil-me-not.com/account`. Drop in-chat credits widget and locked-preview rows. |
| 5 | RAG access policy | **Paid subscribers only**, billed directly to each user's active OpenRouter key via `surveil-portal:4001/v1/embeddings`. |
| 6 | Admin panel network exposure | **Public (`https://surveil-me-not.com/admin`)** behind WorkOS AuthKit + local `role === 'admin'` + **mandatory TOTP 2FA step-up** + strict rate limiting, CSRF, `noindex`, and append-only audit log. |
| 7 | Live-Stripe Beta DB cutover | **Fresh production databases** (`LibreChat` + `surveil_portal`), migrating only the primary admin account (`450ktm@gmail.com`). Cut over to live Stripe keys/prices/webhooks. |
| 8 | Open-source boundary | Open-source `librechat.yaml`, `Caddyfile`, `deploy-surveil.yml`, minimal LibreChat frontend patches (`PATCHES.md`), and **`src/audit/`** (privacy-routing policy engine, scrubbing rules, catalog filter, and `verify-tiers` script). Keep the rest of `surveil-portal` private for now. |
| 9 | User authentication | **WorkOS AuthKit** for user signup/login/verification/reset/MFA, brokered through `surveil-portal`'s embedded **`node-oidc-provider`** so LibreChat speaks standard OIDC against our immutable opaque `sub`. |
| 10 | Web search | Stay on **Tavily** via `librechat.yaml` for now; clean config-only or sidecar-shim swap when ZDR web search credentials arrive. |
| 11 | Free tier + trial top-ups | **`$1.00` subsidized trial** (`surveil:free:{alias}`, Tier 1 10-model guardrail, `$10/mo` global pool breaker) PLUS **one-time paid trial top-up** (`$10.00` min – `$200.00` max, same `netProceedsMicro` 20% retention math, `surveil:trial:{alias}`, isolated from the `$10` free-pool breaker and calendar-month reset, **unlocks all 3 privacy tiers**; tracks `trialTopUpCount` so a cap can be enabled via a single env var later). |

---

## 1. Current Codebase Evaluation (`staging`) & Why RAG Is a Gap

### 1.1 Exact Fork Diff Inventory (`upstream/main..staging`)

Total diff on `staging` (`233685095` vs merge-base `f4154b649`): **220 files changed, +13,558 insertions, −240 deletions** (nearly doubled from 120 files / +8,883 in November).

- **18 modified upstream backend files (+720 / −30):** Provider init (`custom/initialize.ts`, `openai/initialize.ts`), model discovery (`config/models.ts`, `models.ts`), 5 agent `db` adapter files (already caused production bug `7c0e8618c`), `AuthService.js`, `sendEmail.js`, `UserController.js`, `index.js`, `experimental.js`, `routes/config.js`, `custom/config.ts`, `agents/run.ts`, `app/checks.ts`, `admin/users.js`.
- **42 isolated Surveil backend/schema/script files (~5,300 lines):** Portable straight into `surveil-portal` (`money.ts`, `period.ts`, `plans.ts`, `openrouter/client.ts`, `guardrails.ts`, `free-models.ts`, `stripe/*`, `reconciler.ts`, `expiry.ts`).
- **28 modified upstream client files + 32 locale files + 6 icons + `home.html` (1,715 lines):** Almost all eliminated by moving Landing, Auth, Billing, and Credits to `surveil-portal`.

### 1.2 Why RAG Tied to User OpenRouter Keys Is a Gap Today

1. **Disabled in runtime today:** `surveil-rag_api` and `surveil-vectordb` are running on the VPS, but `RAG_API_URL` is unset in `.env` and `interface.fileSearch: false` in `librechat.yaml`, so RAG is completely inactive.
2. **Stock `librechat-rag-api` cannot bill per-user keys:** Every LibreChat call to `RAG_API_URL` (`/embed`, `/query`, `/query_multiple`, `/documents`, `/ids`, `/text`) sends a signed HS256 JWT (`{ id: librechatUserId }`). However, upstream `librechat-rag-api` creates **one global `OpenAIEmbeddings` singleton** at container startup using a single static `RAG_OPENAI_API_KEY` and drops the user's identity before calling `RAG_OPENAI_BASEURL/embeddings`. Pointing `RAG_OPENAI_BASEURL` directly at OpenRouter (or even at our gateway) would charge every customer's file uploads and semantic queries to one shared operator key rather than deducting from each user's own OpenRouter key balance.
3. **Our clean fix (Phase 5):** Extend `librechat-rag-api-dev-lite` with a ~30-line Python `contextvars` + `httpx` hook that reads `user_id` from the JWT `rag_api` already verifies and forwards `X-Surveil-LibreChat-User: <user_id>` to `RAG_OPENAI_BASEURL=http://surveil-portal:4001/v1` (with `RAG_OPENAI_API_KEY=${SURVEIL_GATEWAY_SECRET}`). `surveil-portal` resolves `librechatUserId -> sub -> user's active paid OpenRouter key`, rejects unsubscribed users (`403`, paid-only policy), and forwards to `https://openrouter.ai/api/v1/embeddings` — billing embeddings directly to the user's own account balance with **zero patches to LibreChat**.

---

## 2. Target Sidecar Architecture (`surveil-portal`)

### 2.1 Dual-Listener Network Topology

Running two HTTP listeners inside `surveil-portal` creates a hard network separation:
- **Public listener (`:4000`, proxied by Caddy for `surveil-me-not.com`):**
  - `/` — Landing page (`home.html`), Pricing, FAQ, Legal
  - `/sw.js` — Self-unregistering Service Worker shim (`Clear-Site-Data: "cache"`) so returning beta browsers drop the old cached LibreChat SPA from `surveil-me-not.com`
  - `/health` — Readiness probe
  - `/auth/*` — WorkOS AuthKit login/signup initiation (`getAuthorizationUrlWithPKCE`), `/auth/callback` (`authenticateWithCode`), `/auth/logout`
  - `/oidc/*` — Embedded `node-oidc-provider` (`/.well-known/openid-configuration`, `/jwks`, `/auth`, `/token`, `/me`, `/session/end`)
  - `/account/*`, `/api/account/*`, `/api/billing/*` — User Portal (credits, plan picker, Stripe checkout/portal, trial & subscriber top-ups, BYOK, chat export/delete, full-cascade account deletion, `/support` form)
  - `/webhooks/stripe` — Live Stripe webhook endpoint (raw body signature verification)
  - `/admin/*`, `/api/admin/*` — Public Admin & Support Panel (WorkOS AuthKit + `role === 'admin'` + mandatory TOTP 2FA step-up + rate limits + audit log)
- **Internal-only gateway listener (`:4001`, NEVER referenced in `Caddyfile`, reachable ONLY on `surveil_default` Docker bridge):**
  - `GET /v1/tier/{1,2,3}/models`
  - `POST /v1/tier/{1,2,3}/chat/completions` (SSE streaming via `undici`)
  - `POST /v1/embeddings` (for paid-only per-user RAG billing)
  - Optional future `POST /v1/search` + `POST /v1/extract` (if a non-native ZDR web search vendor is chosen)

### 2.2 WorkOS AuthKit + Sidecar OIDC Broker (`node-oidc-provider`)

```text
Browser ──► chat.surveil-me-not.com (LibreChat, OPENID_AUTO_REDIRECT=true)
               │ 1. OIDC Auth Request (PKCE S256)
               ▼
           surveil-me-not.com/oidc/auth (surveil-portal OIDC Provider)
               │ 2. No portal session? Redirect to /auth/login?interaction=<uid>
               ▼
           WorkOS AuthKit Hosted UI (signup / sign-in / email verify / reset / MFA / bot protection)
               │ 3. Auth code callback -> surveil-me-not.com/auth/callback
               ▼
           surveil-portal:
             - workos.userManagement.authenticateWithCode({ code, codeVerifier })
             - Upsert MongoDB `surveil_portal.accounts` keyed on immutable opaque `sub` (`usr_<rand>`)
             - Reject if account.status !== 'active'
             - Store WorkOS `sid` (from accessToken) for coordinated logout/revocation
             - Set first-party HttpOnly Secure SameSite=Lax portal cookie on surveil-me-not.com
             - Finish OIDC interaction -> issue OIDC code with `sub`, `email`, `email_verified`, `roles`
               │ 4. Redirect -> chat.surveil-me-not.com/oauth/openid/callback
               ▼
           LibreChat creates/updates User (`openidId = sub`, `role = ADMIN|USER` via OPENID_ADMIN_ROLE)
```

**Why brokering WorkOS AuthKit through `oidc-provider` is superior to wiring LibreChat directly to WorkOS:**
1. **Zero WorkOS lock-in for LibreChat:** LibreChat keys users on OUR opaque `sub` (`usr_<random>`). Future anonymous/email-less/passkey-only accounts or a different IdP never break existing LibreChat chat histories.
2. **No paid WorkOS custom Authentication API domain required for cookies:** Because `surveil-portal` exchanges codes server-side with `WORKOS_API_KEY` and sets its own first-party cookie on `surveil-me-not.com`, standard WorkOS AuthKit works reliably in production right away (custom `auth.surveil-me-not.com` / email CNAMEs remain optional branding upgrades; if added, keep those Cloudflare CNAMEs **grey-cloud / DNS-only**).
3. **Instant suspension & role control:** Suspending a user in `/admin` immediately revokes WorkOS sessions (`listSessions` + `revokeSession`), revokes OIDC grants, disables OpenRouter keys, and blocks gateway requests (`403`).
4. **Coordinated Logout:** LibreChat Sign Out (`OPENID_USE_END_SESSION_ENDPOINT=true`) -> `/oidc/session/end` -> clears portal session + redirects to `workos.userManagement.getLogoutUrl({ sessionId, returnTo: 'https://surveil-me-not.com/' })`.
5. **Email simplification:** WorkOS AuthKit natively handles signup email verification, password reset, and magic auth — removing Loops from the critical auth path (Loops can remain strictly optional for lifecycle/support notifications).

### 2.3 MongoDB `surveil_portal` Schema (Zero Extra DB Engine)

Hosted in the existing `surveil-mongodb` container under a **separate database name** (`mongodb://mongodb:27017/surveil_portal`), completely isolated from LibreChat's `LibreChat` database:

- `accounts`: `{ sub (unique), workosUserId (unique sparse), email (unique lowercase), emailVerified, displayName, role ('user'|'admin'), status ('active'|'suspended'|'deleted'), librechatUserId (sparse), openrouterKeyAlias (unique uuid), adminTotpSecretEnc, adminBackupCodeHashes, createdAt, updatedAt, lastLoginAt }`
- `entitlements`: `{ sub (unique), plan ('free'|'50'|'100'|'200'), status ('none'|'active'|'past_due'|'grace'|'disabled'|'canceled'|'review'), periodStart, renewsAt, grantMicroUsd, snapshotUsageMicro, usageMicro, keyHash, keyLimitMicroUsd, keyExpiresAt, graceUntil, flaggedForReview, byokEnabled, trialTopUpCount, trialKeyHash, trialLimitMicroUsd, trialUsageMicro, lastSyncedAt }`
- `stripe_links` *(isolated payment adapter — replaceable later for Stripe PII opt-out + transaction-ID claiming)*: `{ sub, stripeCustomerId, stripeSubscriptionId, priceId, lastEventCreatedAt, paymentRef }`
- `key_vault` *(AES-256-GCM encrypted with `SURVEIL_VAULT_KEY`, separate from LibreChat's `CREDS_KEY`)*: `{ sub, kind ('paid'|'free'|'trial'|'byok'), keyAlias, keyHash, secret, expiresAt, createdAt, rotatedAt }`
- `periods` / `topups` / `stripe_events` (idempotent webhook & top-up ledger)
- `oidc_payloads` (`node-oidc-provider` adapter collection with MongoDB TTL index on `expiresAt`)
- `privacy_receipts` (metadata-only gateway telemetry: `sub`, `tier`, `model`, `zdrRequested`, `status`, `errorCode`, `createdAt` — **zero prompts/responses**)
- `support_tickets` & `support_notes` (user support intake + internal admin notes keyed by `sub`)
- `admin_audit_logs` (append-only: `adminSub`, `targetSub`, `action`, `reason`, `meta`, `ip`, `createdAt`)

### 2.4 Free Tier ($1) + Paid Trial Top-Up Architecture

- **Subsidized Free Key (`surveil:free:{alias}`):**
  - Provisioned lazily on first Tier 1 chat for unsubscribed users.
  - Allowance: **`$1.00/month`** (`FREE_TIER_MONTHLY_USD=1`), calendar month reset (`limit_reset: 'monthly'`), assigned to `surveil:free` guardrail (10 eligible models, DeepSeek V4.1 Flash pinned first).
  - Protected by the **`$10/month`** global subsidized pool circuit breaker (`FREE_TIER_GLOBAL_USD=10`, summing only `surveil:free:*` keys).
- **Paid Trial Top-Up Key (`surveil:trial:{alias}`):**
  - Lets unsubscribed users who exhausted their `$1` trial purchase a one-time top-up (Stripe `mode: 'payment'`, **`$10.00` minimum up to `$200.00` maximum**, e.g., `$10` / `$25` / `$50` presets or custom `$10`–`$200`) to extend their trial before subscribing.
  - **All 3 privacy tiers unlocked:** Because the user funded this balance directly with real dollars (same `netProceedsMicro` 20% retention math), `surveil:trial:{alias}` has **no `surveil:free` guardrail** and grants access to **all 3 privacy tiers (Tier 1, Tier 2, Tier 3)** and the full paid catalog (including Tier 3 ZDR intersection) while remaining balance > 0.
  - **Why a separate key from `surveil:free:{alias}`:**
    1. **Exempt from the `$10/mo` global free-pool breaker** — paying trial users are never cut off by free-pool exhaustion.
    2. **No `limit_reset: 'monthly'`** — paid trial credits do not silently distort or vanish at month boundary (`limit_reset: null`).
    3. **Clean accounting & future cap:** Every top-up applies `netProceedsMicro`, idempotently raises `surveil:trial:{alias}` limit, logs to `topups`, and increments `entitlements.trialTopUpCount`. Enforcing a cap later is setting `TRIAL_TOPUP_MAX_COUNT=<N>`.
  - **Gateway key selection order:**
    1. Usable paid subscription -> BYOK key (if enabled) or `surveil:{alias}` (Tiers 1, 2, 3).
    2. Else if active `surveil:trial:{alias}` has remaining balance > 0 -> `surveil:trial:{alias}` (Tiers 1, 2, 3; exempt from `$10` free-pool breaker!).
    3. Else (Tier 1 only; Tier 2/3 return `403` upgrade prompt) -> `surveil:free:{alias}` (subject to `$1` user limit + `$10` global breaker; on exhaustion returns clear actionable message linking to `https://surveil-me-not.com/account` to **top up ($10–$200)** or **subscribe**).
  - When a trial-top-up user subscribes (`invoice.paid`), `surveil:trial:{alias}` (and `surveil:free:{alias}`) are retired cleanly (optionally rolling any unused trial remainder into the first subscription period's key limit).

### 2.5 Open-Source Audit Module (`src/audit/`)

Isolated inside `surveil-portal/src/audit/` with **zero imports** from billing, WorkOS, admin, or DB modules so it can be mirrored/published directly into the public `surveil-me-not` repository:
- `policy.ts` — Tier definitions (`1/2/3`), outbound header scrubbing (`HTTP-Referer`, `X-Title`, `X-OpenRouter-Title`, `X-Surveil-*`, `Cookie`, `Authorization`), outbound body scrubbing (deletes `provider`, `modelKwargs`, and **`user`**, closing LibreChat's default user-ID forwarding to OpenRouter!), authoritative `provider` policy injection (`data_collection: 'deny'`, `zdr: true`), and server-side DeepSeek non-thinking default.
- `catalog.ts` — Pure catalog filtering (text-chat only, no `:free`/`:batch`/`openrouter/*`), context-length ranking, Tier 3 `/endpoints/zdr` intersection, and free-model policy selection.
- `verify-tiers.ts` *(Phase 2)* — Live audit CLI verifying actual upstream routing behavior across all 3 tiers.
- `policy.test.ts` — Unit tests proving privacy invariants cannot be bypassed by client payloads.

### 2.6 Public Sidecar Admin & Support Panel (`https://surveil-me-not.com/admin`)

- **Defense-in-depth:** WorkOS AuthKit authentication -> server-side `account.role === 'admin'` -> **mandatory TOTP 2FA step-up** (4h idle / 12h max session; encrypted secret in `key_vault`) -> strict rate limiting -> CSRF protection -> `X-Robots-Tag: noindex, nofollow` + `Cache-Control: no-store` -> append-only `admin_audit_logs`. (Optional Cloudflare Access policy can layer in front anytime with zero code changes.)
- **Zero chat content access:** Admin panel never queries LibreChat `messages`, `conversations`, or file contents.
- **Capabilities:**
  - Unified User Directory & Detail View (WorkOS/OIDC `sub`, email/verified, role, status, Stripe plan/status/links, live OpenRouter key `limit`/`usage`/`remaining`/`expires_at`/`disabled` for paid/trial/free/BYOK, linked `librechatUserId`).
  - Actions: promote/demote admin (auto-synced to LibreChat on OIDC login), suspend/unsuspend (revokes WorkOS + OIDC + disables OpenRouter keys + blocks gateway), revoke all sessions, force-reconcile, rotate/re-provision OpenRouter key, emergency key disable/enable, goodwill limit comp (requires `reason`), clear `flaggedForReview`.
  - **Full-Cascade Account Deletion:** Cancels Stripe subscription -> deletes all OpenRouter keys (`surveil:*`) -> deletes WorkOS user -> deletes Loops contact (if configured) -> calls LibreChat `DELETE /api/admin/users/:id` (erasing chats/messages/files/vectors/sessions) -> marks/purges sidecar records -> logs audit record.
  - **Support Capabilities:** Authenticated `/support` intake form (attaches `sub`, plan, tier, recent metadata-only gateway error codes — never chat text) -> Admin ticket inbox + per-user `support_notes` + metadata-only `privacy_receipts` error viewer.
  - **Platform Health:** Prominent **`STRIPE LIVE` vs `STRIPE TEST`** banner, OpenRouter balance & management-key expiry countdown, `$10` free-tier pool meter + emergency kill switch + guardrail sync button, Stripe webhook event log, tier request/error counters.

---

## 3. VPS Server Setup & Outside-Docker Changes (`srv2090953` / `2.24.99.27`)

Verified directly via SSH on `srv2090953` (Ubuntu 24.04.5 LTS, Hostinger).

### 3.1 Live VPS Baseline Audit

| Dimension | Current Observed State | Action Required |
| --- | --- | --- |
| **Compute / Memory** | 1 vCPU, **3.8 GiB RAM, 0B Swap**; active stack uses ~864 MiB (~2.5 GiB available) | **Add 4 GiB swapfile** outside Docker so `docker compose build` never triggers OOM killer; retire `surveil-admin-panel` (−102 MiB RAM). |
| **Disk** | 48 GB total, 17 GB used, **31 GB free (36%)**; weekly Docker build/image prune crons exist in `/etc/cron.d/` | Configure `/etc/docker/daemon.json` log rotation (`max-size: 20m`, `max-file: 5`); clean stray `traefik-hs6i_traefik-letsencrypt` & anonymous volumes when ready. |
| **Public Listening Ports** | **`0.0.0.0:3080` (`surveil-api`) exposed publicly!** (`80`, `443`, `22` public; `127.0.0.1:3000` admin panel) | **Close port `3080` immediately** in `deploy-surveil.yml` (remove host mapping or bind `127.0.0.1:3080:3080`). Remember Docker's `DOCKER-USER` iptables bypass UFW for published ports — only Caddy may publish `80`/`443`! |
| **SSH & Firewall** | UFW `active`, `PasswordAuthentication no`, **BUT `PermitRootLogin yes`** in `/etc/ssh/sshd_config` and **`fail2ban` is `inactive`** | Add `/etc/ssh/sshd_config.d/99-surveil-hardening.conf` with `PermitRootLogin no` (after verifying `deploy` sudo + key auth), enable `fail2ban` (`sshd` jail), verify UFW allows only `22`, `80`, `443`. |
| **Cloudflare DNS & TLS** | `surveil-me-not.com` & `www` are Cloudflare-proxied (`104.21.58.239` / `172.67.166.67`). **`chat.surveil-me-not.com` has NO DNS record.** | Add Cloudflare `A` record `chat.surveil-me-not.com -> 2.24.99.27`. Set Cloudflare SSL/TLS to **Full (Strict)**. Disable Rocket Loader & Email Obfuscation on `chat.surveil-me-not.com/*`, `/oidc/*`, `/webhooks/*`. Keep any future WorkOS CNAMEs **grey-cloud (DNS-only)**. |
| **Reverse Proxy (Caddy)** | CLI one-liner: `caddy reverse-proxy --from surveil-me-not.com --to api:3080` (no `Caddyfile`) | Mount open-source `./Caddyfile:/etc/caddy/Caddyfile:ro` routing `surveil-me-not.com -> portal:4000`, `www -> 301`, `chat.surveil-me-not.com -> api:3080` (`flush_interval -1` for SSE). Never proxy internal gateway `:4001`. |
| **Private Repo Access** | Only `/home/deploy/surveil-me-not` exists (`staging` at `d8d7a93fe`) | Generate a dedicated read-only **GitHub Deploy Key** on VPS (`~/.ssh/surveil_portal_deploy`), add to private `fdpitney2000/surveil-portal` repo, add `~/.ssh/config` host alias `github-surveil-portal`, clone `/home/deploy/surveil-portal`. |
| **Backups** | **None** (`crontab -l` empty for `deploy`) | Install host-level systemd timer / cron running nightly encrypted `mongodump` (both `LibreChat` & `surveil_portal`) + `pg_dump` (when RAG active) -> offsite Cloudflare R2 / Backblaze B2 via `restic` or `age` + `rclone`, with a tested restore drill before live Stripe launch. |
| **Idle Services** | `surveil-rag_api` (169M) & `surveil-vectordb` (29M) running idle without `RAG_API_URL`; `surveil-admin-panel` (102M) running | Retire `surveil-admin-panel` once `/admin` is live; keep RAG profile off until Phase 5 RAG wrapper is deployed. |
| **External Monitoring** | None observed | Add external uptime pings on `https://surveil-me-not.com/health` and `https://chat.surveil-me-not.com/health`, plus alerts on backup failure and OpenRouter management-key expiry. |

### 3.2 Host-Level Setup Commands (Outside Docker — Run via SSH with `sudo`)

1. **Swapfile (4 GiB) + swappiness:**
   ```bash
   sudo fallocate -l 4G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
   echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
   echo 'vm.swappiness=10' | sudo tee /etc/sysctl.d/99-surveil.conf && sudo sysctl --system
   ```
2. **Docker log rotation (`/etc/docker/daemon.json`):**
   ```json
   { "log-driver": "json-file", "log-opts": { "max-size": "20m", "max-file": "5" } }
   ```
   *(Reload/restart docker during a brief maintenance window.)*
3. **SSH hardening + `fail2ban` + UFW verification:**
   ```bash
   echo 'PermitRootLogin no' | sudo tee /etc/ssh/sshd_config.d/99-surveil-hardening.conf
   sudo sshd -t && sudo systemctl reload ssh
   sudo systemctl enable --now fail2ban
   sudo ufw status verbose
   ```
4. **Private repo deploy key on VPS (for `surveil-portal`):**
   ```bash
   ssh-keygen -t ed25519 -f ~/.ssh/surveil_portal_deploy -N "" -C "vps-deploy-surveil-portal"
   # Add ~/.ssh/surveil_portal_deploy.pub as read-only Deploy Key in GitHub -> fdpitney2000/surveil-portal
   ```
5. **Nightly encrypted backups:** Install `restic` (or `age` + `rclone`), deploy `/usr/local/bin/surveil-backup.sh` + systemd timer, run one backup and verify restore locally.

---

## 4. Implementation Phases

- **Phase 0 (DONE) — Repo Setup:** Created `/Users/fdp/surveil-portal` (TypeScript, Express 5 dual-listener `:4000` public + `:4001` internal gateway, AES-256-GCM vault, isolated open-sourceable `src/audit/` privacy policy/scrubbing/catalog module + tests, MongoDB `surveil_portal` schema/index bootstrap, `Dockerfile`, `.env.example`, passing build & unit tests).
- **Phase 1 — WorkOS AuthKit + Embedded OIDC IdP + Landing/SW Shim:** Wire `@workos-inc/node` (`getAuthorizationUrlWithPKCE`, `authenticateWithCode`, `getLogoutUrl`, `revokeSession`, `deleteUser`), `oidc-provider` with MongoDB TTL adapter at `/oidc`, `home.html` at `/`, `/sw.js` cleanup shim. Verify locally end-to-end with LibreChat OIDC auto-redirect, `role === 'ADMIN'` sync, and coordinated logout.
- **Phase 2 — OpenAI-Compatible Privacy Gateway, Key Vault, `$1` Free Tier & Trial Top-Up Key Routing:** Port OpenRouter client/guardrails/money/period/reconciler into `surveil-portal`, implement `/v1/tier/{1,2,3}/models` & SSE `/v1/tier/{1,2,3}/chat/completions` using `src/audit/` policy/scrubbing, opaque key aliases, lazy `$1` free key + `$10` circuit breaker, and `surveil:trial:{alias}` routing. Verify via LibreChat `librechat.yaml` custom endpoints + `verify-tiers`.
- **Phase 3 — Live-Stripe Billing Portal & Account Self-Service:** Port Stripe checkout/portal/webhook (decoupled `accounts`/`entitlements`/`stripe_links`), add **Trial Top-Up** (`mode=payment`, `surveil:trial:{alias}`, `trialTopUpCount`) + **Subscriber Top-Up** + **BYOK**, build `/account` UI (credits, plans, top-ups, BYOK, export/delete, full-cascade account deletion, `/support` form).
- **Phase 4 — Public Admin & Support Panel (`/admin`):** Mandatory TOTP 2FA step-up, user search/detail, suspend/unsuspend, role management, key rotate/disable/goodwill comp, full-cascade deletion (WorkOS + Stripe + OpenRouter + LibreChat `DELETE /api/admin/users/:id`), support tickets/notes, metadata-only gateway error viewer, platform health & `LIVE`/`TEST` Stripe banner, immutable `admin_audit_logs`.
- **Phase 5 — Per-User Paid-Only RAG Wrapper:** Implement `/v1/embeddings` on internal `:4001` listener + ~30-line `rag_api` Python JWT->header forwarding wrapper image; live-test OpenRouter embedding billing + ZDR embedding availability; wire into `deploy-surveil.yml`.
- **Phase 6 — Strip & Open-Source Thin `surveil-me-not` Repo:** Remove all migrated Surveil backend/auth/landing/billing code from `surveil-me-not`, retain ONLY Option A minimal patches (`PATCHES.md`) + open-source `librechat.yaml`, `Caddyfile`, `deploy-surveil.yml`, and synced `audit/` module. Run upstream merge dry-run.
- **Phase 7 — VPS Hardening & Live-Stripe Beta Cutover:** Apply §3 VPS outside-Docker hardening (swap, close port `3080`, SSH/fail2ban, Cloudflare DNS for `chat.surveil-me-not.com` + Full Strict TLS, deploy key, nightly encrypted backups), initialize fresh production DBs, cut over to live Stripe keys/prices/webhooks, retire `surveil-admin-panel`, run full production E2E smoke test.

---

## 5. Minor Items to Confirm Before Phase 1/3 Coding

1. **GitHub remote:** Create empty private repo `fdpitney2000/surveil-portal` on GitHub so we can push `main` and wire the VPS deploy key.
2. **WorkOS AuthKit credentials:** Add `WORKOS_API_KEY` and `WORKOS_CLIENT_ID` to `/Users/fdp/surveil-portal/.env` when ready for local Phase 1 verification (never paste keys in chat).
3. **Trial top-up amounts & model scope:** Confirm trial top-up preset(s) (e.g., `$5` and `$10` one-time packs using the same `netProceedsMicro` 20% retention formula) and confirm trial top-ups stay on **Tier 1 (`Max Model Selection`) only** (either the 10-model `surveil:free` catalog or full Tier 1 models — Tier 2/3 remain paid-subscription only).
4. **VPS sudo hardening:** When ready to run the host-level commands in §3.2 (swapfile, SSH `PermitRootLogin no`, `fail2ban`, UFW check), run them in your SSH session since `sudo` requires your password.
