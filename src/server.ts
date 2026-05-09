import { env } from './config/env.config';
import app from './app';

const PORT = env.PORT;

app.listen(PORT, () => {
  console.log({ message: `Server is running on port ${PORT}` });
});
