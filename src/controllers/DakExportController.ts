// src/controllers/DakExportController.ts - DAK file (LOK-stöd) for the reports page
import { Request, Response } from 'express';
import {
  DakExportQuery,
  DakExportService,
  DakSettingsIncompleteError
} from '../services/DakExportService';
import { logger } from '../utils/logger';
import { ValidationError } from '../utils/validators';

export class DakExportController {
  constructor(private readonly service: DakExportService = new DakExportService()) {}

  private fail(res: Response, error: unknown, action: string) {
    if (error instanceof DakSettingsIncompleteError) {
      return res.status(400).json({
        success: false,
        code: 'DAK_SETTINGS_INCOMPLETE',
        message: error.message,
        missing: error.missing
      });
    }
    if (error instanceof ValidationError) {
      return res.status(400).json({ success: false, message: error.message });
    }
    logger.error(`dak_${action}_failed`, {
      error: error instanceof Error ? error.message : String(error)
    });
    return res.status(500).json({ success: false, message: `Failed to ${action} the DAK export` });
  }

  /** Counts and warnings for the chosen period, without writing anything. */
  preview = async (req: Request, res: Response) => {
    try {
      const summary = await this.service.preview(req.body as DakExportQuery);
      return res.json({ success: true, data: summary });
    } catch (error) {
      return this.fail(res, error, 'preview');
    }
  };

  /** The DAK XML file as a download. */
  exportXml = async (req: Request, res: Response) => {
    try {
      const { xml, filename, summary } = await this.service.export(req.body as DakExportQuery);
      // Counts only: the file itself holds personal identity numbers.
      logger.info('dak_export', {
        from: summary.from,
        to: summary.to,
        counts: summary.counts,
        cards: summary.cards,
        exportedBy: req.user?.email
      });
      res.status(200);
      res.setHeader('Content-Type', 'application/xml; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('X-DAK-Sessions', String(summary.counts.sessions));
      res.setHeader('X-DAK-Participant-Marks', String(summary.counts.participantMarks));
      res.setHeader('X-DAK-Leader-Marks', String(summary.counts.leaderMarks));
      return res.send(xml);
    } catch (error) {
      return this.fail(res, error, 'create');
    }
  };
}

export const dakExportController = new DakExportController();
