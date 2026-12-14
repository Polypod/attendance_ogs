// src/services/DakSettingsService.ts - Read and save the club-wide DAK values
import {
  DAK_SETTINGS_KEY,
  DakSettings,
  DakSettingsModel
} from '../models/DakSettings';

export const DEFAULT_DAK_SETTINGS: DakSettings = {
  municipality_code: '',
  organisation_number: '',
  association_id: '',
  association_name: '',
  activity: '',
  venue: '',
  session_type: 'Traening',
  team_sport: false
};

/** Fields the DAK format requires before a file can be made. */
const REQUIRED_FIELDS = ['municipality_code', 'association_id', 'activity', 'venue'] as const;

export interface DakSettingsView extends DakSettings {
  /** Whether every value the DAK format requires is filled in. */
  complete: boolean;
  missing: Array<(typeof REQUIRED_FIELDS)[number]>;
  updated_at: Date | null;
  updated_by: string | null;
}

const pickSettings = (source: Partial<DakSettings> | null | undefined): DakSettings => ({
  municipality_code: source?.municipality_code ?? DEFAULT_DAK_SETTINGS.municipality_code,
  organisation_number: source?.organisation_number ?? DEFAULT_DAK_SETTINGS.organisation_number,
  association_id: source?.association_id ?? DEFAULT_DAK_SETTINGS.association_id,
  association_name: source?.association_name ?? DEFAULT_DAK_SETTINGS.association_name,
  activity: source?.activity ?? DEFAULT_DAK_SETTINGS.activity,
  venue: source?.venue ?? DEFAULT_DAK_SETTINGS.venue,
  session_type: source?.session_type ?? DEFAULT_DAK_SETTINGS.session_type,
  team_sport: source?.team_sport ?? DEFAULT_DAK_SETTINGS.team_sport
});

export const describeDakSettings = (
  source: (Partial<DakSettings> & { updated_at?: Date; updated_by?: string }) | null | undefined
): DakSettingsView => {
  const settings = pickSettings(source);
  const missing = REQUIRED_FIELDS.filter((field) => !settings[field]);

  return {
    ...settings,
    complete: missing.length === 0,
    missing,
    updated_at: source?.updated_at ?? null,
    updated_by: source?.updated_by ?? null
  };
};

export class DakSettingsService {
  /** The saved values, or the defaults when nothing has been saved yet. */
  async getSettings(): Promise<DakSettingsView> {
    const stored = await DakSettingsModel.findOne({ key: DAK_SETTINGS_KEY }).lean();
    return describeDakSettings(stored);
  }

  /** Save every value at once; the request has been validated by dakSettingsSchema. */
  async saveSettings(values: DakSettings, updatedBy?: string): Promise<DakSettingsView> {
    const saved = await DakSettingsModel.findOneAndUpdate(
      { key: DAK_SETTINGS_KEY },
      {
        $set: { ...pickSettings(values), updated_by: updatedBy },
        $setOnInsert: { key: DAK_SETTINGS_KEY }
      },
      { new: true, upsert: true, runValidators: true }
    ).lean();

    return describeDakSettings(saved);
  }
}
