import { Request, Response, NextFunction } from 'express';
import { AppError } from '../common/errors/app-error';

export const globalErrorHandler = (
  err: Error,
  _: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  __: NextFunction,
) => {
  console.error('Global Error Handler: ', err);

  if (err instanceof AppError) {
    return res
      .status(err.statusCode)
      .json({
        success: false,
        message: err.message,
      })
      .end();
  }

  res
    .status(500)
    .json({
      success: false,
      message: 'An error occurred.',
    })
    .end();
};
