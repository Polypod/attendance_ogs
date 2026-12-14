// src/utils/personalNumber.ts - Swedish personal identity numbers (personnummer)
//
// Stored as twelve digits (YYYYMMDDNNNN), the format the DAK file for LOK-stöd
// requires. Input is accepted in the usual written forms: with or without the
// century, with a hyphen, or with a plus for someone aged 100 or more.

const PERSONAL_NUMBER_INPUT = /^(\d{6}|\d{8})([-+]?)(\d{4})$/;

export const STORED_PERSONAL_NUMBER = /^\d{12}$/;

const isRealDate = (year: number, month: number, day: number): boolean => {
  if (month < 1 || month > 12 || day < 1) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
};

/** Luhn check over the ten digits YYMMDDNNNN. */
const hasValidCheckDigit = (tenDigits: string): boolean => {
  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    let digit = Number(tenDigits[i]);
    if (i % 2 === 0) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return sum % 10 === 0;
};

/**
 * Normalize a personal identity number to twelve digits, or return null when
 * it is not a valid one (wrong length, impossible date or wrong check digit).
 *
 * A ten-digit number takes the latest century that does not put the birth date
 * after `now`; a `+` moves it one century further back. Coordination numbers
 * (samordningsnummer, day + 60) are accepted.
 */
export function normalizePersonalNumber(value: unknown, now: Date = new Date()): string | null {
  if (typeof value !== 'string') return null;
  const raw = value.replace(/\s/g, '');
  const match = PERSONAL_NUMBER_INPUT.exec(raw);
  if (!match) return null;

  const datePart = match[1];
  const separator = match[2];
  const serial = match[3];

  let year: number;
  let monthDay: string;

  if (datePart.length === 8) {
    year = Number(datePart.slice(0, 4));
    monthDay = datePart.slice(4);
  } else {
    const shortYear = Number(datePart.slice(0, 2));
    monthDay = datePart.slice(2);
    const today = now.toISOString().slice(0, 10).replace(/-/g, '');
    const currentYear = now.getUTCFullYear();
    year = Math.floor(currentYear / 100) * 100 + shortYear;
    // A date still ahead of today belongs to the previous century.
    if (`${year}${monthDay}` > today) year -= 100;
    if (separator === '+') year -= 100;
  }

  const month = Number(monthDay.slice(0, 2));
  const dayOfNumber = Number(monthDay.slice(2, 4));
  const day = dayOfNumber > 60 ? dayOfNumber - 60 : dayOfNumber;
  if (!isRealDate(year, month, day)) return null;

  const twelve = `${String(year).padStart(4, '0')}${monthDay}${serial}`;
  if (!hasValidCheckDigit(twelve.slice(2))) return null;

  return twelve;
}

/** YYYYMMDD-NNNN for display; other values are returned unchanged. */
export function formatPersonalNumber(value: string | null | undefined): string {
  if (!value) return '';
  return STORED_PERSONAL_NUMBER.test(value) ? `${value.slice(0, 8)}-${value.slice(8)}` : value;
}

/**
 * YYYYMMDD-**** for logs and change summaries, so a sync preview or an audit
 * entry never carries a whole personal identity number.
 */
export function maskPersonalNumber(value: string | null | undefined): string {
  if (!value) return '';
  return STORED_PERSONAL_NUMBER.test(value) ? `${value.slice(0, 8)}-****` : '****';
}
