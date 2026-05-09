import { Request, Response, NextFunction } from 'express';

export const asyncErrorWrapper = (
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) => {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
};

export const syncErrorWrapper = (fn: () => unknown) => {
  try {
    fn();
  } catch (error) {
    console.error('Sync Error Wrapper:', error);
    throw error;
  }
};
