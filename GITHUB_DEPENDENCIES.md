# GITHUB DEPENDENCIES EVALUATION & AUDIT — AI SUPER SALES AGENT X

This document tracks all third-party dependencies, inspecting API compatibility, license compliance, Workers runtime safety, and the exact architectural justification for adoption.

---

## 1. Adopted Dependencies

### 1. Zod (`zod@^4.4.3` or `^3.x`)

- **Repository:** https://github.com/colinhacks/zod
- **License:** MIT
- **Role:** Shared runtime schema validation for both frontend forms and backend API endpoints.
- **Why Adopted:** Validates business identity, slug regex, pricing tiers, qualification score thresholds, and administrative requests. Workers-compatible (pure TypeScript, zero Node native bindings).

### 2. TanStack Table (`@tanstack/react-table`)

- **Repository:** https://github.com/TanStack/table
- **License:** MIT
- **Role:** Control Center Business Overview Table (sorting, filtering by status/category, pagination, search).
- **Why Adopted:** Headless, highly performant, handles sorting and filtering across 10-100+ businesses with zero bloated UI wrappers.

### 3. React Hook Form (`react-hook-form`)

- **Repository:** https://github.com/react-hook-form/react-hook-form
- **License:** MIT
- **Role:** Multi-step Business Onboarding Wizard and Configuration Editor.
- **Why Adopted:** Uncontrolled form inputs minimize re-renders in complex multi-step wizards, integrates seamlessly with Zod validation.

### 4. Phosphor Icons React (`@phosphor-icons/react@^2.1.10`)

- **License:** MIT
- **Role:** Visual indicators for status badges, wizards, CRM sync state, and quick actions.
- **Why Adopted:** Already present in original project, rich icon coverage, zero runtime penalty.

### 5. Streamdown & Code (`streamdown@^2.5.0`, `@streamdown/code@^1.1.1`)

- **License:** MIT
- **Role:** Streaming Markdown rendering in chat UI.
- **Why Adopted:** Preserved from original project for high-performance streaming token display.

### 6. Cloudflare Agents SDK & AI Chat (`agents@^0.17.4`, `@cloudflare/ai-chat@^0.9.3`)

- **License:** Apache-2.0 / MIT
- **Role:** Stateful WebSocket actor management, Durable Object routing, chat streaming protocol.
- **Why Adopted:** Core architectural runtime for Cloudflare Workers & Durable Objects.

---

## 2. Dependencies Evaluated & Deferred / Rejected

| Dependency                | Evaluation          | Decision           | Justification                                                                                                                                                                  |
| ------------------------- | ------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Hono**                  | Lightweight router  | Reference only     | Cloudflare Workers native `fetch` + Agents SDK router already handles agent WebSocket and REST routing efficiently; no need to add another routing framework layer.            |
| **Better Auth**           | Multi-tenant auth   | Deferred           | Platform uses single-operator Cloudflare Access / Admin token for the 10 businesses initially. Better Auth is a candidate if individual business-owner logins are added later. |
| **Portkey Gateway**       | AI Gateway          | Deferred           | Cloudflare Workers AI + internal provider abstraction handles model routing and concurrency limits without external SaaS dependencies.                                         |
| **PostgreSQL / Neon**     | External DB         | Rejected           | Violates the principle of minimal infrastructure cost. Cloudflare D1 (SQLite) and Durable Objects provide edge-native persistence with zero extra server cost.                 |
| **Activepieces / Zapier** | External Automation | Removed / Replaced | Direct Google Sheets API v4 engine eliminates external automation platform dependencies and per-task automation charges.                                                       |
