# PDF requirement coverage

| Requirement | Implementation and verification |
|---|---|
| Email/password registration, login, rotating and revocable sessions | Express auth module, bcrypt, JWT and hashed refresh families. HTTP tests cover duplicate signup, invalid credentials, rotation, replay and logout. |
| Single-use expiring resets and roles | Mock reset mailbox, atomic reset, admin list and disable endpoints. Tests cover expiration, replay, session revocation and account disabling. |
| Free, Pro and Business quotas, schedule and AI | Transactional server-side enforcement at site save, scheduling and AI claim. Tests include a 40-site Business downgrade, schedule bypass prevention and Free AI exclusion. |
| Payment success, change, failure, cancel and verified sync | Working mock checkout and signed callbacks. Stripe signature and synchronization tested using the real SDK and a fixture subscription service. Razorpay Test Mode also supports hosted subscription links, plan changes, cancellation and signed callbacks. Its HTTP integration tests use fixture provider responses. Hosted Stripe and Razorpay checkout need merchant test credentials. |
| Real URL validation and measurements | Bounded HTTP requests and DNS validation before save. Crawler visits at most six eligible pages, samples links and records the PDF's minimum measurements. Real results in docs/live-audits.json. |
| Reports and failures | Stored JSON with category scores, overall score, evidence and issues. Failure reasons, attempts and timestamps appear in run history. |
| Idempotent background processing, retry and priority | Separate worker, unique slot, leases, fenced updates, bounded backoff and Business priority. Tests cover expiry recovery, duplicate scheduling, pause, disable and downgrade. |
| Real AI after audit | Pinned MiniLM model runs locally on structured findings. Real recommendation output for all three evidence sites. Optional OpenRouter adapter tested with deterministic responses. |
| Dashboard screens, loading, pending, error and mobile states | React registration, billing, site list/edit, detail/history/report/AI, admin and settings. Browser walkthrough exercised the connected journey and five widths from 320 to 1440 pixels. |
| Local setup, README, decisions and security | README.md, DECISIONS.md, SECURITY.md and docs directory. |
| Meaningful commits and CI | Local main branch and GitHub Actions workflow for push and pull requests. [Hosted CI runs](https://github.com/Sohamsurve/SEO-Agent/actions). |
| Test account and recording | Private generated credentials in data/reviewer.txt on this machine. docs/FlowPilot-demo.mp4 contains the narrated walkthrough. Seed a separate account on the deployed instance. |
| Live URL, public repository and email | Public repository and recording links are available. The owner will deploy the app. Follow docs/DEPLOYMENT.md and fill the links in docs/SUBMISSION.md. |

## Final local verification

- All 20 deterministic tests passed. Lint and the Vite production build passed.
- A clean Linux Docker build installed from the lockfile. On first launch the container downloaded the pinned model, created a new database, and started the API and worker.
- The Playwright walkthrough passed against the clean container with real website validation, crawl and local inference. It verified signup, login, Pro checkout, billing history, creating and editing a website, a completed report, recommendations, pause/resume and admin-route restriction. Dashboard width checks passed at 320, 375, 768, 1024 and 1440 pixels.
- The local reviewer credentials were tested against the running host application. Saved results were Example Domain 86/100, IANA 90/100 and Debian 93/100. Scores describe those specific runs.
- The runtime dependency audit reported zero known vulnerabilities at verification time. The MP4 decoded successfully with both video and narration tracks.
- Hosted Stripe checkout, hosted OpenRouter inference and public deployment require the owner's external setup. The verified assessment path uses mock checkout and real local inference.
