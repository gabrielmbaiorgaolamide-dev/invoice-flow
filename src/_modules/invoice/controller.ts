import { asyncErrorWrapper } from '../../utils/async-handler.utils';
import { apiResponse } from '../../utils/response.utils';
import { InvoiceService } from './service';
import { Request, Response } from 'express';
import {
  getBusinessIdFromRequest,
  getIdempotencyKeyFromHeaders,
} from '../../utils/global.utils';
import { InvoiceStatus } from '@prisma/client';
import { initiatePaymentSchema } from '../payment/schema';

export class InvoiceController {
  constructor(private invoiceService: InvoiceService) {}

  createInvoice = asyncErrorWrapper(async (req: Request, res: Response) => {
    const businessId = getBusinessIdFromRequest(req);
    const idempotencyKey = getIdempotencyKeyFromHeaders(req);
    const payload = req.body;

    const invoice = await this.invoiceService.createInvoice({
      payload,
      businessId,
      idempotencyKey,
    });

    res
      .status(201)
      .json(
        apiResponse({ data: invoice, message: 'Invoice created successfully' }),
      );
  });

  getInvoice = asyncErrorWrapper(async (req: Request, res: Response) => {
    const businessId = getBusinessIdFromRequest(req);
    const { invoiceId } = req.params;

    const invoice = await this.invoiceService.getInvoice({
      invoiceId,
      businessId,
    });

    res.json(
      apiResponse({
        data: invoice,
        message: 'Invoice retrieved successfully',
      }),
    );
  });

  getInvoices = asyncErrorWrapper(async (req: Request, res: Response) => {
    const businessId = getBusinessIdFromRequest(req);

    const {
      status,
      from,
      to,
      page = '1',
      limit = '20',
    } = req.query as {
      status?: InvoiceStatus;
      from?: string;
      to?: string;
      page?: string;
      limit?: string;
    };

    const invoices = await this.invoiceService.getInvoices({
      businessId,
      status,
      from,
      to,
      page: parseInt(page, 10),
      limit: parseInt(limit, 10),
    });

    res.json(
      apiResponse({
        data: invoices,
        message: 'Invoices retrieved successfully',
      }),
    );
  });

  payInvoice = asyncErrorWrapper(async (req: Request, res: Response) => {
    const businessId = getBusinessIdFromRequest(req);
    const { invoiceId } = req.params;
    const idempotencyKey = getIdempotencyKeyFromHeaders(req);

    const payload = initiatePaymentSchema.parse(req.body);

    const result = await this.invoiceService.payInvoice({
      invoiceId,
      businessId,
      payload,
      idempotencyKey,
    });

    res.status(202).json(
      apiResponse({
        data: result,
        message: 'Payment accepted for processing',
      }),
    );
  });
}
