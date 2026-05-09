import Big from 'big.js';
import { Decimal } from '@prisma/client/runtime/library';
import { Percent } from './percent.utils';

export type MoneyInput = string | number | Big | Decimal;

const toMoneyInput = (input: MoneyInput): string | number | Big => {
  if (input instanceof Decimal) {
    return input.toString();
  }
  return input as string | number | Big;
};

export class Money {
  private readonly value: Big;

  private constructor(value: string | number | Big) {
    this.value = new Big(value);
  }

  static from(input: MoneyInput): Money {
    return new Money(toMoneyInput(input));
  }

  static fromDB(value: string): Money {
    return new Money(value);
  }

  add(other: Money): Money {
    return new Money(this.value.plus(other.value));
  }

  subtract(other: Money): Money {
    return new Money(this.value.minus(other.value));
  }

  multiply(factor: MoneyInput): Money {
    return new Money(this.value.times(toMoneyInput(factor)));
  }

  divide(divisor: MoneyInput): Money {
    return new Money(this.value.div(toMoneyInput(divisor)));
  }

  percentage(percent: Percent): Money {
    return new Money(this.value.times(percent.toFraction()));
  }

  isGreaterThan(other: Money): boolean {
    return this.value.gt(other.value);
  }

  isLessThan(other: Money): boolean {
    return this.value.lt(other.value);
  }

  isEqualTo(other: Money): boolean {
    return this.value.eq(other.value);
  }

  isGreaterThanOrEqualTo(other: Money): boolean {
    return this.value.gte(other.value);
  }

  toDB(): string {
    return this.value.toFixed(2);
  }

  toJSON(): string {
    return this.value.toFixed(2);
  }

  toNumber(): number {
    return Number(this.value.toFixed(2));
  }

  toString(): string {
    return this.value.toFixed(2);
  }

  get raw(): Big {
    return this.value;
  }
}
