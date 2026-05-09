import Big from 'big.js';
import { Decimal } from '@prisma/client/runtime/library';
import { BadRequestError } from '../common/errors/app-error';
import { Money } from './money.utils';

export type FxRateInput = string | number | Big | Decimal;

const toFxInput = (input: FxRateInput): string | number | Big => {
  if (input instanceof Decimal) return input.toString();
  return input as string | number | Big;
};

export class FxRate {
  private readonly value: Big;
  private static readonly PRECISION = 10;

  private constructor(value: Big) {
    if (value.lte(0)) {
      throw new BadRequestError('FX rate must be greater than zero');
    }
    this.value = value;
  }

  static from(input: FxRateInput): FxRate {
    return new FxRate(new Big(toFxInput(input)));
  }

  static fromDB(value: string): FxRate {
    return new FxRate(new Big(value));
  }

  applyTo(amount: Money): Money {
    return Money.from(amount.raw.times(this.value));
  }

  inverse(): FxRate {
    return new FxRate(new Big(1).div(this.value));
  }

  toDB(): string {
    return this.value.toFixed(FxRate.PRECISION);
  }

  toJSON(): string {
    return this.value.toFixed(FxRate.PRECISION);
  }

  toString(): string {
    return this.value.toFixed(FxRate.PRECISION);
  }

  get raw(): Big {
    return this.value;
  }
}
