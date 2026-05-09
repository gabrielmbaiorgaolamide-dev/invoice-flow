import prisma from '../src/prisma/client';

async function main() {
  const business = await prisma.business.upsert({
    where: { email: 'acme@test.com' },
    update: {},
    create: {
      name: 'Acme Inc',
      email: 'acme@test.com',
      currency: 'NGN',
    },
  });

  const existingCustomer = await prisma.customer.findFirst({
    where: { businessId: business.id, email: 'john@test.com' },
  });

  const customer =
    existingCustomer ??
    (await prisma.customer.create({
      data: {
        businessId: business.id,
        name: 'John Doe',
        email: 'john@test.com',
      },
    }));

  // A funded payer account so payment flows can be exercised end-to-end
  const existingPayer = await prisma.account.findFirst({
    where: { businessId: business.id, currency: 'NGN', type: 'BUSINESS' },
  });

  const payerAccount =
    existingPayer ??
    (await prisma.account.create({
      data: {
        businessId: business.id,
        currency: 'NGN',
        balance: '1000000.00',
        lockedAmount: '0.00',
      },
    }));

  console.log({ business, customer, payerAccount });
}

main()
  .catch(console.error)
  .finally(async () => {
    await prisma.$disconnect();
  });
