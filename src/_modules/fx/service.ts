import prisma from '../../prisma/client';
import { BadRequestError } from '../../common/errors/app-error';
import { FxRate } from '../../utils/fx-rate.utils';

const MOCK_RATES: Record<string, Record<string, string>> = {
  NGN: {
    NGN: '1.0000000000',
    USD: '0.0006312500',
    GBP: '0.0005000000',
    EUR: '0.0005800000',
  },
  USD: {
    NGN: '1580.0000000000',
    USD: '1.0000000000',
    GBP: '0.7900000000',
    EUR: '0.9200000000',
  },
  GBP: {
    NGN: '2000.0000000000',
    USD: '1.2700000000',
    GBP: '1.0000000000',
    EUR: '1.1700000000',
  },
  EUR: {
    NGN: '1720.0000000000',
    USD: '1.0900000000',
    GBP: '0.8600000000',
    EUR: '1.0000000000',
  },
};

export class FxService {
  async getAndLockQuote(options: {
    fromCurrency: string;
    toCurrency: string;
  }): Promise<{ id: string; rate: FxRate }> {
    const { fromCurrency, toCurrency } = options;

    const rawRate =
      fromCurrency === toCurrency
        ? '1.0000000000'
        : MOCK_RATES[fromCurrency]?.[toCurrency];

    if (!rawRate) {
      throw new BadRequestError(
        `Unsupported currency pair: ${fromCurrency}/${toCurrency}`,
      );
    }

    const rate = FxRate.from(rawRate);

    const quote = await prisma.fxQuote.create({
      data: {
        fromCurrency,
        toCurrency,
        rate: rate.toDB(),
        expiresAt: new Date(Date.now() + 5 * 60 * 1000),
        locked: true,
        lockedAt: new Date(),
      },
    });

    return { id: quote.id, rate };
  }
}
