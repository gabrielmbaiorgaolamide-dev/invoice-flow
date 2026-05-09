import { Router } from 'express';
import container from '../../common/container/container';
import { validateRequestBody } from '../../middlewares/validate.middleware';
import { createInvoiceSchema } from './schema';
import { initiatePaymentSchema } from '../payment/schema';

const invoiceRouter = Router();
const invoiceController = container.resolve('invoiceController');
const authMiddleware = container.resolve('authMiddleware');

const InvoiceWebhookController = container.resolve('invoiceWebHookController');

invoiceRouter.post(
  '/webhooks/nrs-verification',
  InvoiceWebhookController.handleInvoiceVerified.bind(InvoiceWebhookController),
);

invoiceRouter.post(
  '/webhooks/payment-settled',
  InvoiceWebhookController.handlePaymentSettled.bind(InvoiceWebhookController),
);

invoiceRouter.use(authMiddleware.mockAuthenticate.bind(authMiddleware));

invoiceRouter.post(
  '/:invoiceId/pay',
  validateRequestBody(initiatePaymentSchema),
  invoiceController.payInvoice.bind(invoiceController),
);

invoiceRouter
  .route('/:invoiceId')
  .get(invoiceController.getInvoice.bind(invoiceController));

invoiceRouter
  .route('/')
  .post(
    validateRequestBody(createInvoiceSchema),
    invoiceController.createInvoice.bind(invoiceController),
  )
  .get(invoiceController.getInvoices.bind(invoiceController));

export default invoiceRouter;
