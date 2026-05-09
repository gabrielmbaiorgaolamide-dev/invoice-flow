import { InvoiceStatus } from '@prisma/client';
import { z } from 'zod';

const invoiceEntitiesSchema = z.object({
  description: z
    .string()
    .min(3, 'Description must be at least 3 characters long'),

  quantity: z
    .number()
    .positive('Quantity must be a positive number')
    .min(1, 'Quantity must be at least 1'),

  unitPrice: z
    .number()
    .positive('Unit price must be a positive number')
    .min(0.01, 'Unit price must be at least 0.01'),

  vatPercent: z
    .number()
    .min(0, 'VAT rate cannot be negative')
    .max(100, 'VAT rate cannot exceed 100'),

  whtPercent: z
    .number()
    .min(0, 'WHT rate cannot be negative')
    .max(100, 'WHT rate cannot exceed 100'),
});

export const createInvoiceSchema = z.object({
  customerId: z.uuid(),
  currency: z.string().length(3, 'Currency must be a 3-letter code'),
  entities: z
    .array(invoiceEntitiesSchema)
    .min(1, 'At least one entity is required'),
});

export type CreateInvoiceInput = z.infer<typeof createInvoiceSchema>;

export const listInvoiceSchema = z.object({
  status: z.enum(InvoiceStatus).optional(),
  from: z.string().datetime().optional(),
  to: z.string().datetime().optional(),
  page: z.coerce.number().min(1).default(1),
  limit: z.coerce.number().min(1).max(100).default(20),
});
