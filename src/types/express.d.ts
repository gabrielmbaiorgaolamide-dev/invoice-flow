import { Business } from '@prisma/client';

declare global {
  namespace Express {
    interface Request {
      business?: Business;
      rawBody?: string;
    }
  }
}

export {};
