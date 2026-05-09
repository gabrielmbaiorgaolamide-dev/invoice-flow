# invoice-flow

A tax-compliant invoice and payment system for Nigerian businesses. Issues
NRS-verified invoices, accepts multi-currency payments through a simulated
external payment provider, applies double-entry bookkeeping with FX locking,
and exposes signed webhooks for both inbound and outbound state changes.

The codebase is intentionally split into modules that talk to each other over
HTTP (`InvoiceService` → `PaymentService`, `PaymentService` → invoice
webhook) so the boundaries match a future microservice topology even though
they currently live in the same process.

## Stack

- Node.js 20 + TypeScript (compiled with `tsc`, dev with `tsx`)
- Express 4
- PostgreSQL 16 + Prisma 5 (migrations checked in)
- Zod 4 for request validation
- `big.js` for decimal-safe money arithmetic
- HMAC-SHA256 for webhook signatures (length-safe `timingSafeEqual`)

## Quick start (Docker)

```bash
cp .env.example .env
docker compose up --build
# in another shell, seed a business + customer + funded payer account:
docker compose exec app npx tsx prisma/seed.ts
```

The API is then reachable on `http://localhost:3000` and Postgres on `5432`.
Migrations are applied automatically by the app container's entrypoint
(`npx prisma migrate deploy`); the seed step is manual so that re-running
`up` in CI never mutates real data.

## Local development

```bash
cp .env.example .env
docker compose up -d postgres
npm install
npx prisma migrate deploy
npx tsx prisma/seed.ts
npm run dev
```

## Environment variables

| Variable                     | Purpose                                            |
| ---------------------------- | -------------------------------------------------- |
| `DATABASE_URL`               | Postgres connection string                         |
| `PORT`                       | HTTP port the server binds (default `3000`)        |
| `NODE_ENV`                   | `development` or `production`                      |
| `NRS_SECRET_KEY`             | HMAC secret for signing/verifying NRS webhooks     |
| `PAYMENT_SERVICE_SECRET_KEY` | HMAC secret for signing/verifying payment webhooks |

## Authentication

The mock middleware reads `X-Business-Id` from the request headers. If the
header is absent it falls back to the seeded `acme@test.com` business so the
API can be exercised out of the box. Replace this with JWT/session auth in
production — see `src/middlewares/auth.middleware.ts`.

## Endpoints

All paths are prefixed with `/api/v1`. The `Idempotency-Key` header is
required on `POST /invoices` and `POST /invoices/:id/pay`.

| Method | Path                                  | Notes                                                                     |
| ------ | ------------------------------------- | ------------------------------------------------------------------------- |
| `POST` | `/invoices`                           | Create invoice (returns 201, status `PENDING_NRS_VERIFICATION`)           |
| `GET`  | `/invoices`                           | List with `status`, `from`, `to`, `page`, `limit` filters                 |
| `GET`  | `/invoices/:id`                       | Full detail: line items, taxes, payments, ledger, status timeline         |
| `POST` | `/invoices/:id/pay`                   | Initiate a payment against an invoice (202)                               |
| `POST` | `/invoices/webhooks/nrs-verification` | Inbound NRS callback (signed)                                             |
| `POST` | `/invoices/webhooks/payment-settled`  | Inbound payment callback (signed)                                         |
| `POST` | `/payments/process`                   | Internal — used by `InvoiceService` to call the simulated payment service |
| `POST` | `/nrs/submit-for-verification`        | Internal — simulated NRS submission                                       |

### Example: create an invoice

```bash
curl -s http://localhost:3000/api/v1/invoices \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: req-1' \
  -d '{
    "customerId": "<CUSTOMER_UUID>",
    "currency": "NGN",
    "entities": [
      { "description": "Consulting", "quantity": 2, "unitPrice": 50000,
        "vatPercent": 7.5, "whtPercent": 5 }
    ]
  }'
```

After ~5s the simulated NRS service signs and posts back to
`/invoices/webhooks/nrs-verification`, flipping the invoice to `ISSUED`.

### Example: pay an invoice

```bash
curl -s http://localhost:3000/api/v1/invoices/<INVOICE_ID>/pay \
  -H 'Content-Type: application/json' \
  -H 'Idempotency-Key: pay-1' \
  -d '{
    "payerAccountId": "<ACCOUNT_UUID>",
    "amount": "102500.00",
    "currency": "NGN"
  }'
```

The handler returns 202 immediately. The simulated provider takes ~3s, then
fires the payment-settled webhook back into the invoice service, which
recomputes `Invoice.amountPaid` from the sum of `COMPLETED` payments under a
row lock — replays of the same webhook are no-ops.

## Design highlights

- **Double-entry ledger.** Every money movement is recorded as a debit/credit
  pair linked through `LedgerEntry.counterEntryId`. A per-currency `SUSPENSE`
  account holds in-flight payments so payer-debit and recipient-credit are
  never mixed in a single asymmetric write.
- **Idempotency.** Idempotency keys are persisted with the response body. The
  insert is wrapped in a unique-violation catch so two concurrent requests
  with the same key get the same response and never produce duplicate
  invoices/payments.
- **Webhook idempotency.** Signed payloads are logged to `WebhookLog` before
  processing. The settlement handler recomputes invoice `amountPaid` from
  `SUM(Payment.settlementAmount)` rather than incrementing, so a duplicated
  delivery has no effect.
- **State machines.** `VALID_PAYMENT_TRANSITIONS` is enforced inside a
  `SELECT … FOR UPDATE` so a duplicate provider callback can't move
  `COMPLETED → COMPLETED` twice or jump from `REVERSED → COMPLETED`.
- **Decimal safety.** All monetary values flow through the `Money` value
  object backed by `big.js`; the database uses `Decimal(18, 2)`.
- **FX locking.** Cross-currency payments take a quote from `FxService`,
  lock it on the `Payment` row, and apply it deterministically at settlement
  time so the rate cannot drift between initiation and settlement.

## Scripts

- `npm run dev` — `tsx watch src/server.ts`
- `npm run build` — `tsc`
- `npm start` — `node dist/server.js`
- `npm run lint` — `eslint .`
- `npm run seed` — `tsx prisma/seed.ts`

See `ANALYSIS.md` for the full schema rationale and a code review of the
junior-developer webhook snippet.
