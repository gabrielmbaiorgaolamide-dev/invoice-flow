import { AccountType, LedgerEntryType, Prisma } from '@prisma/client';
import { Money } from '../../utils/money.utils';

type PrismaTx = Prisma.TransactionClient;

export class LedgerService {
  async getOrCreateSuspenseAccount(tx: PrismaTx, currency: string) {
    const existing = await tx.account.findFirst({
      where: { type: AccountType.SUSPENSE, currency },
    });

    if (existing) return existing;

    return tx.account.create({
      data: {
        type: AccountType.SUSPENSE,
        currency,
        balance: '0.00',
        lockedAmount: '0.00',
      },
    });
  }

  private async createDoubleEntry(
    tx: PrismaTx,
    options: {
      debitAccountId: string;
      creditAccountId: string;
      amount: Money;
      currency: string;
      description: string;
      invoiceId?: string;
      paymentId?: string;
    },
  ) {
    const {
      debitAccountId,
      creditAccountId,
      amount,
      currency,
      description,
      invoiceId,
      paymentId,
    } = options;

    const debitEntry = await tx.ledgerEntry.create({
      data: {
        accountId: debitAccountId,
        entryType: LedgerEntryType.DEBIT,
        amount: amount.toDB(),
        currency,
        description,
        invoiceId,
        paymentId,
      },
    });

    const creditEntry = await tx.ledgerEntry.create({
      data: {
        accountId: creditAccountId,
        entryType: LedgerEntryType.CREDIT,
        amount: amount.toDB(),
        currency,
        description,
        invoiceId,
        paymentId,
        counterEntryId: debitEntry.id,
      },
    });

    await tx.ledgerEntry.update({
      where: { id: debitEntry.id },
      data: { counterEntryId: creditEntry.id },
    });

    return { debitEntry, creditEntry };
  }

  async recordPaymentDebit(
    tx: PrismaTx,
    options: {
      payerAccountId: string;
      suspenseAccountId: string;
      amount: Money;
      currency: string;
      invoiceId: string;
      paymentId: string;
      invoiceNumber: string;
    },
  ) {
    return this.createDoubleEntry(tx, {
      debitAccountId: options.payerAccountId,
      creditAccountId: options.suspenseAccountId,
      amount: options.amount,
      currency: options.currency,
      description: `Payment initiated for invoice ${options.invoiceNumber}`,
      invoiceId: options.invoiceId,
      paymentId: options.paymentId,
    });
  }

  async recordPaymentSettlement(
    tx: PrismaTx,
    options: {
      suspenseAccountId: string;
      recipientAccountId: string;
      amount: Money;
      currency: string;
      invoiceId: string;
      paymentId: string;
      invoiceNumber: string;
    },
  ) {
    return this.createDoubleEntry(tx, {
      debitAccountId: options.suspenseAccountId,
      creditAccountId: options.recipientAccountId,
      amount: options.amount,
      currency: options.currency,
      description: `Payment settled for invoice ${options.invoiceNumber}`,
      invoiceId: options.invoiceId,
      paymentId: options.paymentId,
    });
  }

  // Unwinds the initiation move when a PROCESSING payment is rejected by the
  // provider. Mirror image of recordPaymentDebit. Recipient never appears
  // because they were never credited in the first place.
  async recordPaymentFailure(
    tx: PrismaTx,
    options: {
      suspenseAccountId: string;
      payerAccountId: string;
      amount: Money;
      currency: string;
      invoiceId: string;
      paymentId: string;
      invoiceNumber: string;
    },
  ) {
    return this.createDoubleEntry(tx, {
      debitAccountId: options.suspenseAccountId,
      creditAccountId: options.payerAccountId,
      amount: options.amount,
      currency: options.currency,
      description: `Payment failed for invoice ${options.invoiceNumber}`,
      invoiceId: options.invoiceId,
      paymentId: options.paymentId,
    });
  }
}
