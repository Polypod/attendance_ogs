// src/models/DakSettings.ts - Club-wide values for the DAK export (LOK-stöd)
//
// DAK (Digitalt Aktivitetskort, Sveriges Föreningssystem, version 2.2) needs a
// few values that are the same for every activity the club reports: the
// municipality, the association and the default activity, venue and session
// type. They are kept in one document, keyed 'default'.
import { Schema, model, Document } from 'mongoose';

export const DAK_SESSION_TYPES = ['Traening', 'Match', 'Moete', 'Oevrigt'] as const;
export type DakSessionType = (typeof DAK_SESSION_TYPES)[number];

export const DAK_SETTINGS_KEY = 'default';

export interface DakSettings {
  /** Kommunens fyrsiffriga kod (kommunID), e.g. 0126. */
  municipality_code: string;
  /** Föreningens organisationsnummer, ten digits. */
  organisation_number: string;
  /** Föreningens unika id i det här systemet (foereningsID), at most 50 characters. */
  association_id: string;
  /** Föreningens namn (foereningsNamn). */
  association_name: string;
  /** Huvudsaklig aktivitet (Aktivitet), at most 150 characters. */
  activity: string;
  /** Huvudsaklig lokal (Lokal), at most 150 characters. */
  venue: string;
  /** Sammankomstens typ (Typ). */
  session_type: DakSessionType;
  /** Lagidrott: only used by municipalities whose rules count team sports separately. */
  team_sport: boolean;
}

export interface IDakSettingsDocument extends DakSettings, Document {
  key: string;
  updated_by?: string;
  created_at: Date;
  updated_at: Date;
}

const dakSettingsSchema = new Schema<IDakSettingsDocument>(
  {
    key: { type: String, required: true, unique: true, default: DAK_SETTINGS_KEY },
    municipality_code: { type: String, default: '', match: /^(\d{4})?$/ },
    organisation_number: { type: String, default: '', match: /^(\d{10})?$/ },
    association_id: { type: String, default: '', maxlength: 50 },
    association_name: { type: String, default: '', maxlength: 150 },
    activity: { type: String, default: '', maxlength: 150 },
    venue: { type: String, default: '', maxlength: 150 },
    session_type: { type: String, enum: DAK_SESSION_TYPES, default: 'Traening' },
    team_sport: { type: Boolean, default: false },
    updated_by: { type: String, required: false }
  },
  {
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
    versionKey: false
  }
);

export const DakSettingsModel = model<IDakSettingsDocument>('DakSettings', dakSettingsSchema);
