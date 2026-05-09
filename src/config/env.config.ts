import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const envSchema = z.object({
  DATABASE_URL: z.string().nonempty(),
  PORT: z.string().nonempty(),
  NODE_ENV: z.enum(['development', 'production']).default('development'),
  NRS_SECRET_KEY: z.string().nonempty(),
  PAYMENT_SERVICE_SECRET_KEY: z.string().nonempty(),
});

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
  console.error(
    'Invalid environment variables:',
    parsedEnv.error.flatten().fieldErrors,
  );

  process.exit(1);
}

export const env = parsedEnv.data;
