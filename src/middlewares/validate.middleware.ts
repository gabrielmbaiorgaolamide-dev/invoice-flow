import { ZodError, ZodSchema } from 'zod';
import { Request, Response, NextFunction } from 'express';
import { ParsedQs } from 'qs';
import { BadRequestError } from '../common/errors/app-error';
import { asyncErrorWrapper } from '../utils/async-handler.utils';

const getZodErrorMessages = (error: ZodError) => {
  return error.issues
    .map((issue) => {
      const path = issue.path.join('.');
      return path ? `${path}: ${issue.message}` : issue.message;
    })
    .join('; ');
};

export const validateRequestBody = (schema: ZodSchema) => {
  return asyncErrorWrapper(
    async (req: Request, res: Response, next: NextFunction) => {
      const validationResult = schema.safeParse(req.body);

      if (!validationResult.success) {
        throw new BadRequestError(getZodErrorMessages(validationResult.error));
      }

      // Replace the request body with the validated data
      req.body = validationResult.data;
      next();
    },
  );
};

export const validateRequestQuery = (schema: ZodSchema) => {
  return asyncErrorWrapper(
    async (req: Request, res: Response, next: NextFunction) => {
      const validationResult = schema.safeParse(req.query);

      if (!validationResult.success) {
        throw new BadRequestError(getZodErrorMessages(validationResult.error));
      }

      // Replace the request query with the validated data
      req.query = validationResult.data as ParsedQs;
      next();
    },
  );
};
