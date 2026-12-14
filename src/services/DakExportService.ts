// src/services/DakExportService.ts - Gather attendance into a DAK file (LOK-stöd)
//
// One närvarokort per class, one sammankomst per held session (schedule and
// date) with at least one attendance record in the period. Participants are
// the students recorded for the session; leaders are the session's
// instructors, found among the students by name, since a class only stores
// the instructor's name.
import moment from 'moment-timezone';
import { Types } from 'mongoose';
import { AttendanceModel } from '../models/Attendance';
import { ClassModel } from '../models/Class';
import { ClassScheduleModel } from '../models/ClassSchedule';
import { DakCardNumberModel, DakCounterModel } from '../models/DakCardNumber';
import { StudentModel } from '../models/Student';
import { AttendanceStatusEnum, ClassStatusEnum } from '../types/interfaces';
import { ValidationError } from '../utils/validators';
import { DakSettingsService, DakSettingsView } from './DakSettingsService';
import {
  DAK_LIMITS,
  DakCard,
  DakCounts,
  DakDocument,
  DakLeader,
  DakMark,
  DakPerson,
  DakSession,
  buildDakXml,
  countDak,
  fitText,
  splitName
} from './reporting/dakXml';
import { REPORT_TIMEZONE } from './reporting/reportTypes';

/** LOK-stöd is applied for per half year; a year leaves room for a late full-year file. */
export const DAK_MAX_RANGE_DAYS = 366;

const CARD_COUNTER_ID = 'naervarokort';

/** Statuses that count as present in the file; absent and excused are written as not present. */
const PRESENT_STATUSES = new Set<string>([AttendanceStatusEnum.PRESENT, AttendanceStatusEnum.LATE]);

/** Session statuses that mean the session was not held. */
const NOT_HELD = new Set<string>([ClassStatusEnum.CANCELLED, ClassStatusEnum.DELETED]);

/** Several instructors can share a session: "Anna Andersson, Bo Berg", "Anna / Bo", "Anna och Bo". */
const INSTRUCTOR_SEPARATOR = /\s*(?:,|\/|&|\+|;|\boch\b)\s*/i;

export interface DakExportQuery {
  from: string; // YYYY-MM-DD (Stockholm)
  to: string; // YYYY-MM-DD (Stockholm)
  classIds?: string[];
}

export interface DakPersonWarning {
  studentId: string;
  name: string;
  /** Sessions in the period the person was left out of. */
  sessions: number;
}

export interface DakLeaderWarning {
  name: string;
  sessions: number;
  reason: 'not_found' | 'ambiguous' | 'missing_personal_number';
}

export interface DakExportWarnings {
  /** Students left out of the file because they have no personal number. */
  participantsWithoutPersonalNumber: DakPersonWarning[];
  /** Instructor names that could not be written as leaders. */
  leaders: DakLeaderWarning[];
  /** Sessions left out because no participant could be written. */
  sessionsWithoutParticipants: number;
  /** Sessions with attendance that were cancelled or removed from the schedule. */
  sessionsNotHeld: number;
}

export interface DakExportSummary {
  from: string;
  to: string;
  counts: DakCounts;
  cards: number;
  participants: number;
  leaders: number;
  warnings: DakExportWarnings;
  settings: Pick<DakSettingsView, 'complete' | 'missing'>;
}

export interface DakExportResult {
  xml: string;
  filename: string;
  summary: DakExportSummary;
}

type LeanStudent = {
  _id: Types.ObjectId;
  name: string;
  email?: string;
  phone?: string;
  personal_number?: string;
};

type LeanSchedule = {
  _id: Types.ObjectId;
  class_id: Types.ObjectId;
  start_time: string;
  end_time: string;
  status?: string;
  recurring?: boolean;
  sessions?: Array<{ date: Date; status?: string; 'S-instructor'?: string }>;
};

type LeanClass = { _id: Types.ObjectId; name: string; instructor: string };

type GatheredSession = {
  schedule: LeanSchedule;
  dateKey: string;
  marks: Map<string, boolean>;
};

const normalizeName = (value: string): string =>
  value.normalize('NFC').replace(/\s+/g, ' ').trim().toLocaleLowerCase('sv-SE');

const toTime = (value: string): string => {
  const [hours = '00', minutes = '00'] = (value ?? '').split(':');
  return `${hours.padStart(2, '0')}:${minutes.padStart(2, '0')}:00`;
};

const addDays = (dateKey: string, days: number): string =>
  moment.utc(dateKey, 'YYYY-MM-DD').add(days, 'days').format('YYYY-MM-DD');

/** The dashboard stores schedule and session dates as UTC midnight of the calendar day. */
const utcDateKey = (value: Date): string => new Date(value).toISOString().slice(0, 10);

const stockholmDateKey = (value: Date): string =>
  moment.tz(value, REPORT_TIMEZONE).format('YYYY-MM-DD');

const bySwedishText = (left: string, right: string): number =>
  left.localeCompare(right, 'sv', { sensitivity: 'base' });

/** The DAK settings lack what every file needs (kommun, förening, aktivitet, lokal). */
export class DakSettingsIncompleteError extends Error {
  constructor(public readonly missing: string[]) {
    super(`DAK settings are incomplete: ${missing.join(', ')}`);
    this.name = 'DakSettingsIncompleteError';
    Object.setPrototypeOf(this, DakSettingsIncompleteError.prototype);
  }
}

export const parseDakRange = (query: DakExportQuery) => {
  const start = moment.tz(query.from, 'YYYY-MM-DD', true, REPORT_TIMEZONE);
  const end = moment.tz(query.to, 'YYYY-MM-DD', true, REPORT_TIMEZONE);
  if (!start.isValid() || !end.isValid()) {
    throw new ValidationError('Dates must be given as YYYY-MM-DD');
  }
  if (start.isAfter(end)) {
    throw new ValidationError('The start date must not be after the end date');
  }
  if (end.diff(start, 'days') + 1 > DAK_MAX_RANGE_DAYS) {
    throw new ValidationError(`A DAK export covers at most ${DAK_MAX_RANGE_DAYS} days`);
  }
  return {
    startDate: start.clone().startOf('day').toDate(),
    endDate: end.clone().endOf('day').toDate()
  };
};

export class DakExportService {
  constructor(private readonly settingsService: DakSettingsService = new DakSettingsService()) {}

  /** Counts and warnings, without assigning card numbers or writing anything. */
  async preview(query: DakExportQuery): Promise<DakExportSummary> {
    const { summary } = await this.gather(query, false);
    return summary;
  }

  /** The DAK file. Refuses while the DAK settings are incomplete or nothing can be exported. */
  async export(query: DakExportQuery): Promise<DakExportResult> {
    const settings = await this.settingsService.getSettings();
    if (!settings.complete) {
      throw new DakSettingsIncompleteError(settings.missing);
    }

    const { document, summary } = await this.gather(query, true, settings);
    if (summary.counts.sessions === 0) {
      throw new ValidationError('There are no sessions to export in the chosen period');
    }

    return {
      xml: buildDakXml(document),
      filename: `dak-${query.from}-${query.to}.xml`,
      summary
    };
  }

  private async gather(
    query: DakExportQuery,
    assignCardNumbers: boolean,
    knownSettings?: DakSettingsView
  ): Promise<{ document: DakDocument; summary: DakExportSummary }> {
    const { startDate, endDate } = parseDakRange(query);
    const settings = knownSettings ?? (await this.settingsService.getSettings());

    const attendance = await AttendanceModel.find(
      { date: { $gte: startDate, $lte: endDate } },
      { student_id: 1, class_schedule_id: 1, date: 1, status: 1 }
    ).lean();

    const scheduleIds = Array.from(new Set(attendance.map((row) => String(row.class_schedule_id))));
    const classFilter = new Set(query.classIds ?? []);
    const schedules = (await ClassScheduleModel.find({ _id: { $in: scheduleIds } })
      .select('class_id start_time end_time status recurring sessions')
      .lean()) as unknown as LeanSchedule[];
    const schedulesById = new Map(
      schedules
        .filter((schedule) => classFilter.size === 0 || classFilter.has(String(schedule.class_id)))
        .map((schedule) => [String(schedule._id), schedule])
    );

    const classIds = Array.from(new Set(Array.from(schedulesById.values()).map((s) => String(s.class_id))));
    const classes = (await ClassModel.find({ _id: { $in: classIds } })
      .select('name instructor')
      .lean()) as unknown as LeanClass[];
    const classesById = new Map(classes.map((cls) => [String(cls._id), cls]));

    // Every student, also those without attendance: instructors are found among them.
    const students = (await StudentModel.find({})
      .select('+personal_number name email phone')
      .lean()) as unknown as LeanStudent[];
    const studentsById = new Map(students.map((student) => [String(student._id), student]));
    const studentsByName = new Map<string, LeanStudent[]>();
    for (const student of students) {
      const key = normalizeName(student.name ?? '');
      if (!key) continue;
      studentsByName.set(key, [...(studentsByName.get(key) ?? []), student]);
    }

    // Group attendance by session: schedule and calendar day.
    const sessions = new Map<string, GatheredSession>();
    for (const row of attendance) {
      const schedule = schedulesById.get(String(row.class_schedule_id));
      if (!schedule || !classesById.has(String(schedule.class_id))) continue;
      const dateKey = stockholmDateKey(row.date);
      const key = `${String(schedule._id)}|${dateKey}`;
      let session = sessions.get(key);
      if (!session) {
        session = { schedule, dateKey, marks: new Map() };
        sessions.set(key, session);
      }
      const studentId = String(row.student_id);
      // A student marked present by any record for the session counts as present.
      session.marks.set(studentId, (session.marks.get(studentId) ?? false) || PRESENT_STATUSES.has(row.status));
    }

    const warnings: DakExportWarnings = {
      participantsWithoutPersonalNumber: [],
      leaders: [],
      sessionsWithoutParticipants: 0,
      sessionsNotHeld: 0
    };
    const missingNumbers = new Map<string, DakPersonWarning>();
    const leaderProblems = new Map<string, DakLeaderWarning>();
    const participants = new Map<string, DakPerson>();
    const leaders = new Map<string, DakLeader>();
    const sessionsByClass = new Map<string, DakSession[]>();

    for (const gathered of Array.from(sessions.values())) {
      const { schedule, dateKey } = gathered;
      const sessionEntry = schedule.sessions?.find((entry) => utcDateKey(entry.date) === dateKey);
      const heldStatus = sessionEntry?.status ?? (schedule.recurring ? undefined : schedule.status);
      if (heldStatus && NOT_HELD.has(heldStatus)) {
        warnings.sessionsNotHeld += 1;
        continue;
      }

      const participantMarks: DakMark[] = [];
      for (const [studentId, present] of Array.from(gathered.marks.entries())) {
        const student = studentsById.get(studentId);
        if (!student) continue;
        if (!student.personal_number) {
          const warning = missingNumbers.get(studentId) ?? {
            studentId,
            name: student.name,
            sessions: 0
          };
          warning.sessions += 1;
          missingNumbers.set(studentId, warning);
          continue;
        }
        if (!participants.has(studentId)) {
          participants.set(studentId, {
            id: studentId,
            ...splitName(student.name),
            personalNumber: student.personal_number
          });
        }
        participantMarks.push({ id: studentId, present });
      }

      if (participantMarks.length === 0) {
        warnings.sessionsWithoutParticipants += 1;
        continue;
      }

      const cls = classesById.get(String(schedule.class_id)) as LeanClass;
      const instructorText = sessionEntry?.['S-instructor']?.trim() || cls.instructor || '';
      const leaderMarks: DakMark[] = [];
      for (const instructorName of instructorText.split(INSTRUCTOR_SEPARATOR)) {
        const leader = this.resolveLeader(instructorName, studentsByName, leaderProblems);
        if (!leader) continue;
        if (!leaders.has(leader.id)) leaders.set(leader.id, leader);
        if (!leaderMarks.some((mark) => mark.id === leader.id)) {
          leaderMarks.push({ id: leader.id, present: true });
        }
      }

      const stopsNextDay = toTime(schedule.end_time) <= toTime(schedule.start_time);
      const session: DakSession = {
        code: `${String(schedule._id)}-${dateKey.replace(/-/g, '')}`,
        date: dateKey,
        startTime: toTime(schedule.start_time),
        stopTime: toTime(schedule.end_time),
        ...(stopsNextDay ? { stopDate: addDays(dateKey, 1) } : {}),
        activity: fitText(settings.activity, DAK_LIMITS.activity),
        venue: fitText(settings.venue, DAK_LIMITS.venue),
        type: settings.session_type,
        teamSport: settings.team_sport,
        participants: participantMarks,
        leaders: leaderMarks
      };

      const classId = String(schedule.class_id);
      sessionsByClass.set(classId, [...(sessionsByClass.get(classId) ?? []), session]);
    }

    const cardNumbers = assignCardNumbers
      ? await this.cardNumbersFor(Array.from(sessionsByClass.keys()))
      : new Map<string, number>();

    const cards: DakCard[] = Array.from(sessionsByClass.entries())
      .map(([classId, classSessions]) => ({
        number: cardNumbers.get(classId) ?? 0,
        activity: fitText(settings.activity, DAK_LIMITS.activity),
        venue: fitText(settings.venue, DAK_LIMITS.venue),
        name: fitText(classesById.get(classId)?.name, DAK_LIMITS.cardName),
        sessions: classSessions.sort(
          (a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime)
        )
      }))
      .sort((a, b) => bySwedishText(a.name, b.name));

    const byPersonName = (a: DakPerson, b: DakPerson) =>
      bySwedishText(a.lastName, b.lastName) || bySwedishText(a.firstName, b.firstName);

    const document: DakDocument = {
      municipalityCode: settings.municipality_code,
      association: {
        id: fitText(settings.association_id, DAK_LIMITS.id),
        name: settings.association_name || undefined,
        organisationNumber: settings.organisation_number || undefined
      },
      cards,
      participants: Array.from(participants.values()).sort(byPersonName),
      leaders: Array.from(leaders.values()).sort(byPersonName)
    };

    warnings.participantsWithoutPersonalNumber = Array.from(missingNumbers.values()).sort((a, b) =>
      bySwedishText(a.name, b.name)
    );
    warnings.leaders = Array.from(leaderProblems.values()).sort((a, b) => bySwedishText(a.name, b.name));

    return {
      document,
      summary: {
        from: query.from,
        to: query.to,
        counts: countDak(document),
        cards: cards.length,
        participants: document.participants.length,
        leaders: document.leaders.length,
        warnings,
        settings: { complete: settings.complete, missing: settings.missing }
      }
    };
  }

  /**
   * A session instructor as a DAK leader, or null with the reason recorded.
   * Only an exact, unique name match with a personal number is used: guessing
   * would put someone else's personal number on the card.
   */
  private resolveLeader(
    rawName: string,
    studentsByName: Map<string, LeanStudent[]>,
    problems: Map<string, DakLeaderWarning>
  ): DakLeader | null {
    const name = rawName.replace(/\s+/g, ' ').trim();
    if (!name) return null;

    const matches = studentsByName.get(normalizeName(name)) ?? [];
    const reason: DakLeaderWarning['reason'] | null =
      matches.length === 0
        ? 'not_found'
        : matches.length > 1
          ? 'ambiguous'
          : !matches[0].personal_number
            ? 'missing_personal_number'
            : null;

    if (reason) {
      const key = normalizeName(name);
      const problem = problems.get(key) ?? { name, sessions: 0, reason };
      problem.sessions += 1;
      problems.set(key, problem);
      return null;
    }

    const student = matches[0];
    return {
      id: String(student._id),
      ...splitName(student.name),
      personalNumber: student.personal_number as string,
      ...(student.email ? { email: fitText(student.email, DAK_LIMITS.email) } : {}),
      ...(student.phone ? { mobile: fitText(student.phone, DAK_LIMITS.mobile) } : {})
    };
  }

  /** The class's närvarokort number, given out once and then kept. */
  private async cardNumbersFor(classIds: string[]): Promise<Map<string, number>> {
    const numbers = new Map<string, number>();
    if (classIds.length === 0) return numbers;

    const existing = await DakCardNumberModel.find({
      class_id: { $in: classIds.map((id) => new Types.ObjectId(id)) }
    }).lean();
    for (const entry of existing) numbers.set(String(entry.class_id), entry.number);

    for (const classId of classIds) {
      if (numbers.has(classId)) continue;
      const counter = await DakCounterModel.findOneAndUpdate(
        { _id: CARD_COUNTER_ID },
        { $inc: { seq: 1 } },
        { new: true, upsert: true }
      ).lean();
      try {
        await DakCardNumberModel.create({ class_id: new Types.ObjectId(classId), number: counter!.seq });
        numbers.set(classId, counter!.seq);
      } catch (error) {
        // Another export gave the class a number at the same time: use that one.
        if ((error as { code?: number }).code !== 11000) throw error;
        const winner = await DakCardNumberModel.findOne({ class_id: new Types.ObjectId(classId) }).lean();
        if (!winner) throw error;
        numbers.set(classId, winner.number);
      }
    }

    return numbers;
  }
}
