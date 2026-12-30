# Engineering decisions

## Three hardest trade-offs

1. **Reproducible local persistence and job recovery.** The API and worker share one SQLite database with WAL, unique constraints and short write transactions. That provides atomic billing changes, slot allocation and lease claims on a fresh laptop without installing MongoDB, Redis or a queue daemon. SQLite and the persistent job table replace MongoDB/Mongoose and Agenda. Both processes must use the same durable local filesystem. Multiple independent replicas with separate disks would diverge.
2. **Real measurement within a small crawl budget.** A run reads robots.txt and the sitemap, then requests the homepage and up to five additional eligible page URLs. It records response status, bytes, HTTP elapsed time, headings, metadata, alt attributes, links and schema evidence. Static HTML parsing keeps runs bounded. JavaScript-rendered content and browser rendering metrics fall outside this measurement. Missing alt and explicitly empty alt are separate counts because empty alt can be correct for decorative images.
3. **Useful AI without accounts, quota or a credit card.** A real quantized all-MiniLM-L6-v2 encoder embeds structured issue titles and remediation descriptions. Mean pooling and length normalization produce vectors. Cosine similarity selects an action from a reviewed library. This retrieval approach is repeatable, works offline after one download and can only suggest actions in the library. The optional OpenRouter provider produces free-form actions from validated JSON. Both read findings after the report commits. AI failure has independent retry state. [Local model](https://huggingface.co/Xenova/all-MiniLM-L6-v2)

## Stack and product scope

React and Vite serve the dashboard and landing page from Express on the same origin. A single public origin simplifies secure cookies and deployment. We used CSS and Lucide icons for the interface and Node's test runner for API integration. The HTML parser is parse5, the recommendation runtime is ONNX WebAssembly, and outbound requests use Node's HTTP transports so DNS validation can pin the actual connection. These choices remove unnecessary renderer, selector and native inference dependencies. The assessment's suggested Next.js, Tailwind and Cheerio are optional stack choices.

The default gateway is deliberately labelled **mock**. It offers success, failure, plan changes and cancellation through an authenticated mock checkout. Stripe test Checkout and Billing Portal are alternate integrations. Provider calls need the owner's test keys. Reset email uses a development console or a private production mailbox. The local AI and website measurements use real inputs. PageSpeed and Core Web Vitals, transactional email delivery, product analytics and multi-region hosting are outside this implementation.

## Billing and entitlements

All amounts shown are demonstration monthly prices. Actual Stripe charges use the configured recurring price IDs. Mock orders belong to an account, expire after 30 minutes and have an immutable target plan. The gateway signs callback bytes with HMAC. Verification and consumption precede the entitlement update. A duplicate order is a no-op. If a more recent checkout already completed, a delayed older one cannot change the plan.

Stripe requires an `sk_test_` key. Raw webhook bytes reach the official signature verifier before JSON parsing. Recognized subscription, invoice and checkout callbacks are resolved against the customer's current subscriptions. An observed event count acts as a revision check across the external read. A concurrent update makes the handler return a retryable error. The event ID, entitlements and site adjustments commit together. The browser return URL displays status only. [Stripe webhook documentation](https://docs.stripe.com/webhooks)

Active and trialing Stripe subscriptions receive their mapped plan. Other states fall back to Free. A mock payment failure immediately falls back to Free. A scheduled Stripe cancellation retains paid access through the active period. A cancellation that has become effective preserves all reports, pauses active sites beyond the new limit in ascending site-ID order, and raises short intervals to the new minimum. Outstanding incompatible runs are invalidated. Existing paused sites stay paused after an upgrade until explicitly resumed.

## Job safety and recovery

The scheduler and HTTP process run independently. A transaction advances the next due time and inserts at most one row for each site revision and scheduled timestamp. The uniqueness constraint also holds across restarts. An existing outstanding audit coalesces elapsed slots for that site. After downtime the scheduler processes the overdue slot and resumes from the current time. The run history records executions, including retries in the attempt count.

Claiming selects a due job, prioritizes Business, then assigns a random lease token in the same transaction. The lease renews every 30 seconds and expires after ten minutes. Every completion checks that token. A recovered worker may repeat remote GET requests, while exactly one current claim can publish the report. Failures back off by 30 and 60 seconds before the third failed attempt becomes terminal. Completed reports queue eligible AI work atomically. Updating settings, disabling an account and changing entitlements invalidate incompatible work. A paused or disabled site cannot be claimed.

## Scoring

Each page can contribute a finding of a given type once. High, medium and low severity cost 25, 15 and 7 points respectively. For each category, divide the total penalty by the number of analyzed pages, round it, subtract it from 100 and floor at zero. Overall health is the rounded mean of performance, SEO, accessibility and content. Missing robots and sitemap are site-level SEO findings. Sample broken links affect content. HTTP elapsed time includes DNS, redirects and body transfer, with a threshold of 1,500 ms. Other performance thresholds are 250,000 HTML bytes and more than 20 external scripts. The score is a transparent heuristic for comparing runs.

## Session rotation

Passwords use bcrypt. A 15-minute JWT refers to a revocable family. Refresh secrets are random opaque values stored as hashes with seven-day expiry. One immediate transaction consumes the old secret and installs the replacement. Reuse deletes the whole family. Logout removes it, and password reset or account disable also invalidates sessions. The browser coalesces simultaneous refresh requests within a tab.

## Scaling to 10,000 users

Capacity depends on sites per account, schedules, response latency and pages per crawl. For example, 10,000 accounts with one hourly site imply about 2.8 audits per second before retries. At six HTML requests per audit that is about 17 page requests per second, plus robots and sitemap requests. These are workload assumptions, not benchmarks.

The first expected bottleneck is the single crawler waiting on remote hosts. Split the due-site scheduler, bounded crawl workers and inference workers. Move the transactional queue and account storage to a shared database before using independent hosts. Partition jobs by due time and shard, retain unique slot keys and fenced claims, and enforce shared per-origin concurrency and delay limits. Bulkhead AI workers and cap queue depth so remote model rate limits cannot stall report ingestion.

Add composite indexes for tenant/site history and queue eligibility. Archive large per-page evidence to object storage with retention policies. Cache robots and sitemap responses with bounded TTLs. Track queue age, lease recoveries, per-domain errors, AI retries, database lock waits and disk usage. Rate-limit enrollments and apply backpressure when overdue work accumulates. Benchmark using measured page distributions before choosing worker counts.

## Razorpay test billing

The India-focused provider creates a Razorpay subscription through the authenticated REST API and redirects the owner to its hosted subscription link. The merchant configures two monthly INR plans. FlowPilot binds each subscription to a private checkout reference and its local owner. Repeat checkout can reuse an uncompleted subscription. Plan changes and cancellation act on that same provider subscription. Signed subscription events trigger an authenticated read of Razorpay's latest state before the existing entitlement transaction runs. A raw-payload digest deduplicates replay, and a local revision prevents concurrent reads from overwriting newer state. Only active subscriptions receive paid features. The default credential-free mock remains available for local evaluation.
