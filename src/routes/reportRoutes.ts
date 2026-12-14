import { Router } from 'express';
import { authorize } from '@/middleware/auth';
import { validateRequest } from '@/middleware/validation';
import { UserRoleEnum } from '@/types/interfaces';
import {
  aggregatedAttendanceReportExportCsvSchema,
  aggregatedAttendanceReportQuerySchema,
  dakExportQuerySchema,
  rawAttendanceReportExportCsvSchema,
  rawAttendanceReportQuerySchema
} from '@/types/validation';
import { reportController } from '@/controllers/ReportController';
import { dakExportController } from '@/controllers/DakExportController';

const router = Router();

router.post(
  '/attendance/raw',
  authorize(UserRoleEnum.ADMIN, UserRoleEnum.EDITOR, UserRoleEnum.INSTRUCTOR),
  validateRequest(rawAttendanceReportQuerySchema),
  reportController.getRawAttendanceReport
);

router.post(
  '/attendance/aggregate',
  authorize(UserRoleEnum.ADMIN, UserRoleEnum.EDITOR, UserRoleEnum.INSTRUCTOR),
  validateRequest(aggregatedAttendanceReportQuerySchema),
  reportController.getAggregatedAttendanceReport
);

router.post(
  '/attendance/raw/export/csv',
  authorize(UserRoleEnum.ADMIN, UserRoleEnum.EDITOR, UserRoleEnum.INSTRUCTOR),
  validateRequest(rawAttendanceReportExportCsvSchema),
  reportController.getRawAttendanceReportExportCsv
);

router.post(
  '/attendance/aggregate/export/csv',
  authorize(UserRoleEnum.ADMIN, UserRoleEnum.EDITOR, UserRoleEnum.INSTRUCTOR),
  validateRequest(aggregatedAttendanceReportExportCsvSchema),
  reportController.getAggregatedAttendanceReportExportCsv
);

// DAK (LOK-stöd): the file holds personal identity numbers, so admins and editors only.
router.post(
  '/attendance/dak/preview',
  authorize(UserRoleEnum.ADMIN, UserRoleEnum.EDITOR),
  validateRequest(dakExportQuerySchema),
  dakExportController.preview
);

router.post(
  '/attendance/export/dak',
  authorize(UserRoleEnum.ADMIN, UserRoleEnum.EDITOR),
  validateRequest(dakExportQuerySchema),
  dakExportController.exportXml
);

export { router as reportRoutes };
