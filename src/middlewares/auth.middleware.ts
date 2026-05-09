import { UnauthorizedError } from '../common/errors/app-error';
import prisma from '../prisma/client';
import { asyncErrorWrapper } from '../utils/async-handler.utils';

// Mock auth: identifies the caller by `X-Business-Id` header. If the header
// is absent we fall back to the seeded business (`acme@test.com`) so the API
// is convenient to exercise out of the box. In a real system this would be
// replaced by JWT/session-based authentication.
export default class AuthMiddleware {
  mockAuthenticate = asyncErrorWrapper(async (req, res, next) => {
    const headerBusinessId = req.headers['x-business-id'] as string | undefined;

    const business = headerBusinessId
      ? await prisma.business.findUnique({ where: { id: headerBusinessId } })
      : await prisma.business.findUnique({
          where: { email: 'acme@test.com' },
        });

    if (!business) {
      throw new UnauthorizedError(
        headerBusinessId
          ? 'Unknown X-Business-Id'
          : 'No X-Business-Id header and seeded fallback business not found',
      );
    }

    req.business = business;
    next();
  });
}
