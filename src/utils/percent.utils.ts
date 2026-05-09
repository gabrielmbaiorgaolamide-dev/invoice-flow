import Big from 'big.js';
import { BadRequestError } from '../common/errors/app-error';
import { Prisma } from '@prisma/client';

type PercentInput = string | number | Big | Prisma.Decimal;

export class Percent {
  private readonly value: Big;

  private constructor(value: Big) {
    if (value.lt(0) || value.gt(100)) {
      throw new BadRequestError('Percent must be between 0 and 100');
    }

    this.value = value;
  }

  static from(input: PercentInput): Percent {
    return new Percent(new Big(input.toString()));
  }

  static fromDB(value: string): Percent {
    return new Percent(new Big(value));
  }
  toFraction(): Big {
    return this.value.div(100);
  }

  toDB(): string {
    return this.value.toFixed(4);
  }

  toJSON(): string {
    return this.value.toFixed(4);
  }

  get raw(): Big {
    return this.value;
  }
}
