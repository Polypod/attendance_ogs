// src/models/DakCardNumber.ts - Stable närvarokort numbers for the DAK export
//
// DAK identifies a närvarokort by an integer (NaervarokortNummer) that must
// stay the same between exports so the grant system updates a card rather
// than adding a new one. A class's ObjectId is not an integer, so each class
// is given the next number from a counter the first time it is exported.
import { Schema, model, Types } from 'mongoose';

interface IDakCardNumber {
  class_id: Types.ObjectId;
  number: number;
  created_at: Date;
}

const dakCardNumberSchema = new Schema<IDakCardNumber>(
  {
    class_id: { type: Schema.Types.ObjectId, ref: 'Class', required: true, unique: true },
    number: { type: Number, required: true, unique: true, min: 1 }
  },
  { timestamps: { createdAt: 'created_at', updatedAt: false }, versionKey: false }
);

export const DakCardNumberModel = model<IDakCardNumber>('DakCardNumber', dakCardNumberSchema);

interface IDakCounter {
  _id: string;
  seq: number;
}

const dakCounterSchema = new Schema<IDakCounter>(
  {
    _id: { type: String, required: true },
    seq: { type: Number, required: true, default: 0 }
  },
  { versionKey: false }
);

export const DakCounterModel = model<IDakCounter>('DakCounter', dakCounterSchema);
