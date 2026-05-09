import { Request, Response } from 'express';
import { asyncErrorWrapper } from '../../utils/async-handler.utils';
import { NRSVerificationService } from './service';
import { apiResponse } from '../../utils/response.utils';

export class NRSVerificationController {
  constructor(private verificationService: NRSVerificationService) {}

  submitForVerification = asyncErrorWrapper(
    async (req: Request, res: Response) => {
      const { invoiceId, invoiceNumber } = req.body;

      await this.verificationService.submitForVerification({
        invoiceId,
        invoiceNumber,
      });

      return res.status(202).json(
        apiResponse({
          data: undefined,
          message: 'Invoice queued for NRS verification',
        }),
      );
    },
  );
}
