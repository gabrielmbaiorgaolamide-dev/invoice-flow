import { Request, Response } from 'express';
import { asyncErrorWrapper } from '../../utils/async-handler.utils';
import { apiResponse } from '../../utils/response.utils';
import { PaymentService } from './service';

export class PaymentController {
  constructor(private paymentService: PaymentService) {}

  // Internal endpoint — called only by InvoiceService self-request
  processPayment = asyncErrorWrapper(async (req: Request, res: Response) => {
    const result = await this.paymentService.processPayment(req.body);

    // Respond immediately — processing continues async
    res.status(202).json(
      apiResponse({
        data: result,
        message: 'Payment accepted for processing',
      }),
    );
  });
}
