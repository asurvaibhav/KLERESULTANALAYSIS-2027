import { Router } from 'express';
import { authenticate } from '../../middleware/auth.js';
import { sendSuccess } from '../../utils/response.js';
import { notificationsService } from './service.js';

export const notificationsRouter = Router();

notificationsRouter.use(authenticate);

notificationsRouter.get('/', async (req, res, next) => {
  try {
    sendSuccess(res, await notificationsService.listForUser(req.principal!.userId));
  } catch (err) {
    next(err);
  }
});

notificationsRouter.patch('/:id/read', async (req, res, next) => {
  try {
    sendSuccess(
      res,
      await notificationsService.markRead(req.principal!.userId, Number(req.params.id))
    );
  } catch (err) {
    next(err);
  }
});

notificationsRouter.post('/read-all', async (req, res, next) => {
  try {
    sendSuccess(res, await notificationsService.markAllRead(req.principal!.userId));
  } catch (err) {
    next(err);
  }
});
