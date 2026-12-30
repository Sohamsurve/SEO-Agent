# HTTP API

All routes begin with `/api`. Use JSON for request bodies and include `X-FlowPilot: 1` on mutations. Authenticated requests use the same-origin cookies returned by login or signup. The signed Stripe webhook takes raw JSON bytes and a Stripe-Signature header. Errors are JSON objects with an error string.

| Method | Path | Action |
|---|---|---|
| GET | /health | Database readiness |
| POST | /auth/signup | Create Free user with name, email and password |
| POST | /auth/login | Issue a session for email and password |
| POST | /auth/refresh, /auth/logout | Rotate or revoke session |
| POST | /auth/forgot | Request a reset using email |
| POST | /auth/reset | Consume token and set password |
| GET | /me | Read account, role and plan |
| GET | /admin/users | List accounts as admin |
| PATCH | /admin/users/:id | Set disabled boolean |
| GET, POST | /sites | List owned sites or create with name, url and minutes |
| GET, PATCH, DELETE | /sites/:id | Read history, update name/url/minutes/active, or delete site and history |
| GET | /sites/:id/runs/:run | Read run, report and entitled AI output |
| GET | /billing | Read provider and recent billing history |
| POST | /billing/checkout | Choose plan and receive checkout URL |
| GET, POST | /billing/checkout/:id | Inspect mock order or submit paid/failed outcome |
| POST | /stripe/webhook | Verify provider event and reconcile entitlements |

Creation returns 201, successful deletion/reset/logout returns 204, and ordinary reads return 200. Invalid input gives 400, an expired session gives 401, refused authorization gives 403, missing owned resources give 404, and entitlement conflicts give 409.

Site detail returns up to 200 runs in descending order. When nextBefore is present, pass its value as the before query parameter to read older runs.

In Razorpay mode, POST /api/billing/checkout returns a hosted subscription URL or a local billing-status URL after an update or cancellation. POST /api/razorpay/webhook accepts signed raw Razorpay subscription events. GET /api/billing includes the provider, current plan, billing state and whether the account has a linked Razorpay subscription.
