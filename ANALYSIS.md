# Analysis

## Schema design

The schema is centred on five money-touching entities — `Invoice`,
`Payment`, `Account`, `LedgerEntry`, `FxQuote` — supported by `Customer`,
`InvoiceLineItem`, `IdempotencyKey`, `WebhookLog` and `InvoiceStatusHistory`.
Every column that holds value is `Decimal(18, 2)`; rates use `Decimal(20, 10)`
to preserve cross-currency precision.

**Why an explicit ledger?** `Account.balance` is fast to read but lossy — it
collapses history into a single number. `LedgerEntry` keeps the full append-
only history, so balances can be reconstructed and audited. Each money
movement is a debit/credit pair joined by `LedgerEntry.counterEntryId`; the
unique constraint on that column makes it impossible for one half of a pair
to silently exist without the other.

**How is double-entry enforced?** All ledger writes go through
`LedgerService.createDoubleEntry` inside a Prisma transaction. A per-currency
`SUSPENSE` account (`AccountType.SUSPENSE`, partial unique index on
currency) sits between payer and recipient — a payer-debit credits the
suspense account on initiation, then on settlement the suspense account is
debited and the recipient credited. This avoids the classic mistake of
debiting and crediting the same account in one entry.

**Balance follows the ledger** Every ledger pair is paired with
the equivalent `Account.balance` move in the same transaction. At
initiation the payer's balance is decremented and the suspense balance
incremented; at settlement the suspense balance is decremented and the
recipient's balance incremented; on failure the suspense → payer move is
reversed in both the journal and the balances. There is no "locked but not
moved" intermediate state where `balance` and the journal disagree, so
`SUM(LedgerEntry where account = X, signed)` always equals `Account.balance`
for any account at any moment, including mid-flight. The legacy
`Account.lockedAmount` column is retained on the schema for forward
compatibility (card auths, escrow holds) but is not written to by the
payment flow.

**Invoice lifecycle.** Invoices are created in `PENDING_NRS_VERIFICATION`
to model the regulatory reality: a Nigerian invoice is not legally usable
until the NRS has registered it. The async NRS callback flips the row to
`ISSUED` (with `nrsReference`, `paymentLink`, `issuedAt`) or `CANCELLED`
(with `cancellationReason`). From `ISSUED`, the state machine progresses
through `PARTIALLY_PAID` to `PAID`. Every change is captured in
`InvoiceStatusHistory`, providing the timeline required by the spec.

`DRAFT` is intentionally **not** part of the enum. Because every invoice
that reaches `POST /invoices` is immediately submitted to the NRS for
verification, a `DRAFT` value would be unreachable in the current flow and
keeping it in the schema would be misleading. A future iteration could
reintroduce `DRAFT` as the genuine pre-submission state in which the
invoice's line items, customer and currency are still editable. The flow
would then be: `POST /invoices` creates the invoice in `DRAFT`; `PATCH
/invoices/:id` allows edits while in `DRAFT`; a new `POST
/invoices/:id/submit-for-verification` endpoint freezes the invoice and
moves it to `PENDING_NRS_VERIFICATION`, after which no field other than
status, `nrsReference`, `paymentLink`, `issuedAt`, `amountPaid` and
`cancellationReason` may change. This editing workflow was deliberately
left out of the present implementation to keep the focus on the financial
correctness, idempotency and double-entry concerns the assessment
prioritises.

**Payment lifecycle.** `PaymentStatus` is `INITIATED → PROCESSING →
{COMPLETED | FAILED}`, with a separate `COMPLETED → REVERSED` edge for
post-completion refunds/chargebacks. A payment is created `INITIATED`,
moved to `PROCESSING` in the same transaction that physically debits the
payer and credits the suspense account, and only then handed to the
simulated provider. Allowed transitions live in a constant
(`VALID_PAYMENT_TRANSITIONS`) and are checked under `SELECT … FOR UPDATE`
so a duplicate provider callback can't move `COMPLETED → COMPLETED` or
jump from a terminal state back into the flow.

**FAILED vs REVERSED.** These are distinct terminal states on purpose.
`FAILED` means the provider rejected the payment before settlement: the
recipient was never credited, and the only cleanup is to unwind the
initiation move (suspense → payer) so the books net to zero. `REVERSED`
means a previously `COMPLETED` payment is being undone after the fact —
the recipient was credited and now needs to be debited, and the payer
credited back. They produce different ledger sequences and have
dedicated timestamps (`failedAt`, `reversedAt`) on the `Payment` row. The
simulator only exercises the `FAILED` path;

**FX handling.** A `FxQuote` is taken from `FxService` and the row is
locked (`locked`, `lockedAt`, `expiresAt`) the moment a payment binds to it
via `Payment.fxQuoteId`. The settlement amount is computed once at
initiation, stored on the payment, and reused at settlement, so the rate
cannot drift between the two events.

**Tax handling.** VAT and WHT are stored per line item (`vatRate`,
`whtRate`, `vatAmount`, `whtAmount`) and rolled up into invoice-level
totals. This keeps line items the source of truth so per-product tax rules
can be added without schema changes; aggregating into a separate `TaxRecord`
table would only duplicate data at this scope.

**Idempotency & webhooks.** `IdempotencyKey.key` is unique and stores the
serialised response body. Inserts are wrapped in a Prisma `P2002` catch so
that two concurrent same-key requests get the same response without
producing duplicate rows. `WebhookLog` records the raw body, headers and
signature _before_ dispatch, so even a request that crashes the handler
leaves an audit trail.

## Junior developer's webhook — code review

For reference, the snippet under review is the typical first-pass payment
webhook handler you'll find in any unfinished codebase:

```js
// junior dev's payment webhook
app.post('/webhooks/payment', async (req, res) => {
  const { transactionId, status, amount, invoiceId } = req.body;

  const invoice = await db.invoice.findUnique({ where: { id: invoiceId } });

  if (!invoice) return res.status(404).send('not found');

  if (status === 'completed') {
    await db.invoice.update({
      where: { id: invoiceId },
      data: { status: 'PAID', amountPaid: invoice.amountPaid + amount },
    });
    await db.account.update({
      where: { id: invoice.businessId },
      data: { balance: { increment: amount } },
    });
  }

  res.send('ok');
});
```

The good intent — read invoice, update invoice + account on success — is
there. The execution is unsafe in roughly a dozen ways:

1. **No signature verification.** Any caller who reaches the URL can credit
   any business. Webhooks must HMAC-verify the raw body against a per-
   provider secret using `crypto.timingSafeEqual` on equal-length buffers.
2. **No raw-body capture.** Even if signature checking were added, the
   handler reads `req.body` (already JSON-parsed), so the bytes that were
   actually signed are gone. Express needs `verify` in `express.json` to
   stash `req.rawBody`.
3. **No webhook log.** There's no audit row written before processing. A
   crash mid-handler leaves zero forensic trail.
4. **Trusts the payload `amount`.** A malicious caller can send
   `{ amount: 10_000_000 }` and the code happily increments the balance.
   The amount must come from the trusted `Payment` record looked up by
   `transactionId`, not from the body.
5. **404 on unknown reference.** Real providers retry until they get a
   `2xx`. Returning 404 guarantees an indefinite retry storm. The handler
   should return 200 (with an internal `error_message` logged) for any
   request whose signature is valid but whose reference is unknown.
6. **No idempotency.** A replayed delivery will double-credit
   `amountPaid` and the recipient balance. The fix is either to check
   `Payment.status === 'COMPLETED'` before applying, or — better —
   recompute `amountPaid` as `SUM(payment.settlementAmount WHERE status =
COMPLETED)` so replays are mathematically a no-op.
7. **No DB transaction.** The two `update` calls are independent. If the
   process dies between them the invoice is `PAID` but the recipient
   balance is unchanged — money is lost. Both writes (plus the ledger
   entries that aren't even attempted here) must run inside one
   `prisma.$transaction`.
8. **No row lock.** Two concurrent deliveries both read `invoice.amountPaid`
   before either writes. Without `SELECT … FOR UPDATE` the increment race
   produces a wrong total even before any double-credit.
9. **Wrong account.** `db.account.update({ where: { id: invoice.businessId } })`
   conflates a business id with an account id; the recipient account is a
   separate row keyed by `(businessId, currency)`.
10. **No state-machine check.** A `failed` payment that later gets a
    spurious `completed` callback is accepted. Allowed transitions
    (`INITIATED → PROCESSING → COMPLETED|FAILED`, plus `COMPLETED →
REVERSED` for refunds) must be enforced.
11. **Float arithmetic on money.** `invoice.amountPaid + amount` uses JS
    numbers; the moment a decimal sneaks in you get `0.1 + 0.2 ===
0.30000000000000004`. Use `Decimal`/`big.js` end to end.
12. **No FX.** Payment may be in a different currency than the invoice;
    the handler blindly adds `amount` regardless.
13. **No double-entry ledger.** The balance is mutated directly with no
    paired debit/credit, so the books cannot be reconstructed or audited.
14. **Missing `return` after `res.send`.** Subsequent handlers can still
    run if any middleware comes later, and any thrown error after the send
    crashes the request lifecycle.

The corrected handler — signature-verified, raw-body-logged,
transaction-wrapped, payment-row-locked, amount-from-trusted-source,
state-machine-enforced, ledger-aware and 200-on-unknown — is what
`InvoiceWebhookController.handlePaymentSettled` →
`InvoiceService.handlePaymentWebhook` implements in this codebase.

## Known limitations

- The simulated NRS and payment provider use in-process `setTimeout`. A
  server restart while a callback is pending loses that callback. In
  production this becomes an outbound queue (BullMQ / SQS) with retries
  and a reconciliation worker that scans `PROCESSING` payments older than
  some grace period.
- The mock auth middleware accepts any `X-Business-Id` header without a
  signature. Replace with JWT/session before exposing the API.
- Suspense accounts are auto-created on first use; a startup migration
  could pre-create them per supported currency to make the schema
  state explicit.
