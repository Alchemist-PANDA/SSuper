# Test Suites

The former TypeScript scripts in this folder targeted the retired query-token, Activepieces-first, and multi-tenant design. They were removed because they were no longer executable or safe against the current API. Their coverage is replaced by these maintained suites:

- `npm test`: session security, consent, 30 sales situations, all reachable rules, truthful booking/handover, provider adapter, Sheets RAW mapping, upsert/event deduplication, retry/reconciliation, and compact AI context.
- `npm run test:workerd`: built Worker with 20 prospect Durable Objects, persisted welcome, state isolation, forgery denial, and private CRM coordinator.
- `npm run test:browser`: installed-Chrome desktop/mobile responsive, navigation, chat, loading/error, cookie, welcome, and session-restoration checks. A local Worker must be running.
- `node tests/staging_real_concurrency.mjs`: explicitly invoked staging-only real AI load test.
- `node tests/staging_crm_flow.mjs`: explicitly invoked staging-only end-to-end direct Sheets test; requires `STAGING_ADMIN_TOKEN`.
- `node tests/staging_google_probe.mjs`: staging-only Google API diagnostic.

No maintained test defaults to production or modifies production.
