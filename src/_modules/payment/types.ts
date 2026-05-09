export interface ProcessPaymentRequest {
  invoiceId: string;
  invoiceNumber: string;
  invoiceCurrency: string;
  remainingAmount: string;
  recipientBusinessId: string;
  payerAccountId: string;
  paymentCurrency: string;
  paymentAmount: string;
  idempotencyKey: string;
}

export interface ProcessPaymentResponse {
  paymentId: string;
  providerReference: string;
  status: string;
  message: string;
}

export interface PaymentWebhookPayload {
  invoiceId: string;
  paymentId: string;
  providerReference: string;
  status: 'completed' | 'failed';
  settlementAmount: string;
  currency: string;
}
