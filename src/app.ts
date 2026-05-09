import express, { Request } from 'express';
import { globalErrorHandler } from './middlewares/error.middleware';
import globalRouter from './common/routes';

const app = express();

app.use(
  express.json({
    verify: (req, res, buf) => {
      // Store the raw body buffer on the request object for later use in webhooks
      (req as Request).rawBody = buf.toString();
    },
  }),
);

app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

app.use('/api/v1', globalRouter);

app.use(globalErrorHandler);

export default app;
