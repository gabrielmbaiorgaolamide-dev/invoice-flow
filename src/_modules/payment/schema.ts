import { z } from 'zod';

// What the client sends to POST /invoices/:id/pay
export const initiatePaymentSchema = z.object({
  payerAccountId: z.uuid('Invalid account ID'),
  amount: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, 'Amount must be a valid decimal'),
  currency: z
    .string()
    .length(3, 'Currency must be 3 letters')
    .transform((v) => v.toUpperCase()),
});

export type InitiatePaymentInput = z.infer<typeof initiatePaymentSchema>;

// What InvoiceService sends to POST /payments/process (internal)
export const processPaymentSchema = z.object({
  invoiceId: z.uuid(),
  invoiceNumber: z.string(),
  invoiceCurrency: z.string().length(3),
  remainingAmount: z.string(),
  recipientBusinessId: z.uuid(),
  payerAccountId: z.uuid(),
  paymentCurrency: z.string().length(3),
  paymentAmount: z.string(),
  idempotencyKey: z.string(),
});
