import { Money } from '../../utils/money.utils';
import { Percent } from '../../utils/percent.utils';
import { CreateInvoiceInput } from './schema';

export const processInvoiceLineItems = (
  entities: CreateInvoiceInput['entities'],
) => {
  let iSubtotal = Money.from(0);
  let iVatAmount = Money.from(0);
  let iWhtAmount = Money.from(0);
  let iNetAmount = Money.from(0);
  const entityWithoutInvoiceId = [];

  for (const entity of entities) {
    const eQuantity = Money.from(entity.quantity);
    const eUnitPrice = Money.from(entity.unitPrice);

    const eVatPercent = Percent.from(entity.vatPercent);
    const eWhtPercent = Percent.from(entity.whtPercent);

    const eSubtotal = eQuantity.multiply(eUnitPrice.raw);
    const eVatAmount = eSubtotal.multiply(eVatPercent.toFraction());
    const eWhtAmount = eSubtotal.multiply(eWhtPercent.toFraction());
    const eNetAmount = eSubtotal.add(eVatAmount).subtract(eWhtAmount);

    iSubtotal = iSubtotal.add(eSubtotal);
    iVatAmount = iVatAmount.add(eVatAmount);
    iWhtAmount = iWhtAmount.add(eWhtAmount);
    iNetAmount = iNetAmount.add(eNetAmount);

    entityWithoutInvoiceId.push({
      description: entity.description,
      quantity: eQuantity.toDB(),
      unitPrice: eUnitPrice.toDB(),
      vatRate: eVatPercent.toDB(),
      whtRate: eWhtPercent.toDB(),
      subtotal: eSubtotal.toDB(),
      vatAmount: eVatAmount.toDB(),
      whtAmount: eWhtAmount.toDB(),
      total: eNetAmount.toDB(),
    });
  }

  return {
    subtotal: iSubtotal,
    vatAmount: iVatAmount,
    whtAmount: iWhtAmount,
    netAmount: iNetAmount,
    lineItems: entityWithoutInvoiceId,
  };
};
