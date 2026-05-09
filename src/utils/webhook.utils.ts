import crypto from 'crypto';
import prisma from '../prisma/client';

export const signWebhookPayload = (options: {
  rawBody: string;
  secret: string;
}) => {
  return crypto
    .createHmac('sha256', options.secret)
    .update(options.rawBody)
    .digest('hex');
};

export const verifyWebhookSignature = (options: {
  rawBody: string;
  signature: string;
  secret: string;
}) => {
  const { rawBody, signature, secret } = options;

  const expectedSignature = signWebhookPayload({ rawBody, secret });

  const expectedBuf = Buffer.from(expectedSignature, 'hex');
  const receivedBuf = Buffer.from(signature, 'hex');

  if (expectedBuf.length !== receivedBuf.length) return false;

  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
};

export const logWebhookEvent = async (options: {
  provider: string;
  rawBody: string;
  headers: string;
  signature: string;
  paymentRef?: string;
}) => {
  const { provider, rawBody, headers, signature, paymentRef = '' } = options;

  return await prisma.webhookLog.create({
    data: {
      provider,
      rawBody,
      headers,
      signature,
      paymentRef,
    },
  });
};

export const updateWebhookLog = async (options: {
  id: string;
  updateData: Partial<{
    nrsReference?: string;
    paymentRef?: string;
    errorMessage?: string;
  }>;
}) => {
  const { id, updateData } = options;

  return prisma.webhookLog.update({
    where: { id },
    data: { ...updateData, processed: true, processedAt: new Date() },
  });
};
