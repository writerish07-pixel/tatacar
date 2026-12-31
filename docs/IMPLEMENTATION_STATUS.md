# Implementation Status

| Field | Value |
|-------|-------|
| **Document ID** | AKAR-DOS-STATUS |
| **Owner** | Principal Software Architect |
| **Status** | Living — updated every milestone |
| **Last Updated** | 2026-12-31 |
| **Current Milestone** | **Showroom flow, enquiry to delivery (built, not yet used by the dealership)** |

> Tracks what is built vs pending against the plan in `02_FINAL_IMPLEMENTATION_PLAN.md`.

## Showroom flow (2026-12-30)

**Built:** enquiries and follow-ups, test drives with waiting list, quotations found by mobile, bookings with uploaded papers, discount approval by limit, payment proof, a dashboard for each desk, two-person payments, first-come car allotment, accessories, loan, inspection, invoice and policy numbers, registration, no-dues by every desk, gate pass, feedback, cancellation and refund, customer checks, unclaimed bank money, late-work alerts, Excel upload, reports, staff and settings.

**Quotation phase (2026-12-31):** the dealer's full price sheet (schemes, registration types, insurance add-ons, warranty, coating, loan and EMI), limits per car and post, printed quotation, proforma invoice and booking form, upload of the dealer's own workbooks, Excel files with dependent dropdowns made from the live lists.

**Stock sheet (2026-12-31):** the showroom's own STOCK SHEET workbook uploads as it is: the price tab, the STOCK tab with cars held for a customer, and the DEMO tab. See `14_SETUP_AND_USE.md`.

**Not built:**

- Automatic WhatsApp (needs a business account and approved Meta templates). The app opens WhatsApp with the message ready; a person sends it.
- Alerts on a phone while the app is closed.
- Sending invoices to Tally, Vahan, insurers or the Tata dealer system. Their numbers are typed in.
- Reading text from uploaded papers. Uploads themselves work: photos and PDFs are kept in the database, so the database backup must be private.
- Used-car valuation, sales incentives and targets.
- More than one server copy, and separate stock or queues for each branch.

This section replaces the plan in documents 02 and 04 where they differ. The older static action policy (`common/action-policy.ts`) is not used by the showroom flow; its roles are in `showroom.controller.ts` and `steps.engine.ts`.

## Milestone progress

| Milestone | Scope | Status |
|-----------|-------|--------|
| **M1** | Foundation: repo, DB, auth, RBAC, users/roles, permission engine, audit, events, My Work, notifications, frontend foundation | ✅ Complete |
| M2 | Leads & Master data | ⬜ Not started |
| M3 | Engines: quotation + FIFO | ⬜ Not started |
| M4 | Action Router (12 actions) | ⬜ Not started |
| M5 | Rules Engine POC (shadow) | ⬜ Not started |
| M6 | Bookings / Payments / Analytics | ⬜ Not started |
| M7 | Full frontend screens | ⬜ Not started |
| M8 | Google Sheets sync | ⬜ Not started |
| M9 | Integration & polish | ⬜ Not started |

(Milestone numbering here follows the build directive's combined M1; the finer
M1–M11 breakdown in Doc 02 maps onto these.)

## M1 — delivered components

### Backend (`akar-dos-api/`)
| Area | Status | Notes |
|------|--------|-------|
| Docker compose (pg 5433, redis) | ✅ | `docker-compose.yml` |
| Prisma 7 schema (foundation tables) | ✅ | 11 enums-subset + 11 models; pg driver adapter |
| Migration `m1_foundation` | ✅ | applied; reversible |
| Seed (org, branch, 7 depts, 11 users, 40 perms, 2 config) | ✅ | bcrypt cost 12; `rules_engine.mode=shadow` |
| Config + unified envelope + exception filter | ✅ | `{success,data,meta}` (Spec §11) |
| Auth: login/refresh/logout/me | ✅ | JWT 15m/7d, rotating `user_sessions` |
| Password service | ✅ | bcryptjs, cost 12 (DEC-012) |
| RBAC: JwtAuthGuard + RolesGuard | ✅ | default-deny |
| Permission Engine (resource scopes) | ✅ | DB matrix + cache + scope filters |
| Action policy (ACTION_ROLES) | ✅ | static policy for all 11 workflow actions |
| Users management (CRUD, RBAC-scoped) | ✅ | passwordHash never exposed |
| Roles / permissions introspection | ✅ | GM/OWNER only |
| Audit log (append-only) | ✅ | written on login/logout/user changes |
| Domain events (append-only) | ✅ | emitted on auth/user/task events |
| Tasks + My Work API | ✅ | 4 buckets |
| Notifications framework + Socket.IO gateway | ✅ | in-app only; user rooms |
| Health endpoint | ✅ | DB connectivity check |
| Rate limiting | ✅ | login 10/15m; global 120/min |

### Frontend (`akar-dos-web/`)
| Area | Status | Notes |
|------|--------|-------|
| Vite + React 19 + TS scaffold | ✅ | builds clean |
| Typed API client (envelope, JWT) | ✅ | `src/api.ts` |
| Auth context | ✅ | localStorage tokens |
| Login screen | ✅ | error/loading states |
| My Work screen | ✅ | loading/empty/error states + buckets |
| UI state primitives | ✅ | Loading/Empty/Error |

## Quality gate results (M1)
| Gate | Result |
|------|--------|
| Backend lint (ESLint) | ✅ 0 errors |
| Backend unit tests | ✅ 14 passed (action policy, permission engine, password) |
| Backend e2e tests | ✅ 10 passed (login all roles, envelope, RBAC deny, audit-on-login, My Work, refresh rotation, whitelist) |
| Backend build (`nest build`) | ✅ |
| Frontend build (`tsc && vite build`) | ✅ 63 KB gzip |

## Not in M1 (by design — later milestones)
Domain tables (leads, inventory, quotations, bookings, NOC, PDI, gate passes),
quotation/FIFO engines, action router, rules engine, Google Sheets sync, bulk
upload, analytics, PDF, BullMQ jobs. Tracked in `02_FINAL_IMPLEMENTATION_PLAN.md`.
