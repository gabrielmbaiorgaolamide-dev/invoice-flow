import { env } from '../../config/env.config';
import { signWebhookPayload } from '../../utils/webhook.utils';
import { VerifyInvoicePayload } from './types';

export class NRSVerificationService {
  async submitForVerification(payload: VerifyInvoicePayload) {
    console.log(
      `Invoice submitted to NRS for verification: ${JSON.stringify(payload)}`,
    );

    setTimeout(async () => {
      console.log(
        `NRS verification completed for invoice: ${payload.invoiceId}`,
      );

      const nrsReference = `NRS-${payload.invoiceId}-${Date.now()}`;

      const webhookBody = JSON.stringify({
        invoiceId: payload.invoiceId,
        nrsReference,
        success: true,
      });

      const signature = signWebhookPayload({
        rawBody: webhookBody,
        secret: env.NRS_SECRET_KEY,
      });

      await fetch(
        `http://localhost:${env.PORT}/api/v1/invoices/webhooks/nrs-verification`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-webhook-signature': signature,
          },
          body: webhookBody,
        },
      );
    }, 5000);

    return true;
  }
}
