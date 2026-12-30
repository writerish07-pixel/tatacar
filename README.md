# AKAR DOS: showroom app for a Tata dealership

One app for the whole showroom, from the first walk-in to delivery and the feedback call. It works on phones and computers. Every person has their own login and sees the work waiting for them. Service is not included.

- **Setting it up and using it:** [`docs/14_SETUP_AND_USE.md`](docs/14_SETUP_AND_USE.md)
- **How the showroom works, desk by desk:** [`docs/13_SHOWROOM_OPERATING_BLUEPRINT.md`](docs/13_SHOWROOM_OPERATING_BLUEPRINT.md)
- **What is built and what is not:** [`docs/IMPLEMENTATION_STATUS.md`](docs/IMPLEMENTATION_STATUS.md)

| Folder | What it is |
|---|---|
| `akar-dos-api/` | Server: NestJS, Prisma, PostgreSQL 16 |
| `akar-dos-web/` | Screens: React, Vite. The server serves the built files |
| `docs/` | Specification and guides |
| repository root, `smartdeal-crm/` | Older Express and MongoDB app, separate from AKAR DOS |

## Try it on your computer

Needs Node 22.12+ and PostgreSQL 16 (`docker compose up -d postgres` starts one on port 5433).

```bash
cd akar-dos-web && npm ci && npm run build
cd ../akar-dos-api && npm ci && cp .env.example .env
npm run db:generate && npm run db:deploy
SEED_PASSWORD='choose-a-password' SEED_DEMO=1 npm run db:seed
npm run build && npm run start:prod
```

Open http://localhost:3000. `SEED_DEMO=1` makes one login for every desk with that password: `GM_01`, `SALES_01`, `RECEPTION_01` and so on (`akar-dos-api/prisma/seed.ts`). Leave it out for the real system.

For development run `npm run start:dev` in the API folder and `npm run dev` in the web folder.

## Checks

```bash
cd akar-dos-api
npm run lint && npm test
npm run test:e2e    # needs a throwaway database seeded with SEED_DEMO=1, and SEED_PASSWORD in .env
```

## Older app (repository root)

Needs Node 22.12+ and MongoDB. Copy `.env.example` to `.env` and set `MONGO_URI`.

```bash
npm ci
ADMIN_PASSWORD='...' npm run create-admin -- <userId> "<username>"   # first admin only
npm start
```

There is no public signup: an admin creates staff accounts with `POST /auth/signup`. Its tests drop their database on every run, so use one whose name contains `test`:

```bash
TEST_MONGO_URI=mongodb://127.0.0.1:27017/tatacar_test npm test
```
