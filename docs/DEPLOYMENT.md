# Publish FlowPilot

## Push the prepared Git history

Create an empty public GitHub repository in your account. Leave the README, license and .gitignore initialization unchecked so the repository accepts the existing local history. In the project directory run the following, substituting the actual URL:

```sh
git status
git remote add origin https://github.com/YOUR-ACCOUNT/YOUR-REPOSITORY.git
git push -u origin main
```

If your checkout already has an origin, inspect `git remote -v` and use the intended repository. The first push starts the GitHub Actions lint, integration-test and production-build workflow. Check its result in the Actions tab.

## Host the complete application

Use an always-on Linux machine with Docker, HTTPS termination, outbound internet access and a persistent local disk. An existing machine works without a new paid service. The repository includes a multi-stage Dockerfile. One container runs the API and worker as separate processes and serves the frontend from the same origin. A host reboot should restart the container. Fresh model setup requires HTTPS access to Hugging Face.

Free Render web services sleep after idle periods, and persistent disks require a paid service. The submitted single-host configuration needs durable disk and an active worker. A sleeping or ephemeral instance cannot guarantee ongoing 15-minute audits or retain local accounts. [Render free instance limits](https://render.com/docs/free) · [Render persistent disks](https://render.com/docs/disks)

On your hosting machine, clone the repository and create a private `.env` from `.env.example`. Set these deployment values:

```dotenv
NODE_ENV=production
HOST=0.0.0.0
PORT=3000
APP_ORIGIN=https://YOUR-PUBLIC-HOST
DATA_DIR=/app/data
BILLING_PROVIDER=mock
AI_PROVIDER=local
RESET_MAILBOX=/app/data/reset-mailbox.jsonl
```

Build and start:

```sh
docker build -t flowpilot:assessment .
docker volume create flowpilot-data
docker run -d --name flowpilot --restart unless-stopped \
  --env-file .env -p 127.0.0.1:3000:3000 \
  -v flowpilot-data:/app/data flowpilot:assessment
docker logs -f flowpilot
```

Point your HTTPS reverse proxy at `127.0.0.1:3000`. For example, a Caddy site block can use `reverse_proxy 127.0.0.1:3000`. Configure DNS and HTTPS for the same hostname used by APP_ORIGIN. Use `/api/health` as the database readiness probe. Monitor worker logs and due runs separately.

Create the hosted reviewer account with `docker exec flowpilot npm run demo`. Retrieve the generated login from `/app/data/reviewer.txt` privately and verify it in a fresh browser. Local and hosted installations have separate data. Create, pause and resume a site, check its history, exercise checkout and confirm model recommendations before sharing links.

## Activate optional Stripe test billing

1. In a Stripe sandbox create recurring monthly Pro and Business prices. Configure customer portal plan switching and cancellation for both products.
2. Set BILLING_PROVIDER=stripe, STRIPE_SECRET_KEY, STRIPE_PRO_PRICE_ID and STRIPE_BUSINESS_PRICE_ID. Use a test secret key.
3. Register `https://YOUR-PUBLIC-HOST/api/stripe/webhook` and set STRIPE_WEBHOOK_SECRET to that endpoint's signing secret. Subscribe to checkout.session.completed, customer.subscription.created, customer.subscription.updated, customer.subscription.deleted, invoice.paid and invoice.payment_failed.
4. For local forwarding use `stripe listen --forward-to localhost:3000/api/stripe/webhook` and that CLI session's signing secret. Restart the API after changing configuration.
5. Use Stripe's successful test card `4242 4242 4242 4242`, any future expiry and any valid-format CVC. Verify entitlement changes in the app and webhook deliveries in Stripe. The default mock gateway simply uses **Pay in test mode** or **Simulate failure**. [Stripe testing](https://docs.stripe.com/testing)

## Troubleshooting

| Symptom | Check |
|---|---|
| First launch stops at model setup | Verify outbound access, writable disk and model download. Retry npm run setup:model. |
| Login succeeds then session disappears | Verify HTTPS, production cookie settings and the exact APP_ORIGIN. |
| Request origin rejected | Open the app on the configured scheme, hostname and port. |
| Website rejected | Check DNS, destination address, redirect chain, status and HTML content type. |
| Run stays queued | Ensure the worker uses the same DATA_DIR and can write to it. Check enabled account and active site. |
| AI pending or retrying | Check plan eligibility, worker logs, model files or remote quota. The saved report remains available. |
| Site state disappears after restart | Confirm the same volume is mounted on /app/data. |

Back up the database with SQLite's backup mechanism or stop the processes before copying the whole data directory, including WAL state and the signing key. A database reset is unnecessary during normal deployment.

## Razorpay Test Mode (India)

1. In the Razorpay **Test Mode** dashboard generate a test key pair. Create two distinct monthly INR subscription plans for Pro and Business. Free is managed inside FlowPilot.
2. Copy the five `RAZORPAY_*` entries from `.env.example` into your private `.env`. Fill the key pair, both plan IDs and a separately chosen webhook signing secret. Set `BILLING_PROVIDER=razorpay` and restart the API. The server checks the test-key prefix at startup.
3. Register **https://YOUR-PUBLIC-HOST/api/razorpay/webhook** in the test dashboard with the same webhook secret. Subscribe to all available subscription lifecycle events, including activated, charged, updated, pending, halted, paused, resumed, completed and cancelled. Use a reachable HTTPS deployment for webhook testing.
4. Sign in with a fresh Free account. Choose Pro and authorize using the subscription link and a Razorpay **test card** from the guide below. Return to Plans & billing. Verify the webhook received a 200 and the app shows Pro. A provider-created checkout by itself keeps Free entitlements.
5. Choose Business on the active subscription to request an immediate plan change. Select Free to cancel immediately. The test dashboard can simulate a failed renewal and recovery. Pending, halted, paused and terminal subscriptions receive Free limits. Replayed and delayed callbacks reconcile against the current provider subscription.
6. For a hosted reviewer, share the test instructions and hosted login privately. Keep merchant keys and the webhook secret on the server. Each new test subscription is configured for up to 12 monthly charges at the amount set in its Razorpay dashboard plan.

[Razorpay subscription test cards and scenarios](https://razorpay.com/docs/payments/subscriptions/test/) · [Subscription API](https://razorpay.com/docs/api/payments/subscriptions/create-subscription/)
