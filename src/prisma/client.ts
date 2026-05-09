import { PrismaClient } from '@prisma/client';
import { isDevEnvironment } from '../utils/global.utils';

const prisma = new PrismaClient({
  log: isDevEnvironment ? ['query', 'error', 'warn'] : ['error'],
});

export default prisma;
