# FlowPilot

FlowPilot schedules website audits and turns the results into page-specific improvements. A reviewer can register, upgrade through a test checkout, add a public website and watch the background worker produce a report and AI recommendations. The default setup uses local storage, a real offline model and a mock payment gateway. It requires no API keys.

![Workspace after a real IANA audit](docs/workspace.png)

[Watch the narrated walkthrough (2 min 19 sec)](docs/FlowPilot-demo.mp4) · [Engineering decisions](DECISIONS.md) · [Assessment coverage](REQUIREMENTS.md) · [Publication instructions](docs/DEPLOYMENT.md)

## Run locally

Install Node.js 22.16 or newer on the Node 22 release line and npm. From the project root run:

```sh
npm ci
npm start
```

Open **http://localhost:3000**. The first launch downloads approximately 23 MB of pinned model files from Hugging Face, builds the UI, creates a SQLite database and starts both the HTTP server and a separate worker. Subsequent launches reuse the files in `data/`. Website validation and audits require outbound DNS, HTTP and HTTPS. The application creates its own signing key on first run.

To try the reviewer workspace on this machine, open `data/reviewer.txt` for the generated credentials. On a fresh installation, run the following command in a second terminal to create a Pro reviewer account and schedule genuine audits. The reviewer account is for assessment use. Each installation generates a different password.

```sh
npm run demo
```

For the full registration journey, create a new account. Pick **Plans & billing → Select Pro → Pay in test mode**. Add a website such as `https://www.iana.org/` and open its detail screen. The worker polls every two seconds. The detail screen refreshes automatically. Use the evidence section to inspect the actual HTML measurements behind each score.

## Features

| Plan | Active sites | Shortest interval | AI | Queue |
|---|---:|---|---|---|
| Free | 1 | Daily | Audit only | Standard |
| Pro | 10 | Hourly | Included | Standard |
| Business | Unlimited | 15 minutes | Included | Priority |

The API enforces these limits. Upgrades take effect after the billing callback. A downgrade preserves history, keeps the oldest eligible sites active, pauses excess sites and adjusts incompatible schedules.

Accounts support registration, login, logout, rotating sessions and single-use password resets. Development reset links appear in the API terminal. Production uses a private mock mailbox file. To give a registered account the administrator role, run `npm run admin -- your-account@example.com` on the host, then sign in again. The Admin screen lists accounts and enables or disables access.

Website management includes URL validation, editing, pause, resume, deletion, next scheduled audit, run history, category scores, page evidence and AI recommendation status. Scores derive from fetched pages. Failed requests and blocked crawls produce explicit run states.

## Commands

| Command | Purpose |
|---|---|
| `npm start` | Start the built app and worker, building the UI if missing |
| `npm run dev` | Rebuild the UI and launch both processes |
| `npm run build` | Produce static React assets in dist |
| `npm run api` / `npm run worker` | Run services separately against the same DATA_DIR |
| `npm run setup:model` | Download the pinned local model |
| `npm run lint` / `npm test` | Run static checks and isolated API, billing, job and crawler tests |
| `npm run test:e2e` | Exercise a running local instance in Chrome, including a real IANA audit |
| `npm run demo -- https://www.debian.org/` | Add another real website to the reviewer workspace |

The browser test uses installed Google Chrome on macOS. On another system, set `CHROME_PATH` to the Chrome executable or run `npx playwright install chromium`. It creates a disposable ordinary account, then uses mock checkout. CI runs deterministic tests without external services.

## Technology and configuration

React, Vite, Express, Node.js, SQLite in WAL mode, parse5, ONNX Runtime, a quantized MiniLM encoder, Playwright and the Node test runner. The assessment allows documented stack changes. SQLite makes the whole assignment reproducible with one local database file. The deployment requires durable storage and a long-running worker. See [DECISIONS.md](DECISIONS.md).

Copy `.env.example` to `.env` for overrides. Set `APP_ORIGIN` to the exact browser origin, and set `PORT` to its local listening port. `DATA_DIR` holds accounts, sessions, jobs, audit evidence and model files. Keep it private. For India, set `BILLING_PROVIDER=razorpay` after configuring the five Razorpay test settings and public webhook. Stripe test billing is also available. Set `AI_PROVIDER=openrouter`, `OPENROUTER_API_KEY` and a free `AI_MODEL` to use the optional remote generation provider.

## Verification and handoff

The saved live evidence contains Example Domain (1 page), IANA (6 pages) and Debian (6 pages). Each report includes the UTC timestamp, URLs, measurements, scores, findings and local-model recommendations. The recorded session demonstrates a separate real IANA run. Results can change as remote sites change. [Live audit evidence](docs/live-audits.json)

[Security and limitations](SECURITY.md) · [Architecture](docs/ARCHITECTURE.md) · [API](docs/API.md) · [Deployment and payment gateway setup](docs/DEPLOYMENT.md) · [Submission draft](docs/SUBMISSION.md)
