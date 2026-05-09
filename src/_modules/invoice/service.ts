import { InvoiceStatus, Invoice, PaymentStatus, Prisma } from '@prisma/client';
import { BadRequestError, NotFoundError } from '../../common/errors/app-error';
import prisma from '../../prisma/client';
import { CreateInvoiceInput } from './schema';
import { processInvoiceLineItems } from './utils';
import { InitiatePaymentInput } from '../payment/schema';
import { Money } from '../../utils/money.utils';
import { PaymentWebhookPayload, ProcessPaymentRequest } from '../payment/types';
import { env } from '../../config/env.config';

export class InvoiceService {
  async createInvoice(options: {
    payload: CreateInvoiceInput;
    businessId: string;
    idempotencyKey: string;
  }) {
    const { payload, businessId, idempotencyKey } = options;

    // check if idempotency key exists
    const existing = await prisma.idempotencyKey.findUnique({
      where: { key: `invoice:${idempotencyKey}` },
    });

    if (existing) {
      return JSON.parse(existing.responseBody!);
    }

    const { customerId, currency, entities } = payload;

    const customer = await prisma.customer.findFirst({
      where: { id: customerId, businessId },
    });

    if (!customer) {
      throw new NotFoundError('Customer not found');
    }

    const { subtotal, vatAmount, whtAmount, netAmount, lineItems } =
      processInvoiceLineItems(entities);

    let invoice;
    try {
      invoice = await prisma.$transaction(async (tx) => {
        const invoice = await tx.invoice.create({
          data: {
            businessId,
            customerId,
            currency,
            invoiceNumber: `INV-${Date.now()}`,
            subtotal: subtotal.toDB(),
            vatAmount: vatAmount.toDB(),
            whtAmount: whtAmount.toDB(),
            totalAmount: netAmount.toDB(),
            status: InvoiceStatus.PENDING_NRS_VERIFICATION,
            issuedAt: null,
            lineItems: {
              create: lineItems,
            },
            statusHistory: {
              create: {
                toStatus: InvoiceStatus.PENDING_NRS_VERIFICATION,
                reason: 'Invoice created, pending NRS registration',
              },
            },
          },
          include: {
            lineItems: true,
            statusHistory: true,
          },
        });

        await tx.idempotencyKey.create({
          data: {
            key: `invoice:${idempotencyKey}`,
            requestPath: 'POST /invoices',
            responseBody: JSON.stringify(invoice),
          },
        });

        return invoice;
      });
    } catch (error) {
      // Concurrent request with the same Idempotency-Key won the race. The
      // transaction rolled back; return the winner's stored response.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        const winner = await prisma.idempotencyKey.findUnique({
          where: { key: `invoice:${idempotencyKey}` },
        });
        if (winner?.responseBody) return JSON.parse(winner.responseBody);
      }
      throw error;
    }

    await fetch(
      `http://localhost:${env.PORT}/api/v1/nrs/submit-for-verification`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          invoiceId: invoice.id,
          invoiceNumber: invoice.invoiceNumber,
        }),
      },
    );

    return invoice;
  }

  async getInvoice(options: { invoiceId: string; businessId: string }) {
    const invoice = await prisma.invoice.findFirst({
      where: {
        id: options.invoiceId,
        businessId: options.businessId,
      },

      include: {
        lineItems: true,
        customer: true,
        statusHistory: {
          orderBy: { createdAt: 'asc' },
        },
        payments: {
          include: {
            fxQuote: true,
          },
        },
        ledgerEntries: {
          orderBy: { createdAt: 'asc' },
        },
      },
    });

    if (!invoice) {
      throw new NotFoundError('Invoice not found');
    }

    return invoice;
  }

  async getInvoices(options: {
    businessId: string;
    status?: InvoiceStatus;
    from?: string;
    to?: string;
    page: number;
    limit: number;
  }) {
    const { businessId, status, from, to, page, limit } = options;

    const skip = (page - 1) * limit;

    const where: Prisma.InvoiceWhereInput = {
      businessId,
      ...(status && { status }),
      ...(from || to
        ? {
            createdAt: {
              ...(from && { gte: new Date(from) }),
              ...(to && { lte: new Date(to) }),
            },
          }
        : {}),
    };

    const [invoices, invoiceCount] = await prisma.$transaction([
      prisma.invoice.findMany({
        where,
        skip,
        take: limit,
        include: { customer: true },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.invoice.count({ where }),
    ]);

    return {
      data: invoices,
      meta: {
        total: invoiceCount,
        page,
        limit,
        pages: Math.ceil(invoiceCount / limit),
      },
    };
  }

  async markInvoiceAsIssued(options: {
    invoiceId: string;
    nrsReference: string;
    success: boolean;
  }) {
    const invoice = await prisma.invoice.findUnique({
      where: {
        id: options.invoiceId,
      },
    });

    if (!invoice) {
      return {
        success: false,
        errMsg: 'Invoice not found',
      };
    }

    if (invoice.status !== InvoiceStatus.PENDING_NRS_VERIFICATION) {
      return {
        success: false,
        errMsg: 'Invoice not pending NRS verification',
      };
    }

    const updateData = options.success
      ? {
          status: InvoiceStatus.ISSUED,
          nrsReference: options.nrsReference,
          issuedAt: new Date(),
          paymentLink: `https://invoice-flow.com/pay/${invoice.id}`,
          statusHistory: {
            create: {
              fromStatus: InvoiceStatus.PENDING_NRS_VERIFICATION,
              toStatus: InvoiceStatus.ISSUED,
              reason: 'NRS verification completed successfully',
            },
          },
        }
      : {
          status: InvoiceStatus.CANCELLED,
          cancellationReason: 'NRS verification failed',
          statusHistory: {
            create: {
              fromStatus: InvoiceStatus.PENDING_NRS_VERIFICATION,
              toStatus: InvoiceStatus.CANCELLED,
              reason: 'NRS verification failed',
            },
          },
        };

    const updatedInvoice = await prisma.invoice.update({
      where: { id: options.invoiceId },
      data: updateData,
      include: { statusHistory: true },
    });

    return {
      success: true,
      data: updatedInvoice,
    };
  }

  async payInvoice(options: {
    invoiceId: string;
    businessId: string;
    payload: InitiatePaymentInput;
    idempotencyKey: string;
  }) {
    const { invoiceId, businessId, payload, idempotencyKey } = options;

    // InvoiceService owns all invoice validation
    const invoice = await prisma.invoice.findFirst({
      where: { id: invoiceId, businessId },
    });

    if (!invoice) throw new NotFoundError('Invoice not found');

    if (invoice.status === InvoiceStatus.DRAFT) {
      throw new BadRequestError('Invoice is still in draft');
    }

    if (invoice.status === InvoiceStatus.PENDING_NRS_VERIFICATION) {
      throw new BadRequestError('Invoice is pending NRS verification');
    }

    if (invoice.status === InvoiceStatus.PAID) {
      throw new BadRequestError('Invoice is already fully paid');
    }

    if (invoice.status === InvoiceStatus.CANCELLED) {
      throw new BadRequestError('Invoice has been cancelled');
    }

    const totalAmount = Money.from(invoice.totalAmount);
    const amountPaid = Money.from(invoice.amountPaid ?? '0.00');
    const remainingAmount = totalAmount.subtract(amountPaid);

    // Build the request body for the payment service
    const paymentRequest: ProcessPaymentRequest = {
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      invoiceCurrency: invoice.currency,
      remainingAmount: remainingAmount.toDB(),
      recipientBusinessId: invoice.businessId,
      payerAccountId: payload.payerAccountId,
      paymentCurrency: payload.currency,
      paymentAmount: payload.amount,
      idempotencyKey,
    };

    // Self-request to payment service — treats it as external
    const response = await fetch(
      `http://localhost:${env.PORT}/api/v1/payments/process`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(paymentRequest),
      },
    );

    if (!response.ok) {
      const error = await response.json();
      throw new BadRequestError(
        error?.message ?? 'Payment service returned an error',
      );
    }

    const result = await response.json();
    return result.data;
  }

  // Replay-safe: recomputes amountPaid as the SUM of COMPLETED payments
  // under a row lock. A duplicated webhook delivery is a no-op because the
  // recomputed sum equals the already-stored amountPaid.
  async handlePaymentWebhook(payload: PaymentWebhookPayload) {
    const { invoiceId, paymentId, status } = payload;

    return prisma.$transaction(async (tx) => {
      // Lock the invoice row for the duration of the transaction
      const [locked] = await tx.$queryRaw<Invoice[]>`
        SELECT * FROM "Invoice" WHERE id = ${invoiceId} FOR UPDATE
      `;
      if (!locked) return { success: false, errMsg: 'Invoice not found' };

      // Terminal states are immutable
      if (
        locked.status === InvoiceStatus.PAID ||
        locked.status === InvoiceStatus.CANCELLED
      ) {
        return { success: true };
      }

      if (status !== 'completed') {
        // Failed payments don't mutate invoice state — the Payment row + ledger
        // entries already record the failure. No-op so replays stay idempotent.
        return { success: true };
      }

      // Authoritative amount paid = sum of all COMPLETED payments
      const aggregate = await tx.payment.aggregate({
        where: { invoiceId, status: PaymentStatus.COMPLETED },
        _sum: { settlementAmount: true },
      });

      const newAmountPaid = Money.from(
        aggregate._sum.settlementAmount ?? '0.00',
      );
      const currentAmountPaid = Money.from(locked.amountPaid ?? '0.00');

      if (newAmountPaid.isEqualTo(currentAmountPaid)) {
        // Replay — nothing to do
        return { success: true };
      }

      const totalAmount = Money.from(locked.totalAmount);
      const isFullyPaid = newAmountPaid.isGreaterThanOrEqualTo(totalAmount);
      const newStatus = isFullyPaid
        ? InvoiceStatus.PAID
        : InvoiceStatus.PARTIALLY_PAID;

      await tx.invoice.update({
        where: { id: invoiceId },
        data: {
          amountPaid: newAmountPaid.toDB(),
          status: newStatus,
          statusHistory: {
            create: {
              fromStatus: locked.status,
              toStatus: newStatus,
              reason: `Payment ${paymentId} settled successfully`,
            },
          },
        },
      });

      return { success: true };
    });
  }
}
