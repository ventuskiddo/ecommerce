# webhook-shop

E-commerce backend API (Node.js + Express + PostgreSQL) that takes checkouts and processes
asynchronous webhooks from a payment gateway (`payment_gateway`) and a shipping provider
(`shipping_provider`).

## Requirements

- Node.js 20+
- PostgreSQL 18

## Setup

```bash
# 1. Database role and databases
psql -U postgres -c "CREATE ROLE shop LOGIN PASSWORD 'shop';"
psql -U postgres -c "CREATE DATABASE shop OWNER shop;"
psql -U postgres -c "CREATE DATABASE shop_test OWNER shop;"

# 2. App
cp .env.example .env
npm install
```

### Environment variables

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `DATABASE_URL` | `postgres://shop:shop@localhost:5432/shop` | Main database |
| `TEST_DATABASE_URL` | `postgres://shop:shop@localhost:5432/shop_test` | Database used by Jest |
| `PORT` | `3000` | HTTP port for `npm start` |
| `WEBHOOK_CALLBACK_TOKEN` | `dev-webhook-token-local` | Expected `x-callback-token` header on webhooks |
| `PG_POOL_MAX` | `20` | Max pooled connections |

## npm scripts

| Script | What it does |
| :--- | :--- |
| `npm start` | Start the API on `PORT` |
| `npm test` | Run the integration test suite (`jest --runInBand`, uses `shop_test`) |
| `npm run db:migrate` | Apply pending migrations in `db/migrations/` |
| `npm run db:reset` | Drop and recreate the schema, then migrate (**destroys data**) |
| `npm run db:seed` | Load 300 customers, 35 products and the opening stock ledger |
| `npm run db:seed:history` | Backfill ~100k historical orders (2026-03-01 to 2026-08-31) |
| `npm run fixtures:generate` | Regenerate `fixtures/replay-plan.json` (deterministic) |
| `npm run replay` | Replay the live traffic plan from 2026-09-01 against the app |

Full rebuild of the local dataset:

```bash
npm run db:reset && npm run db:seed && npm run db:seed:history && npm run replay
```

Export a dump after the rebuild:

```bash
pg_dump --no-owner --no-privileges shop > shop_dump.sql
```

## API

All routes live under `/api`. Webhook routes require the header `x-callback-token`.

| Method | Path | Description |
| :--- | :--- | :--- |
| `GET` | `/api/health` | Liveness check → `{ "ok": true }` |
| `GET` | `/api/products` | Product catalog |
| `POST` | `/api/orders` | Checkout → `201` order detail, `400`, `404`, `409` |
| `GET` | `/api/orders?status=&limit=&offset=` | Orders, newest first (`limit` ≤ 200) |
| `GET` | `/api/orders/:orderNo` | Order + items + payments + shipments |
| `POST` | `/api/webhooks/payments` | `payment_gateway` events |
| `POST` | `/api/webhooks/shipping` | `shipping_provider` events |

### Checkout body

```json
{ "customerId": 1, "items": [{ "sku": "KAOS-BLK", "qty": 2 }] }
```

### Webhook envelope

```json
{ "id": "evt_123", "type": "invoice.paid", "created": "2026-09-01T00:00:00Z", "data": { } }
```

| Source | Types |
| :--- | :--- |
| payments | `invoice.paid`, `invoice.expired`, `payment.refunded` |
| shipping | `shipment.created`, `shipment.delivered`, `shipment.returned` |

Responses: `200 { "status": "processed" | "duplicate" | "ignored" }`, `400` malformed,
`401` bad token, `404` unknown order.

## Project layout

```text
db/migrations/   SQL migrations (applied in filename order)
sql/             Operational and audit SQL for DataGrip
fixtures/        Deterministic replay plan
scripts/         Migrate, reset, seed, history backfill, fixture generator, replay
src/             routes -> controllers -> services -> repositories -> PostgreSQL
tests/           Jest + Supertest integration tests
docs/            Project documentation
```

## Data

All seed and fixture data is synthetic: generated Indonesian names, `@example.test` emails,
fictional products and couriers. No real customer data.
