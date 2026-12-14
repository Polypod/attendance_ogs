import { DakSettingsController } from '../../controllers/DakSettingsController';

describe('DakSettingsController', () => {
  const controller = new DakSettingsController();
  const service = (controller as any).dakSettingsService;
  const res: any = { status: jest.fn().mockReturnThis(), json: jest.fn() };

  beforeEach(() => {
    jest.restoreAllMocks();
    jest.clearAllMocks();
  });

  it('returns the settings', async () => {
    jest.spyOn(service, 'getSettings').mockResolvedValue({ activity: 'Karate' });

    await controller.getSettings({} as any, res);

    expect(res.json).toHaveBeenCalledWith({ success: true, data: { activity: 'Karate' } });
  });

  it('saves the settings with the signed-in user as author', async () => {
    const save = jest.spyOn(service, 'saveSettings').mockResolvedValue({ activity: 'Karate' });

    await controller.updateSettings(
      { body: { activity: 'Karate' }, user: { email: 'admin@example.com' } } as any,
      res
    );

    expect(save).toHaveBeenCalledWith({ activity: 'Karate' }, 'admin@example.com');
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ success: true, data: { activity: 'Karate' } })
    );
  });

  it('answers 400 on a model validation error', async () => {
    const error = Object.assign(new Error('bad'), { name: 'ValidationError' });
    jest.spyOn(service, 'saveSettings').mockRejectedValue(error);

    await controller.updateSettings({ body: {}, user: {} } as any, res);

    expect(res.status).toHaveBeenCalledWith(400);
  });

  it('answers 500 when the settings cannot be read', async () => {
    jest.spyOn(service, 'getSettings').mockRejectedValue(new Error('down'));

    await controller.getSettings({} as any, res);

    expect(res.status).toHaveBeenCalledWith(500);
  });
});
