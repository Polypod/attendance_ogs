import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import DakSettings, { messageForDakError } from '@/components/settings/DakSettings';
import { api } from '@/lib/api';

jest.mock('next-auth/react', () => ({
  useSession: () => ({ data: { accessToken: 'admin-token' }, status: 'authenticated' }),
}));
jest.mock('@/lib/api', () => ({
  api: { get: jest.fn(), post: jest.fn(), put: jest.fn(), delete: jest.fn() },
}));

const STORED = {
  municipality_code: '0126',
  organisation_number: '8020001234',
  association_id: 'ogs',
  association_name: 'OGS',
  activity: 'Karate',
  venue: '',
  session_type: 'Traening',
  team_sport: false,
  complete: false,
  missing: ['venue'],
  updated_at: null,
  updated_by: null,
};

describe('DakSettings', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (api.get as jest.Mock).mockResolvedValue({ success: true, data: STORED });
  });

  it('shows the stored values and what is still missing', async () => {
    render(<DakSettings />);

    expect(await screen.findByLabelText('Kommunkod *')).toHaveValue('0126');
    expect(screen.getByLabelText('Organisationsnummer')).toHaveValue('802000-1234');
    expect(screen.getByLabelText('Aktivitet *')).toHaveValue('Karate');
    expect(screen.getByText(/Saknas för att kunna skapa en DAK-fil: Lokal/)).toBeInTheDocument();
    expect(api.get).toHaveBeenCalledWith('/api/dak-settings');
  });

  it('saves every value', async () => {
    (api.put as jest.Mock).mockResolvedValue({
      success: true,
      data: { ...STORED, venue: 'Dojon', complete: true, missing: [] },
    });

    render(<DakSettings />);

    fireEvent.change(await screen.findByLabelText('Lokal *'), { target: { value: 'Dojon' } });
    fireEvent.change(screen.getByLabelText('Typ av sammankomst *'), { target: { value: 'Oevrigt' } });
    fireEvent.click(screen.getByRole('button', { name: 'Spara' }));

    await waitFor(() =>
      expect(api.put).toHaveBeenCalledWith('/api/dak-settings', {
        municipality_code: '0126',
        organisation_number: '802000-1234',
        association_id: 'ogs',
        association_name: 'OGS',
        activity: 'Karate',
        venue: 'Dojon',
        session_type: 'Oevrigt',
        team_sport: false,
      })
    );
    expect(await screen.findByText('DAK-inställningarna är sparade.')).toBeInTheDocument();
    expect(screen.queryByText(/Saknas för att kunna skapa/)).not.toBeInTheDocument();
  });

  it('shows the validation message from the backend', async () => {
    (api.put as jest.Mock).mockRejectedValue(
      new Error('HTTP 400 [requestId=r1]: {"success":false,"message":"Validation error","details":["Kommunkod must be four digits (e.g. 0126)"]}')
    );

    render(<DakSettings />);
    fireEvent.click(await screen.findByRole('button', { name: 'Spara' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Kommunkod must be four digits (e.g. 0126)');
  });

  it('falls back to the plain message when the error carries no JSON', () => {
    expect(messageForDakError(new Error('Unauthorized'))).toBe('Unauthorized');
    expect(messageForDakError('x')).toBe('Något gick fel');
  });
});
