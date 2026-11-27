# DailyFlow

Habits, daily planner, routines, goals, money, calendar, journal and analytics, with accounts, reminders, exports and subscriptions.
Node 22.5+, **no npm dependencies**. `npm start` then open http://localhost:3000.

## What's inside
| Path | Purpose |
|---|---|
| `server.js` | HTTP API, auth, billing, static hosting |
| `lib/mail.js` | Email providers (Resend, SendGrid, Postmark) and branded templates |
| `lib/analytics.js` | Time-zone-aware analytics shared by exports and reminders |
| `lib/exports.js`, `lib/pdf.js` | CSV builders and a dependency-free branded PDF writer |
| `lib/reminders.js` | Reminder content + minute-by-minute email scheduler |
| `public/index.html` | The app UI |
| `tests/` | API tests (Node) and browser tests (Python Playwright) |

## Features and how they behave
**Email verification.** Signup sends a one-time link (24 h, stored hashed). Unverified users can use the basic app but not the journal, exports, or checkout. Resend has a 60 s cooldown.
**Password reset.** "Forgot password" sends a one-hour, single-use link. Resetting signs the user out of every device. The response never reveals whether an account exists.
**If email is not configured** nothing pretends to send: verification is not required (otherwise users would be locked out), "Forgot password" and "Resend" return a clear "not configured" message, and email reminders are disabled in Settings.
**Reminders.** Daily habits, routines, goals and planner, each with an on/off and a custom time; plus any habit's own reminder time. Time zone follows the user's device. Channels: in-app (bell menu), browser notifications, and email.
**Exports.** Planner, habits, goals, routines, money, calendar, journal, analytics report. CSV (all users; journal/report Pro) and branded PDF (Pro). Always scoped to the signed-in user; spreadsheet-formula injection is neutralised.

## Plans
| | Free | Pro | Premium |
|---|---|---|---|
| Habits, planner, routines, money, calendar, reminders, CSV export | yes | yes | yes |
| Goals | 3 (server-enforced) | unlimited | unlimited |
| Journal, journal/report export | no (server) | yes | yes |
| PDF exports | no (server) | yes | yes |
| Advanced analytics page | no (UI only) | yes | yes |
| Premium routine templates | no (UI only) | no | yes |

## Configure (see `.env.example`)
1. **Email**: choose a provider, verify your sender domain with it, set `EMAIL_PROVIDER`, `EMAIL_FROM`, and the API key.
2. **Stripe**: create recurring Pro and Premium Prices, set the three Stripe variables, add a webhook for `checkout.session.completed` and `customer.subscription.created|updated|deleted`, enable the Customer Portal. Plans change only from signature-verified webhooks. Prices shown on the Plans page ($6/$12) are placeholders in `server.js`; Stripe's Prices decide what is charged.
3. HTTPS in front of the app.

## Deploy
    docker build -t dailyflow .
    docker run -d -p 3000:3000 -v dailyflow-data:/data --env-file .env dailyflow
Back up the `/data` volume (SQLite, WAL mode). Existing v1 databases migrate automatically on start. One instance only (SQLite and the in-process scheduler); for more, move to Postgres and run the scheduler on one node.

## Tests
    npm test                      # API tests: verification, reset, exports, isolation, reminders, no-email mode (in-memory DB)
Browser tests (need Python `playwright` + Chromium). Use a fresh DB each time:
    DB_PATH=t.db PORT=3222 node server.js &  python3 tests/e2e_free.py
    # promote the test user to simulate a subscription, then:  python3 tests/e2e_paid.py
    EMAIL_PROVIDER=console DB_PATH=e.db PORT=3444 node server.js > /tmp/srv3.log &  python3 tests/e2e_new.py

## Known limitations
- Browser notifications only appear while a DailyFlow tab is open (no push service). Email reminders cover the closed-app case.
- PDF uses standard fonts: characters outside Latin-1 (e.g. Chinese, Arabic, emoji) print as "?" and the rupee sign prints as "INR". CSV is full UTF-8.
- Real email delivery and Stripe were not exercised in development (no credentials/network). Only the request formats are implemented; test with your own accounts before launch.
- Reminder emails are checked once a minute with a 5-minute catch-up window; a server that is down longer skips that day's reminder.
- Insights and Premium templates are gated in the browser only.
- No email-change flow, 2FA, or account lockout beyond IP rate limits.


## Dashboard Customization & Custom Templates
- **Dashboard Customization:** Users can show/hide widgets, reorder them, save preferences to their account, and restore the default dashboard layout.
- **Custom Routine Templates:** Users can create, save, edit, delete, and reuse custom routine templates (`Free`: 1 template, `Pro`: up to 25 templates, `Premium`: unlimited + built-in Premium templates), enforced on both client and server.

## Commercial Deployment & Legal Readiness (India, USA, Germany)
- Configure HTTPS in front of port `3000` (`NODE_ENV=production` enables `Secure` cookies and disables console email mode).
- Back up `/data/dailyflow.db` using SQLite online backup (`VACUUM INTO`) rather than raw file copy during writes.
- Set `STRIPE_PRICE_PRO_MONTHLY`, `STRIPE_PRICE_PRO_YEARLY`, `STRIPE_PRICE_PREMIUM_MONTHLY`, and `STRIPE_PRICE_PREMIUM_YEARLY` in `.env` and point Stripe webhooks to `POST {APP_URL}/api/billing/webhook`.
- Review the Privacy Policy, Terms & Conditions, and Refund & Cancellation Policy templates for local compliance (GDPR in Germany/EU, DPDP Act in India, and US consumer/auto-renewal rules).


## Security, Email & Commercial Launch Notes
- **Authentication & Sessions:** Passwords hashed with per-user random salt (`scrypt`); `df_sid` session cookie uses `HttpOnly`, `SameSite=Strict`, `Path=/`, and `Secure` in `NODE_ENV=production`; SHA-256 hashes stored server-side.
- **Rate Limiting & Proxy:** Set `TRUST_PROXY=1` only behind a trusted reverse proxy that overwrites `X-Forwarded-For`.
- **Email & Billing Verification:** Email verification, password reset, reminder emails, Stripe checkout/portal/cancel, and webhook signature verification are implemented in code, but live external delivery and Stripe test-mode transactions require real credentials and a runtime environment with Node 22.5+ and Playwright.
- **Legal Review Flag:** The included Privacy Policy, Terms & Conditions, and Refund & Cancellation Policy templates are starting drafts and require review by qualified legal counsel for India (DPDP Act), the USA, and Germany (GDPR / EU consumer rules) prior to commercial launch.
