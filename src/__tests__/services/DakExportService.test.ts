import { Types } from 'mongoose';
import { AttendanceModel } from '../../models/Attendance';
import { ClassModel } from '../../models/Class';
import { ClassScheduleModel } from '../../models/ClassSchedule';
import { DakCardNumberModel } from '../../models/DakCardNumber';
import { StudentModel } from '../../models/Student';
import {
  DakExportService,
  DakSettingsIncompleteError,
  parseDakRange
} from '../../services/DakExportService';
import { DakSettingsService } from '../../services/DakSettingsService';
import { ConfigService } from '../../services/ConfigService';
import { AttendanceStatusEnum, StudentCategoryEnum } from '../../types/interfaces';
import { ValidationError } from '../../utils/validators';

const settings = {
  municipality_code: '0126',
  organisation_number: '8020001234',
  association_id: 'ogs',
  association_name: 'OGS',
  activity: 'Karate',
  venue: 'Dojon',
  session_type: 'Traening' as const,
  team_sport: false
};

const day = (key: string) => new Date(`${key}T00:00:00.000Z`);

describe('DakExportService', () => {
  const service = new DakExportService();
  const category = () => ConfigService.getInstance().getCategoryValues()[0] as StudentCategoryEnum;
  const belt = () => ConfigService.getInstance().getBeltLevelValues()[0];

  const createStudent = (name: string, email: string, personal_number?: string, phone?: string) =>
    StudentModel.create({
      name,
      email,
      phone,
      categories: [category()],
      belt_level: belt(),
      active: true,
      ...(personal_number ? { personal_number } : {})
    });

  const createClass = (name: string, instructor: string) =>
    ClassModel.create({
      name,
      description: 'Test',
      categories: [category()],
      instructor,
      max_capacity: 20,
      duration_minutes: 60
    });

  const createSchedule = (
    classId: Types.ObjectId,
    sessions: Array<{ date: Date; status?: string; 'S-instructor'?: string }> = []
  ) =>
    ClassScheduleModel.create({
      class_id: classId,
      date: day('2026-03-02'),
      start_time: '18:00',
      end_time: '19:30',
      recurring: true,
      sessions
    });

  const mark = (studentId: Types.ObjectId, scheduleId: Types.ObjectId, date: string, status: AttendanceStatusEnum) =>
    AttendanceModel.create({
      student_id: studentId,
      class_schedule_id: scheduleId,
      date: day(date),
      status,
      category: category(),
      notes: '',
      recorded_by: 'test',
      recorded_at: new Date()
    });

  const query = { from: '2026-03-01', to: '2026-03-31' };

  it('validates the period', () => {
    expect(() => parseDakRange({ from: '2026-03-31', to: '2026-03-01' })).toThrow(ValidationError);
    expect(() => parseDakRange({ from: '2026-01-01', to: '2027-01-02' })).toThrow(ValidationError);
    expect(() => parseDakRange({ from: '2026-02-30', to: '2026-03-01' })).toThrow(ValidationError);
    expect(() => parseDakRange({ from: '2026-01-01', to: '2026-12-31' })).not.toThrow();
  });

  it('refuses to export before the DAK settings are complete', async () => {
    await expect(service.export(query)).rejects.toBeInstanceOf(DakSettingsIncompleteError);
  });

  describe('with settings and attendance', () => {
    let anna: any;
    let bo: any;
    let cia: any;
    let sensei: any;
    let schedule: any;
    let cls: any;

    beforeEach(async () => {
      await new DakSettingsService().saveSettings(settings, 'admin@example.com');
      anna = await createStudent('Anna Andersson', 'anna@example.com', '201203021234');
      bo = await createStudent('Bo Berg', 'bo@example.com', '201105055678');
      cia = await createStudent('Cia Carlsson', 'cia@example.com'); // no personal number
      sensei = await createStudent('Sensei Lärare', 'sensei@example.com', '198001011239', '0701234567');
      cls = await createClass('Barn nybörjare', 'Sensei Lärare, Okänd Person');
      schedule = await createSchedule(cls._id, [
        { date: day('2026-03-09'), status: 'cancelled' },
        { date: day('2026-03-16'), 'S-instructor': 'Sensei Lärare' }
      ]);

      await mark(anna._id, schedule._id, '2026-03-02', AttendanceStatusEnum.PRESENT);
      await mark(bo._id, schedule._id, '2026-03-02', AttendanceStatusEnum.ABSENT);
      await mark(cia._id, schedule._id, '2026-03-02', AttendanceStatusEnum.PRESENT);
      await mark(anna._id, schedule._id, '2026-03-09', AttendanceStatusEnum.PRESENT); // cancelled
      await mark(bo._id, schedule._id, '2026-03-16', AttendanceStatusEnum.LATE);
      await mark(cia._id, schedule._id, '2026-03-23', AttendanceStatusEnum.PRESENT); // only without number
      await mark(anna._id, schedule._id, '2026-04-06', AttendanceStatusEnum.PRESENT); // outside period
    });

    it('previews counts and warnings without assigning card numbers', async () => {
      const summary = await service.preview(query);

      expect(summary.counts).toEqual({
        sessions: 2,
        participantMarks: 3,
        presentParticipantMarks: 2,
        leaderMarks: 2
      });
      expect(summary.cards).toBe(1);
      expect(summary.participants).toBe(2);
      expect(summary.leaders).toBe(1);
      expect(summary.settings).toEqual({ complete: true, missing: [] });
      expect(summary.warnings.sessionsNotHeld).toBe(1);
      expect(summary.warnings.sessionsWithoutParticipants).toBe(1);
      expect(summary.warnings.participantsWithoutPersonalNumber).toEqual([
        { studentId: String(cia._id), name: 'Cia Carlsson', sessions: 2 }
      ]);
      expect(summary.warnings.leaders).toEqual([
        { name: 'Okänd Person', sessions: 1, reason: 'not_found' }
      ]);
      expect(await DakCardNumberModel.countDocuments()).toBe(0);
    });

    it('writes the file and keeps the card number between exports', async () => {
      const first = await service.export(query);

      expect(first.filename).toBe('dak-2026-03-01-2026-03-31.xml');
      expect(first.xml).toContain('<Kommun kommunID="0126" version="2.2">');
      expect(first.xml).toContain('<Naervarokort NaervarokortNummer="1">');
      expect(first.xml).toContain('<NamnPaaKort>Barn nybörjare</NamnPaaKort>');
      expect(first.xml).toContain(`<Sammankomst kod="${schedule._id}-20260302" Datum="2026-03-02">`);
      expect(first.xml).toContain('<StartTid>18:00:00</StartTid>');
      expect(first.xml).toContain('<StoppTid>19:30:00</StoppTid>');
      expect(first.xml).not.toContain('20260309');
      expect(first.xml).toContain('<Personnummer>201203021234</Personnummer>');
      expect(first.xml).not.toContain('Carlsson');
      expect(first.xml).toContain('<MobilNr>0701234567</MobilNr>');

      const other = await createClass('Vuxna', 'Sensei Lärare');
      const otherSchedule = await createSchedule(other._id);
      await mark(anna._id, otherSchedule._id, '2026-03-03', AttendanceStatusEnum.PRESENT);

      const second = await service.export(query);
      expect(second.xml).toContain('<Naervarokort NaervarokortNummer="1">');
      expect(second.xml).toContain('<Naervarokort NaervarokortNummer="2">');
      expect(second.summary.cards).toBe(2);
    });

    it('limits the file to the chosen classes', async () => {
      const other = await createClass('Vuxna', 'Sensei Lärare');
      const otherSchedule = await createSchedule(other._id);
      await mark(anna._id, otherSchedule._id, '2026-03-03', AttendanceStatusEnum.PRESENT);

      const summary = await service.preview({ ...query, classIds: [String(other._id)] });
      expect(summary.cards).toBe(1);
      expect(summary.counts.sessions).toBe(1);
    });

    it('refuses an export with no sessions', async () => {
      await expect(service.export({ from: '2025-01-01', to: '2025-01-31' })).rejects.toBeInstanceOf(
        ValidationError
      );
    });
  });
});
