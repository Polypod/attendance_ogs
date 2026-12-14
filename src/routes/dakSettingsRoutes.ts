// src/routes/dakSettingsRoutes.ts - Club-wide DAK values
import { Router } from 'express';
import { authorize } from '@/middleware/auth';
import { validateRequest } from '@/middleware/validation';
import { UserRoleEnum } from '@/types/interfaces';
import { dakSettingsSchema } from '@/types/validation';
import { dakSettingsController } from '@/controllers/DakSettingsController';

const router = Router();

// Editors read them too: they make reports, and the DAK export will use these values.
router.get(
  '/',
  authorize(UserRoleEnum.ADMIN, UserRoleEnum.EDITOR),
  dakSettingsController.getSettings
);

router.put(
  '/',
  authorize(UserRoleEnum.ADMIN),
  validateRequest(dakSettingsSchema),
  dakSettingsController.updateSettings
);

export { router as dakSettingsRoutes };
