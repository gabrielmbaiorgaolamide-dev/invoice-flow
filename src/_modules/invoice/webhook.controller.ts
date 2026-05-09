import { Request, Response } from 'express';
import { apiResponse } from '../../utils/response.utils';
import { InvoiceService } from './service';
import { UnauthenticatedError } from '../../common/errors/app-error';
import {
  logWebhookEvent,
  updateWebhookLog,
  verifyWebhookSignature,
} from '../../utils/webhook.utils';
import { PaymentWebhookPayload } from '../payment/types';
import { env } from '../../config/env.config';

export class InvoiceWebhookController {
  constructor(private invoiceService: InvoiceService) {}

  handleInvoiceVerified = async (
    req: Request & { rawBody?: string },
    res: Response,
  ) => {
    const signature = req.headers['x-webhook-signature'] as string;

    const rawBody = (req.rawBody as string) || '';

    if (
      !signature ||
      !verifyWebhookSignature({
        rawBody,
        signature,
        secret: env.NRS_SECRET_KEY,
      })
    ) {
      throw new UnauthenticatedError('Invalid webhook signature');
    }

    const webhookLog = await logWebhookEvent({
      provider: 'NRS',
      rawBody,
      headers: JSON.stringify(req.headers),
      signature,
    });

    try {
      const { invoiceId, nrsReference, success } = req.body;

      const result = await this.invoiceService.markInvoiceAsIssued({
        invoiceId,
        nrsReference,
        success,
      });

      if (!result.success) {
        updateWebhookLog({
          id: webhookLog.id,
          updateData: {
            errorMessage: result.errMsg || 'Unknown error',
          },
        });
      } else {
        updateWebhookLog({
          id: webhookLog.id,
          updateData: {
            nrsReference: nrsReference,
          },
        });
      }

      res.status(200).json(
        apiResponse({
          data: null,
          message: 'Webhook processed successfully',
        }),
      );
    } catch (error) {
      await updateWebhookLog({
        id: webhookLog.id,
        updateData: {
          errorMessage: (error as Error).message || 'Unknown error',
        },
      });

      return res.status(200).json(apiResponse({ data: null, message: 'OK' }));
    }
  };

  handlePaymentSettled = async (
    req: Request & { rawBody?: string },
    res: Response,
  ) => {
    const signature = req.headers['x-webhook-signature'] as string;
    const rawBody = (req.rawBody as string) || '';

    // Only non-200 when the request itself is bad — invalid signature from sender
    if (
      !signature ||
      !verifyWebhookSignature({
        rawBody,
        signature,
        secret: env.PAYMENT_SERVICE_SECRET_KEY,
      })
    ) {
      throw new UnauthenticatedError('Invalid webhook signature');
    }

    const webhookLog = await logWebhookEvent({
      provider: 'payment-service',
      rawBody,
      headers: JSON.stringify(req.headers),
      signature,
    });

    try {
      const payload = req.body as PaymentWebhookPayload;

      const result = await this.invoiceService.handlePaymentWebhook(payload);

      if (!result.success) {
        updateWebhookLog({
          id: webhookLog.id,
          updateData: {
            errorMessage: result.errMsg || 'Unknown error',
          },
        });
      } else {
        updateWebhookLog({
          id: webhookLog.id,
          updateData: {},
        });
      }

      res.status(200).json(
        apiResponse({
          data: null,
          message: 'Webhook processed successfully',
        }),
      );
    } catch (error) {
      await updateWebhookLog({
        id: webhookLog.id,
        updateData: {
          errorMessage: (error as Error).message || 'Unknown error',
        },
      });

      return res.status(200).json(apiResponse({ data: null, message: 'OK' }));
    }
  };
}
