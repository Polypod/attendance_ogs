import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  DakExportPanel,
  buildDakExportPayload,
  dakFilename,
  type DakExportSummary,
} from '@/app/dashboard/reports/DakExportPanel';
import { api } from '@/lib/api';

jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: { accessToken: 'token' }, status: 'authenticated' }),
}));
jest.mock('@/lib/api', () => ({
  api: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
}));

const SUMMARY: DakExportSummary = {
  from: '2026-01-01',
  to: '2026-06-30',
  counts: { sessions: 12, participantMarks: 80, presentParticipantMarks: 70, leaderMarks: 12 },
  cards: 2,
  participants: 15,
  leaders: 1,
  warnings: {
    participantsWithoutPersonalNumber: [{ studentId: 's1', name: 'Cia Carlsson', sessions: 3 }],
    leaders: [{ name: 'Okänd Person', sessions: 4, reason: 'not_found' }],
    sessionsWithoutParticipants: 1,
    sessionsNotHeld: 0,
  },
  settings: { complete: true, missing: [] },
};

describe('DakExportPanel', () => {
  beforeEach(() => jest.clearAllMocks());

  it('builds the payload and file name', () => {
    expect(buildDakExportPayload({ from: 'a', to: 'b', classIds: [] })).toEqual({ from: 'a', to: 'b' });
    expect(buildDakExportPayload({ from: 'a', to: 'b', classIds: ['c'] })).toEqual({
      from: 'a',
      to: 'b',
      classIds: ['c'],
    });
    expect(dakFilename('attachment; filename="dak-x.xml"', 'a', 'b')).toBe('dak-x.xml');
    expect(dakFilename(null, 'a', 'b')).toBe('dak-a-b.xml');
  });

  it('previews counts and warnings, then allows the download', async () => {
    (api.post as jest.Mock).mockResolvedValue({ success: true, data: SUMMARY });
    render(<DakExportPanel from="2026-01-01" to="2026-06-30" classIds={[]} />);

    const download = screen.getByRole('button', { name: 'Ladda ner DAK-fil' });
    expect(download).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Förhandsgranska' }));

    expect(await screen.findByTestId('dak-summary')).toHaveTextContent(
      '12 sammankomster på 2 närvarokort, 80 deltagartillfällen (varav 70 närvarande), 12 ledartillfällen.'
    );
    expect(api.post).toHaveBeenCalledWith('/api/reports/attendance/dak/preview', {
      from: '2026-01-01',
      to: '2026-06-30',
    });
    expect(screen.getByText('Cia Carlsson (3 tillfällen)')).toBeInTheDocument();
    expect(screen.getByText(/Okänd Person: finns inte bland eleverna/)).toBeInTheDocument();
    expect(download).toBeEnabled();
  });

  it('names missing settings and keeps the download disabled', async () => {
    (api.post as jest.Mock).mockResolvedValue({
      success: true,
      data: { ...SUMMARY, settings: { complete: false, missing: ['municipality_code', 'venue'] } },
    });
    render(<DakExportPanel from="2026-01-01" to="2026-06-30" classIds={['c1']} />);

    fireEvent.click(screen.getByRole('button', { name: 'Förhandsgranska' }));

    expect(await screen.findByText(/saknar Kommunkod, Lokal/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ladda ner DAK-fil' })).toBeDisabled();
  });

  it('shows the backend message when the preview fails', async () => {
    (api.post as jest.Mock).mockRejectedValue(
      new Error('HTTP 400 [requestId=x]: {"success":false,"message":"A DAK export covers at most 366 days"}')
    );
    render(<DakExportPanel from="2025-01-01" to="2026-06-30" classIds={[]} />);

    fireEvent.click(screen.getByRole('button', { name: 'Förhandsgranska' }));

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('A DAK export covers at most 366 days')
    );
  });
});
