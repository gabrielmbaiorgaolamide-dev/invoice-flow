import { Router } from 'express';
import container from '../../common/container/container';

const nrsRouter = Router();
const nrsController = container.resolve('nrsVerificationController');

nrsRouter.post(
  '/submit-for-verification',
  nrsController.submitForVerification.bind(nrsController),
);

export default nrsRouter;
