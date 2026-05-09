import { Account, Payment, PaymentStatus, Prisma } from '@prisma/client';
import { BadRequestError, NotFoundError } from '../../common/errors/app-error';
import prisma from '../../prisma/client';
import { Money } from '../../utils/money.utils';
import { FxService } from '../fx/service';
import { LedgerService } from '../ledger/service';
import { ProcessPaymentRequest, PaymentWebhookPayload } from './types';
import { env } from '../../config/env.config';
import { signWebhookPayload } from '../../utils/webhook.utils';

type PrismaTx = Prisma.TransactionClient;

export const VALID_PAYMENT_TRANSITIONS: Record<PaymentStatus, PaymentStatus[]> =
  {
    INITIATED: [PaymentStatus.PROCESSING],
    PROCESSING: [
      PaymentStatus.COMPLETED,
      PaymentStatus.FAILED,
      PaymentStatus.REVERSED,
    ],
    COMPLETED: [],
    FAILED: [PaymentStatus.REVERSED],
    REVERSED: [],
  };

// Locks the payment row, validates the transition, and returns the locked
// Payment if the transition is allowed. Returns null when the payment is
// already in the target status (idempotent no-op for replayed callbacks).
async function transitionPaymentStatus(
  tx: PrismaTx,
  paymentId: string,
  toStatus: PaymentStatus,
): Promise<Payment | null> {
  const [locked] = await tx.$queryRaw<Payment[]>`
    SELECT * FROM "Payment" WHERE id = ${paymentId} FOR UPDATE
  `;

  if (!locked) throw new NotFoundError('Payment not found');

  if (locked.status === toStatus) return null;

  const allowed = VALID_PAYMENT_TRANSITIONS[locked.status];
  if (!allowed.includes(toStatus)) {
    throw new BadRequestError(
      `Invalid payment status transition: ${locked.status} -> ${toStatus}`,
    );
  }

  return locked;
}

export class PaymentService {
  constructor(
    private fxService: FxService,
    private ledgerService: LedgerService,
  ) {}

  // Entry point — called from POST /payments/process
  // Responds immediately, processes async
  async processPayment(
    request: ProcessPaymentRequest,
  ): Promise<{ paymentId: string; providerReference: string; status: string }> {
    const {
      invoiceId,
      invoiceNumber,
      invoiceCurrency,
      remainingAmount,
      recipientBusinessId,
      payerAccountId,
      paymentCurrency,
      paymentAmount,
      idempotencyKey,
    } = request;

    const paymentAmountMoney = Money.from(paymentAmount);
    const remainingAmountMoney = Money.from(remainingAmount);

    // 1. Idempotency
    const existingKey = await prisma.idempotencyKey.findUnique({
      where: { key: `payment:${idempotencyKey}` },
    });
    if (existingKey) return JSON.parse(existingKey.responseBody!);

    // 2. Validate payer account
    const payerAccount = await prisma.account.findUnique({
      where: { id: payerAccountId },
    });
    if (!payerAccount) throw new NotFoundError('Payer account not found');

    const availableBalance = Money.from(payerAccount.balance).subtract(
      Money.from(payerAccount.lockedAmount),
    );

    if (availableBalance.isLessThan(paymentAmountMoney)) {
      throw new BadRequestError(
        `Insufficient balance. Available: ${availableBalance.toDB()} ${payerAccount.currency}`,
      );
    }

    // 3. FX quote
    const { id: fxQuoteId, rate } = await this.fxService.getAndLockQuote({
      fromCurrency: paymentCurrency,
      toCurrency: invoiceCurrency,
    });

    const settlementAmount = rate.applyTo(paymentAmountMoney);

    if (settlementAmount.isGreaterThan(remainingAmountMoney)) {
      throw new BadRequestError(
        `Payment of ${settlementAmount.toDB()} ${invoiceCurrency} exceeds remaining balance of ${remainingAmountMoney.toDB()} ${invoiceCurrency}`,
      );
    }

    // 4. Get or create recipient account
    let recipientAccount = await prisma.account.findFirst({
      where: { businessId: recipientBusinessId, currency: invoiceCurrency },
    });
    if (!recipientAccount) {
      recipientAccount = await prisma.account.create({
        data: {
          businessId: recipientBusinessId,
          currency: invoiceCurrency,
          balance: '0.00',
          lockedAmount: '0.00',
        },
      });
    }

    // 5. Atomic DB transaction (with idempotency-key race protection)
    let payment;
    try {
      payment = await prisma.$transaction(async (tx) => {
        const providerReference = `PRV-${Date.now()}-${Math.random()
          .toString(36)
          .slice(2, 8)
          .toUpperCase()}`;

        const newPayment = await tx.payment.create({
          data: {
            invoiceId,
            payerAccountId,
            amount: paymentAmountMoney.toDB(),
            currency: paymentCurrency,
            settlementAmount: settlementAmount.toDB(),
            status: PaymentStatus.INITIATED,
            idempotencyKey,
            fxQuoteId,
            providerReference,
          },
        });

        // INITIATED -> PROCESSING the moment funds are locked + ledger debit fires
        await transitionPaymentStatus(
          tx,
          newPayment.id,
          PaymentStatus.PROCESSING,
        );
        await tx.payment.update({
          where: { id: newPayment.id },
          data: { status: PaymentStatus.PROCESSING },
        });

        // Lock payer funds
        await tx.account.update({
          where: { id: payerAccountId },
          data: {
            lockedAmount: Money.from(payerAccount.lockedAmount)
              .add(paymentAmountMoney)
              .toDB(),
          },
        });

        // Suspense account in payment currency holds funds while in-flight
        const paymentSuspense =
          await this.ledgerService.getOrCreateSuspenseAccount(
            tx,
            paymentCurrency,
          );

        // Ledger debit entry
        await this.ledgerService.recordPaymentDebit(tx, {
          payerAccountId,
          suspenseAccountId: paymentSuspense.id,
          amount: paymentAmountMoney,
          currency: paymentCurrency,
          invoiceId,
          paymentId: newPayment.id,
          invoiceNumber,
        });

        const result = {
          paymentId: newPayment.id,
          providerReference: newPayment.providerReference!,
          status: PaymentStatus.PROCESSING,
        };

        await tx.idempotencyKey.create({
          data: {
            key: `payment:${idempotencyKey}`,
            requestPath: 'POST /payments/process',
            responseBody: JSON.stringify(result),
          },
        });

        return newPayment;
      });
    } catch (error) {
      // Concurrent same-key request won the race — return the cached response
      // without firing a duplicate provider simulation.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const winner = await prisma.idempotencyKey.findUnique({
          where: { key: `payment:${idempotencyKey}` },
        });
        if (winner?.responseBody) return JSON.parse(winner.responseBody);
      }
      throw error;
    }

    // 6. Simulate async provider — fire and forget
    this.simulateProviderProcessing({
      payment,
      invoiceId,
      invoiceNumber,
      invoiceCurrency,
      settlementAmount,
      recipientAccount,
      payerAccount,
    }).catch(console.error);

    return {
      paymentId: payment.id,
      providerReference: payment.providerReference!,
      status: payment.status,
    };
  }

  private async simulateProviderProcessing(options: {
    payment: Payment;
    invoiceId: string;
    invoiceNumber: string;
    invoiceCurrency: string;
    settlementAmount: Money;
    recipientAccount: Account;
    payerAccount: Account;
  }) {
    const {
      payment,
      invoiceId,
      invoiceNumber,
      invoiceCurrency,
      settlementAmount,
      recipientAccount,
      payerAccount,
    } = options;

    // Simulate provider processing delay
    await new Promise((resolve) => setTimeout(resolve, 3000));

    const succeeded = Math.random() > 0.1; // 90% success rate

    console.log(
      `[Provider] ${payment.providerReference} → ${succeeded ? 'completed' : 'failed'}`,
    );

    if (succeeded) {
      await this.settlePayment({
        payment,
        settlementAmount,
        recipientAccount,
        payerAccount,
        invoiceCurrency,
        invoiceNumber,
      });
    } else {
      await this.reversePayment({
        payment,
        payerAccount,
        recipientAccount,
        invoiceNumber,
      });
    }

    // Fire webhook back to invoice service
    const webhookPayload: PaymentWebhookPayload = {
      invoiceId,
      paymentId: payment.id,
      providerReference: payment.providerReference!,
      status: succeeded ? 'completed' : 'failed',
      settlementAmount: settlementAmount.toDB(),
      currency: invoiceCurrency,
    };

    const rawBody = JSON.stringify(webhookPayload);

    const signature = signWebhookPayload({
      rawBody,
      secret: env.PAYMENT_SERVICE_SECRET_KEY,
    });

    await fetch(
      `http://localhost:${env.PORT}/api/v1/invoices/webhooks/payment-settled`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-webhook-signature': signature,
        },
        body: rawBody,
      },
    );
  }

  private async settlePayment(options: {
    payment: Payment;
    settlementAmount: Money;
    recipientAccount: Account;
    payerAccount: Account;
    invoiceCurrency: string;
    invoiceNumber: string;
  }) {
    const {
      payment,
      settlementAmount,
      recipientAccount,
      payerAccount,
      invoiceCurrency,
      invoiceNumber,
    } = options;

    await prisma.$transaction(async (tx) => {
      // Validates transition + locks the row; returns null if already COMPLETED
      const locked = await transitionPaymentStatus(
        tx,
        payment.id,
        PaymentStatus.COMPLETED,
      );
      if (!locked) return;

      await tx.payment.update({
        where: { id: payment.id },
        data: { status: PaymentStatus.COMPLETED, completedAt: new Date() },
      });

      // Deduct from payer + release lock
      await tx.account.update({
        where: { id: payment.payerAccountId },
        data: {
          balance: Money.from(payerAccount.balance)
            .subtract(Money.from(payment.amount))
            .toDB(),
          lockedAmount: Money.from(payerAccount.lockedAmount)
            .subtract(Money.from(payment.amount))
            .toDB(),
        },
      });

      // Credit recipient
      await tx.account.update({
        where: { id: recipientAccount.id },
        data: {
          balance: Money.from(recipientAccount.balance)
            .add(settlementAmount)
            .toDB(),
        },
      });

      // Settlement: invoice-currency suspense → recipient account
      const invoiceSuspense =
        await this.ledgerService.getOrCreateSuspenseAccount(
          tx,
          invoiceCurrency,
        );

      await this.ledgerService.recordPaymentSettlement(tx, {
        suspenseAccountId: invoiceSuspense.id,
        recipientAccountId: recipientAccount.id,
        amount: settlementAmount,
        currency: invoiceCurrency,
        invoiceId: payment.invoiceId,
        paymentId: payment.id,
        invoiceNumber,
      });
    });
  }

  private async reversePayment(options: {
    payment: Payment;
    payerAccount: Account;
    recipientAccount: Account;
    invoiceNumber: string;
  }) {
    const { payment, payerAccount, invoiceNumber } = options;

    await prisma.$transaction(async (tx) => {
      // Reversal happens atomically with the failure, so we transition
      // PROCESSING -> REVERSED directly. Returns null on replay.
      const locked = await transitionPaymentStatus(
        tx,
        payment.id,
        PaymentStatus.REVERSED,
      );
      if (!locked) return;

      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: PaymentStatus.REVERSED,
          failedAt: new Date(),
          reversedAt: new Date(),
        },
      });

      // Release locked funds back to payer
      await tx.account.update({
        where: { id: payment.payerAccountId },
        data: {
          lockedAmount: Money.from(payerAccount.lockedAmount)
            .subtract(Money.from(payment.amount))
            .toDB(),
        },
      });

      // Reversal: payment-currency suspense → payer account
      const paymentSuspense =
        await this.ledgerService.getOrCreateSuspenseAccount(
          tx,
          payment.currency,
        );

      await this.ledgerService.recordPaymentReversal(tx, {
        suspenseAccountId: paymentSuspense.id,
        payerAccountId: payment.payerAccountId,
        amount: Money.from(payment.amount),
        currency: payment.currency,
        invoiceId: payment.invoiceId,
        paymentId: payment.id,
        invoiceNumber,
      });
    });
  }
}
