// src/controllers/DakSettingsController.ts - Club-wide DAK values (Settings page)
import { Request, Response } from 'express';
import { DakSettingsService } from '../services/DakSettingsService';
import { logger } from '../utils/logger';

export class DakSettingsController {
  constructor(private dakSettingsService: DakSettingsService = new DakSettingsService()) {}

  getSettings = async (_req: Request, res: Response) => {
    try {
      const settings = await this.dakSettingsService.getSettings();
      return res.json({ success: true, data: settings });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      return res.status(500).json({
        success: false,
        message: 'Failed to read DAK settings',
        error: message
      });
    }
  };

  updateSettings = async (req: Request, res: Response) => {
    try {
      const settings = await this.dakSettingsService.saveSettings(req.body, req.user?.email);
      logger.info('dak_settings_updated', { updatedBy: req.user?.email });
      return res.json({ success: true, message: 'DAK settings saved', data: settings });
    } catch (error) {
      if (error instanceof Error && error.name === 'ValidationError') {
        return res.status(400).json({
          success: false,
          message: 'Validation error',
          error: error.message
        });
      }

      const message = error instanceof Error ? error.message : 'Unknown error';
      return res.status(500).json({
        success: false,
        message: 'Failed to save DAK settings',
        error: message
      });
    }
  };
}

export const dakSettingsController = new DakSettingsController();
