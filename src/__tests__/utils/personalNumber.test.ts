import {
  formatPersonalNumber,
  maskPersonalNumber,
  normalizePersonalNumber,
} from '../../utils/personalNumber';

describe('normalizePersonalNumber', () => {
  const now = new Date('2026-12-14T12:00:00Z');

  it.each([
    ['191212121212', '191212121212'],
    ['19121212-1212', '191212121212'],
    [' 19121212 - 1212 ', '191212121212'],
  ])('accepts the twelve-digit form %p', (input, expected) => {
    expect(normalizePersonalNumber(input, now)).toBe(expected);
  });

  it('puts a ten-digit number in the latest century that is not in the future', () => {
    expect(normalizePersonalNumber('121212-1212', now)).toBe('201212121212');
    expect(normalizePersonalNumber('1001012382', now)).toBe('201001012382');
    // 2026-12-15 is still ahead of "now", so it belongs to 1926.
    expect(normalizePersonalNumber('261215-1239', now)).toBe('192612151239');
  });

  it('moves a number written with + one century back (100 or older)', () => {
    expect(normalizePersonalNumber('121212+1212', now)).toBe('191212121212');
  });

  it('accepts coordination numbers (day + 60) and keeps the day as written', () => {
    expect(normalizePersonalNumber('19121272-1219', now)).toBe('191212721219');
  });

  it.each([
    ['', 'empty'],
    ['19121212-1213', 'wrong check digit'],
    ['19121312-1212', 'impossible month'],
    ['19120230-1212', 'impossible day'],
    ['19121212-XXXX', 'unknown last four'],
    ['12345', 'too short'],
  ])('rejects %p (%s)', (input) => {
    expect(normalizePersonalNumber(input, now)).toBeNull();
  });

  it('rejects values that are not strings', () => {
    expect(normalizePersonalNumber(undefined)).toBeNull();
    expect(normalizePersonalNumber(191212121212 as unknown)).toBeNull();
  });
});

describe('formatPersonalNumber and maskPersonalNumber', () => {
  it('formats twelve digits with a hyphen', () => {
    expect(formatPersonalNumber('191212121212')).toBe('19121212-1212');
    expect(formatPersonalNumber('')).toBe('');
    expect(formatPersonalNumber(undefined)).toBe('');
  });

  it('masks the last four digits', () => {
    expect(maskPersonalNumber('191212121212')).toBe('19121212-****');
    expect(maskPersonalNumber('garbage')).toBe('****');
    expect(maskPersonalNumber('')).toBe('');
  });
});
