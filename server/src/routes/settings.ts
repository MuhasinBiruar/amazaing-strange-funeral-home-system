import {
  Router,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import { coldStorageSettingsSchema, type ColdStorageSettings } from 'shared';
import requireAuth from '@/middleware/require-auth';
import requireAdmin from '@/middleware/require-admin';
import validate from '@/middleware/validate';
import {
  getColdStorageSettings,
  saveColdStorageSettings,
} from '@/lib/settings';
import { triggerNotificationSweep } from '@/lib/notifications';

const router = Router();

/** The cold storage settings (turnover days and slots). */
router.get(
  '/coldstorage',
  requireAuth,
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      res.json({ data: await getColdStorageSettings() });
    } catch (error) {
      next(error);
    }
  },
);

/**
 * Changes the cold storage settings (admins only). The new turnover days
 * apply to bodies placed in storage from now on; stays already open keep
 * their deadline.
 */
router.put(
  '/coldstorage',
  requireAuth,
  requireAdmin,
  validate(coldStorageSettingsSchema),
  async (
    req: Request<{}, {}, ColdStorageSettings>,
    res: Response,
    next: NextFunction,
  ) => {
    try {
      await saveColdStorageSettings(req.body, res.locals.session.user.id);
      triggerNotificationSweep();
      res.locals.auditAction = `${res.locals.session.user.name} set cold storage to ${req.body.capacity} slots and ${req.body.turnoverdays} days before LGU turnover`;
      res.json({ data: req.body });
    } catch (error) {
      next(error);
    }
  },
);

export default router;
