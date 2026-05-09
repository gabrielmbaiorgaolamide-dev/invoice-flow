import { Router } from 'express';
import container from '../../common/container/container';
import { validateRequestBody } from '../../middlewares/validate.middleware';
import { processPaymentSchema } from './schema';

const paymentRouter = Router();
const paymentController = container.resolve('paymentController');

// No auth middleware — this is an internal route called only by InvoiceService
paymentRouter.post(
  '/process',
  validateRequestBody(processPaymentSchema),
  paymentController.processPayment.bind(paymentController),
);

export default paymentRouter;
