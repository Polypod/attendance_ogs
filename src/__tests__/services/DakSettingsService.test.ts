import { DakSettingsModel } from '../../models/DakSettings';
import { DakSettingsService, DEFAULT_DAK_SETTINGS } from '../../services/DakSettingsService';
import { dakSettingsSchema } from '../../types/validation';

const filled = {
  municipality_code: '0126',
  organisation_number: '8020001234',
  association_id: 'ogs-sodertorn',
  association_name: 'Okinawa Goju-Ryu Södertörn',
  activity: 'Karate',
  venue: 'Dojon',
  session_type: 'Traening' as const,
  team_sport: false,
};

describe('DakSettingsService', () => {
  const service = new DakSettingsService();

  it('returns the defaults, marked incomplete, before anything is saved', async () => {
    const settings = await service.getSettings();

    expect(settings).toEqual(
      expect.objectContaining({
        ...DEFAULT_DAK_SETTINGS,
        complete: false,
        missing: ['municipality_code', 'association_id', 'activity', 'venue'],
        updated_at: null,
        updated_by: null,
      })
    );
  });

  it('saves one document and reads it back as complete', async () => {
    await service.saveSettings(filled, 'admin@example.com');
    const saved = await service.saveSettings({ ...filled, venue: 'Ny lokal' }, 'admin@example.com');

    expect(saved.venue).toBe('Ny lokal');
    expect(saved.complete).toBe(true);
    expect(saved.missing).toEqual([]);
    expect(saved.updated_by).toBe('admin@example.com');
    await expect(DakSettingsModel.countDocuments()).resolves.toBe(1);
    await expect(service.getSettings()).resolves.toEqual(expect.objectContaining({ venue: 'Ny lokal' }));
  });

  it('lists the required values still missing', async () => {
    const saved = await service.saveSettings({ ...filled, venue: '', municipality_code: '' });

    expect(saved.complete).toBe(false);
    expect(saved.missing).toEqual(['municipality_code', 'venue']);
  });
});

describe('dakSettingsSchema', () => {
  it('accepts an organisation number with a hyphen and stores the ten digits', () => {
    const { error, value } = dakSettingsSchema.validate({
      ...filled,
      organisation_number: '802000-1234',
    });

    expect(error).toBeUndefined();
    expect(value.organisation_number).toBe('8020001234');
  });

  it('allows blank values so the card can be saved part-filled', () => {
    const { error } = dakSettingsSchema.validate({
      ...filled,
      municipality_code: '',
      organisation_number: '',
      association_id: '',
      activity: '',
      venue: '',
    });

    expect(error).toBeUndefined();
  });

  it.each([
    [{ municipality_code: '126' }, 'Kommunkod must be four digits'],
    [{ organisation_number: '12345' }, 'Organisationsnummer must be ten digits'],
    [{ session_type: 'Tavling' }, '"session_type" must be one of'],
    [{ association_id: 'x'.repeat(51) }, '"association_id" length must be less than or equal to 50'],
  ])('rejects %p', (overrides, message) => {
    const { error } = dakSettingsSchema.validate({ ...filled, ...overrides });

    expect(error?.message).toContain(message);
  });
});
