import { DakExportController } from '../../controllers/DakExportController';
import { DakSettingsIncompleteError } from '../../services/DakExportService';
import { dakExportQuerySchema } from '../../types/validation';
import { ValidationError } from '../../utils/validators';

describe('DakExportController', () => {
  const service = { preview: jest.fn(), export: jest.fn() };
  const controller = new DakExportController(service as any);
  const makeRes = () => {
    const res: any = {
      status: jest.fn().mockReturnThis(),
      json: jest.fn().mockReturnThis(),
      setHeader: jest.fn(),
      send: jest.fn().mockReturnThis()
    };
    return res;
  };
  const body = { from: '2026-01-01', to: '2026-06-30' };
  const summary = {
    from: body.from,
    to: body.to,
    counts: { sessions: 3, participantMarks: 10, presentParticipantMarks: 8, leaderMarks: 3 },
    cards: 1
  };

  beforeEach(() => jest.clearAllMocks());

  it('returns the preview', async () => {
    service.preview.mockResolvedValue(summary);
    const res = makeRes();

    await controller.preview({ body } as any, res);

    expect(service.preview).toHaveBeenCalledWith(body);
    expect(res.json).toHaveBeenCalledWith({ success: true, data: summary });
  });

  it('sends the file as an XML download', async () => {
    service.export.mockResolvedValue({ xml: '<x/>', filename: 'dak-a-b.xml', summary });
    const res = makeRes();

    await controller.exportXml({ body, user: { email: 'admin@example.com' } } as any, res);

    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.setHeader).toHaveBeenCalledWith('Content-Type', 'application/xml; charset=utf-8');
    expect(res.setHeader).toHaveBeenCalledWith('Content-Disposition', 'attachment; filename="dak-a-b.xml"');
    expect(res.setHeader).toHaveBeenCalledWith('Cache-Control', 'no-store');
    expect(res.setHeader).toHaveBeenCalledWith('X-DAK-Sessions', '3');
    expect(res.send).toHaveBeenCalledWith('<x/>');
  });

  it('names the missing settings', async () => {
    service.export.mockRejectedValue(new DakSettingsIncompleteError(['venue']));
    const res = makeRes();

    await controller.exportXml({ body } as any, res);

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'DAK_SETTINGS_INCOMPLETE', missing: ['venue'] })
    );
  });

  it('answers 400 for an invalid period and 500 otherwise', async () => {
    service.preview.mockRejectedValueOnce(new ValidationError('bad period'));
    const res = makeRes();
    await controller.preview({ body } as any, res);
    expect(res.status).toHaveBeenCalledWith(400);

    service.preview.mockRejectedValueOnce(new Error('db down'));
    const res2 = makeRes();
    await controller.preview({ body } as any, res2);
    expect(res2.status).toHaveBeenCalledWith(500);
    expect(res2.json).toHaveBeenCalledWith({ success: false, message: 'Failed to preview the DAK export' });
  });

  it('validates the request body', () => {
    expect(dakExportQuerySchema.validate(body).error).toBeUndefined();
    expect(dakExportQuerySchema.validate({ ...body, classIds: ['x'] }).error).toBeDefined();
    expect(dakExportQuerySchema.validate({ from: '2026-01-01' }).error).toBeDefined();
    expect(dakExportQuerySchema.validate({ ...body, extra: 1 }).value).toEqual(body);
  });
});
