import { Request } from 'express';
import { env } from '../config/env.config';
import { BadRequestError, UnauthorizedError } from '../common/errors/app-error';

export const isDevEnvironment = env.NODE_ENV === 'development';

export const isProdEnvironment = env.NODE_ENV === 'production';

export const getBusinessIdFromRequest = (req: Request): string => {
  const businessId = req?.business?.id;

  if (!businessId) {
    throw new UnauthorizedError('Business not found');
  }

  return businessId;
};

export const getIdempotencyKeyFromHeaders = (req: Request) => {
  const key = req.headers['idempotency-key'] as string;

  if (!key) throw new BadRequestError('Idempotency-key header is required');

  return key;
};
