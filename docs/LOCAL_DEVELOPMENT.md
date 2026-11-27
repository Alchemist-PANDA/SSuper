# LOCAL DEVELOPMENT GUIDE

**Platform:** AI Super Sales Agent X  
**Repository Directory:** `C:\Users\CGS_Computer\Downloads\Aisales-10-Business`  
**Node Version Requirement:** Node.js v20+ (Node v25 verified)

---

## 1. Quick Start

### 1.1 Prerequisites

- Node.js (v20 or higher)
- npm (v10 or higher)
- Git

### 1.2 Installation

```powershell
cd C:\Users\CGS_Computer\Downloads\Aisales-10-Business
npm install
```

### 1.3 Running Tests

Run the complete multi-tenant test suite (45 tests including all 20 adversarial attack vectors):

```powershell
npm run test:multi
```

Run the core regression and single-business test suite:

```powershell
npm test
```

### 1.4 Starting Local Dev Server

```powershell
npm run dev
```

The application will be available at `http://localhost:5173`.

- Customer Chat interface: `http://localhost:5173/b/apex-realty`
- Control Center interface: `http://localhost:5173/admin`

---

## 2. Test Architecture

The test suite runs with Node's native test runner (`node:test`) and native SQLite (`node:sqlite`).

- `tests/register.mjs`: Loader that registers module aliases and Polyfills for Cloudflare Worker bindings.
- `tests/native_crm.test.mjs`: Tests Google Sheets outbox, formula injection defense, and retry handling.
- `tests/tenant_registry.test.mjs`: Tests D1 database tenant operations, versioning, rollback, and drafts.
- `tests/two_business_isolation.test.mjs`: Proves complete isolation between real estate and dental tenants.
- `tests/ten_businesses_onboarding.test.mjs`: Verifies the canonical 10-business portfolio onboarding.
- `tests/admin_and_isolation_hardening.test.mjs`: Evaluates 9 operational and security isolation gates.
- `tests/adversarial_vectors.test.mjs`: Evaluates all 20 adversarial attack vectors.

---

## 3. Code Standards & Linting

### Formatting & Linting

Run the fast Oxlint and Oxfmt toolchain:

```powershell
# Format code
npm run format

# Run linter
npm run lint

# Comprehensive check (typecheck, lint, format check)
npm run check
```

---

## 4. Local D1 Simulation

Local tests utilize `SQLiteD1Adapter` (`src/db/sqlite_adapter.ts`) backed by `node:sqlite`. It implements the Cloudflare D1 API:

- `db.prepare(query).bind(...).first()`
- `db.prepare(query).bind(...).all()`
- `db.prepare(query).bind(...).run()`
- `db.batch([...])`

This ensures 100% parity between local test execution and Cloudflare D1 edge execution.
