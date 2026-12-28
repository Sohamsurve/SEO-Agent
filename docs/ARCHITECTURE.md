# Architecture

```mermaid
flowchart LR
  B[React browser] -->|Same-origin HTTPS| API[Express API]
  API --> DB[(SQLite WAL)]
  S[Stripe or mock checkout] -->|Signed event| API
  W[Scheduler and worker process] <-->|Slots, leases and reports| DB
  W -->|Bounded HTTP GET| Site[Public website]
  W --> M[Local MiniLM or OpenRouter]
  M -->|Recommendations| W
```

## Account and billing flows

Registration hashes the password, creates a Free account and issues an access JWT and opaque refresh cookie. A protected request checks current account and family state. Expiry triggers a single refresh request per tab. A consumed refresh token revokes its family on replay.

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant D as Database
  B->>A: Sign in
  A->>D: Verify account and store refresh hash
  A-->>B: HttpOnly session cookies
  B->>A: Refresh after access expiry
  A->>D: Consume old hash and insert replacement
  A-->>B: Rotated cookies
```

```mermaid
sequenceDiagram
  participant B as Browser
  participant A as API
  participant P as Gateway
  participant D as Database
  B->>A: Request checkout
  A->>P: Create order or hosted session
  P-->>B: Checkout
  P->>A: Signed billing event
  A->>P: Read current Stripe subscription when configured
  A->>D: Deduplicate event and reconcile plan and schedules
  B->>A: Read effective plan
```

## Audit and recommendation lifecycle

```mermaid
flowchart TD
  Due[Site due] --> Q[Unique run slot]
  Q --> Lock[Claim leased job]
  Lock --> Robots[Read robots and sitemap]
  Robots --> Crawl[Fetch eligible pages]
  Crawl --> Score[Compute categories and issues]
  Score --> Save[Commit report]
  Save --> Plan{AI entitlement}
  Plan -->|Paid| Infer[Independent model job]
  Infer --> Persist[Save recommendations]
  Plan -->|Free| History[Show history and report]
  Persist --> History
  Crawl -->|Failure| Retry[Backoff or terminal failure]
  Retry -->|Attempts available| Lock
```

```mermaid
erDiagram
  USERS ||--o{ SESSIONS : owns
  USERS ||--o{ SITES : monitors
  USERS ||--o{ ORDERS : requests
  USERS ||--o{ EVENTS : receives
  SITES ||--o{ RUNS : schedules
```

Each run owns its audit JSON and independent AI state. Timestamps in the database are Unix milliseconds. Report timestamps use UTC ISO strings. Only the site owner can read its records through the API.
