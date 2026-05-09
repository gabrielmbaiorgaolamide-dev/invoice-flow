import { Router } from 'express';
import invoiceRouter from '../_modules/invoice/routes';
import nrsRouter from '../_modules/nrs_verification/routes';
import paymentRouter from '../_modules/payment/routes';

const globalRouter = Router();

globalRouter.use('/invoices', invoiceRouter);
globalRouter.use('/nrs', nrsRouter);
globalRouter.use('/payments', paymentRouter);

export default globalRouter;
