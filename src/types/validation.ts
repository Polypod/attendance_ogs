import Joi from 'joi';
import {
  CreateStudentDto,
  UpdateStudentDto,
  CreateClassDto,
  UpdateClassDto,
  CreateClassScheduleDto,
  UpdateClassScheduleDto,
  CreateUserDto,
  UpdateUserDto,
  LoginDto,
  ChangePasswordDto,
  ClassStatusEnum,
  AttendanceStatusEnum,
  CreateReportPresetDto,
  UpdateReportPresetDto,
  ReportPresetState
} from './interfaces';
import { ConfigService } from '../services/ConfigService';
import { normalizePersonalNumber } from '../utils/personalNumber';
const daysOfWeek = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'] as const;
const userRoles = ['admin', 'editor', 'instructor', 'staff', 'student'] as const;
const userStatuses = ['active', 'inactive', 'suspended'] as const;

// A personal identity number in any usual written form, stored as twelve digits.
const personalNumberSchema = Joi.string()
  .trim()
  .custom((value: string, helpers) => {
    const normalized = normalizePersonalNumber(value);
    if (!normalized) {
      return helpers.message({
        custom: 'Personal number must be a valid Swedish personal identity number (YYYYMMDD-NNNN)'
      });
    }
    return normalized;
  });

// Student validation schemas
export const createStudentSchema = Joi.object<CreateStudentDto>({
  name: Joi.string().required().min(2).max(100),
  email: Joi.string().email().required(),
  categories: Joi.array().items(
    Joi.string().custom((value, helpers) => {
      const configService = ConfigService.getInstance();
      if (!configService.isValidCategory(value)) {
        const validCategories = configService.getCategoryValues().join(', ');
        return helpers.error('any.invalid', { message: `Invalid category. Must be one of: ${validCategories}` });
      }
      return value;
    })
  ).min(1).required(),
  belt_level: Joi.string().required().custom((value, helpers) => {
    const configService = ConfigService.getInstance();
    if (!configService.isValidBeltLevel(value)) {
      const validBeltLevels = configService.getBeltLevelValues().join(', ');
      return helpers.error('any.invalid', { message: `Invalid belt level. Must be one of: ${validBeltLevels}` });
    }
    return value;
  }),
  phone: Joi.string().optional().allow(''),
  emergency_contact: Joi.object({
    name: Joi.string().optional().allow(''),
    phone: Joi.string().optional().allow('')
  }).optional(),
  active: Joi.boolean().optional(),
  // Blank means none; the controller leaves it out rather than storing ''.
  personal_number: personalNumberSchema.allow('').optional()
});

export const updateStudentSchema = Joi.object<UpdateStudentDto>({
  name: Joi.string().min(2).max(100),
  categories: Joi.array().items(
    Joi.string().custom((value, helpers) => {
      const configService = ConfigService.getInstance();
      if (!configService.isValidCategory(value)) {
        return helpers.error('any.invalid');
      }
      return value;
    })
  ).min(1),
  belt_level: Joi.string().custom((value, helpers) => {
    const configService = ConfigService.getInstance();
    if (!configService.isValidBeltLevel(value)) {
      return helpers.error('any.invalid');
    }
    return value;
  }),
  phone: Joi.string().optional().allow('', null),
  emergency_contact: Joi.object({
    name: Joi.string().optional().allow('', null),
    phone: Joi.string().optional().allow('', null)
  }).optional().allow(null),
  active: Joi.boolean().optional(),
  // Blank or null removes the stored number (see StudentController.updateStudent).
  personal_number: personalNumberSchema.allow('', null).optional()
}).min(1); // At least one field is required for update

export const studentImportSchema = Joi.object({
  csvContent: Joi.string().trim().min(1).required(),
  actionOverrides: Joi.object()
    .pattern(
      Joi.string().pattern(/^\d+$/),
      Joi.string().valid('create', 'update', 'skip')
    )
    .optional()
});

// Class validation schemas
export const createClassSchema = Joi.object<CreateClassDto>({
  name: Joi.string().required().min(3).max(100),
  description: Joi.string().required(),
  categories: Joi.array().items(
    Joi.string().custom((value, helpers) => {
      const configService = ConfigService.getInstance();
      if (!configService.isValidCategory(value)) {
        const validCategories = configService.getCategoryValues().join(', ');
        return helpers.error('any.invalid', { message: `Invalid category. Must be one of: ${validCategories}` });
      }
      return value;
    })
  ).min(1).required(),
  instructor: Joi.string().required(),
  max_capacity: Joi.number().integer().min(1).max(100).required(),
  duration_minutes: Joi.number().integer().min(15).max(240).required()
});

export const updateClassSchema = Joi.object<UpdateClassDto>({
  name: Joi.string().min(3).max(100),
  description: Joi.string(),
  categories: Joi.array().items(
    Joi.string().custom((value, helpers) => {
      const configService = ConfigService.getInstance();
      if (!configService.isValidCategory(value)) {
        return helpers.error('any.invalid');
      }
      return value;
    })
  ).min(1),
  instructor: Joi.string(),
  max_capacity: Joi.number().integer().min(1).max(100),
  duration_minutes: Joi.number().integer().min(15).max(240)
}).min(1);

// Class Schedule validation schemas
export const createClassScheduleSchema = Joi.object<CreateClassScheduleDto>({
  class_id: Joi.string().hex().length(24).required(),
  date: Joi.date().required(),
  start_time: Joi.string().pattern(/^([01]?[0-9]|2[0-3]):[0-5][0-9]$/).required(),
  end_time: Joi.string().pattern(/^([01]?[0-9]|2[0-3]):[0-5][0-9]$/).required(),
  day_of_week: Joi.string().valid(...daysOfWeek).empty('').optional(), // Made optional - legacy field
  days_of_week: Joi.array().items(Joi.number().integer().min(0).max(6)).min(1).optional(), // Array of day numbers (0=Sunday, 6=Saturday)
  recurring: Joi.boolean().default(false),
  recurrence_end_date: Joi.date().empty('').optional().when('recurring', {
    is: true,
    then: Joi.date().required().greater(Joi.ref('date')),
    otherwise: Joi.optional()
  }),
  status: Joi.string().valid(...Object.values(ClassStatusEnum)).optional()
}).options({ stripUnknown: true });

export const updateClassScheduleSchema = Joi.object<UpdateClassScheduleDto>({
  date: Joi.date(),
  start_time: Joi.string().pattern(/^([01]?[0-9]|2[0-3]):[0-5][0-9]$/),
  end_time: Joi.string().pattern(/^([01]?[0-9]|2[0-3]):[0-5][0-9]$/),
  day_of_week: Joi.string().valid(...daysOfWeek).empty('').optional(), // Legacy field
  days_of_week: Joi.array().items(Joi.number().integer().min(0).max(6)).min(1).optional(), // Array of day numbers
  recurring: Joi.boolean(),
  recurrence_end_date: Joi.date().empty('').optional().when('recurring', {
    is: true,
    then: Joi.date().greater(Joi.ref('date')),
    otherwise: Joi.optional()
  }),
  status: Joi.string().valid('scheduled', 'in_progress', 'completed', 'cancelled').optional(),
  sessions: Joi.array().items(
    Joi.object({
      date: Joi.alternatives().try(Joi.date(), Joi.string().isoDate()).required(),
      status: Joi.string().valid('scheduled', 'completed', 'cancelled', 'deleted').default('scheduled'),
      notes: Joi.string().allow('').optional(),
      'S-instructor': Joi.string().allow('').optional(),
      _id: Joi.string().optional() // Allow MongoDB _id in updates
    })
  ).optional()
}).min(1).options({ stripUnknown: false }); // Changed to false to allow sessions through

// Authentication validation schemas
export const loginSchema = Joi.object<LoginDto>({
  email: Joi.string().email().required(),
  password: Joi.string().required()
});

// OGS user ids are Payload document ids (Mongo ObjectIds in practice).
const ogsUserId = Joi.string().trim().pattern(/^[A-Za-z0-9_-]{1,64}$/).messages({
  'string.pattern.base': 'OGS user id has an invalid format'
});

export const createUserSchema = Joi.object<CreateUserDto>({
  email: Joi.string().email().required(),
  // An account linked to OGS may be created without a local password.
  password: Joi.string().min(8).when('ogs_user_id', {
    is: Joi.string().min(1).required(),
    then: Joi.optional(),
    otherwise: Joi.required()
  }).messages({
    'string.min': 'Password must be at least 8 characters long'
  }),
  name: Joi.string().min(2).max(100).required(),
  role: Joi.string().valid(...userRoles).required(),
  ogs_user_id: ogsUserId.allow(null),
  sso_enabled: Joi.boolean()
});

export const updateUserSchema = Joi.object<UpdateUserDto>({
  name: Joi.string().min(2).max(100),
  role: Joi.string().valid(...userRoles),
  status: Joi.string().valid(...userStatuses),
  password: Joi.string().min(8).messages({
    'string.min': 'Password must be at least 8 characters long'
  }),
  ogs_user_id: ogsUserId.allow(null),
  sso_enabled: Joi.boolean()
}).min(1); // At least one field is required

// Body of the internal SSO login call from the Next.js server.
export const ogsSsoLoginSchema = Joi.object({
  idToken: Joi.string().max(8192).required()
});

export const changePasswordSchema = Joi.object<ChangePasswordDto>({
  currentPassword: Joi.string().required(),
  newPassword: Joi.string().min(8).required().messages({
    'string.min': 'New password must be at least 8 characters long'
  })
});

export const refreshTokenSchema = Joi.object({
  refreshToken: Joi.string().required()
});

export const updateStatusSchema = Joi.object({
  status: Joi.string().valid(...userStatuses).required()
});

export const resetPasswordSchema = Joi.object({
  newPassword: Joi.string().min(8).required().messages({
    'string.min': 'New password must be at least 8 characters long'
  })
});

// Reports validation schemas
export const rawAttendanceReportQuerySchema = Joi.object({
  from: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
  to: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),

  search: Joi.string().trim().min(1).max(100).optional(),

  page: Joi.number().integer().min(1).default(1),
  pageSize: Joi.number().integer().min(1).max(100).default(25),

  sortBy: Joi.string()
    .valid(
      'date',
      'start_time',
      'end_time',
      'student_name',
      'class_name',
      'instructor',
      'status',
      'category',
      'notes',
      'recorded_by',
      'recorded_at'
    )
    .optional(),
  sortDir: Joi.string().valid('asc', 'desc').optional(),

  onlyActiveStudents: Joi.boolean().optional(),

  studentId: Joi.string().hex().length(24).optional(),
  studentIds: Joi.array().items(Joi.string().hex().length(24)).min(1).optional(),
  studentName: Joi.string().min(1).max(100).optional(),
  classScheduleId: Joi.string().hex().length(24).optional(),
  classScheduleIds: Joi.array().items(Joi.string().hex().length(24)).min(1).optional(),
  sessions: Joi.array()
    .items(
      Joi.object({
        classScheduleId: Joi.string().hex().length(24).required(),
        date: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required()
      })
    )
    .min(1)
    .optional(),
  classIds: Joi.array().items(Joi.string().hex().length(24)).min(1).optional(),
  instructor: Joi.string().min(1).max(100).optional(),
  instructors: Joi.array().items(Joi.string().min(1).max(100)).min(1).optional(),
  status: Joi.array()
    .items(Joi.string().valid(...Object.values(AttendanceStatusEnum)))
    .min(1)
    .optional()
}).options({ stripUnknown: true });

export const aggregatedAttendanceReportQuerySchema = Joi.object({
  from: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
  to: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),

  search: Joi.string().trim().min(1).max(100).optional(),

  groupBy: Joi.string().valid('student', 'instructor', 'session', 'class').required(),

  page: Joi.number().integer().min(1).default(1),
  pageSize: Joi.number().integer().min(1).max(100).default(25),

  sortBy: Joi.string()
    .valid(
      'date',
      'start_time',
      'end_time',
      'student_name',
      'class_name',
      'instructor',
      'presentCount',
      'totalCount'
    )
    .optional(),
  sortDir: Joi.string().valid('asc', 'desc').optional(),

  onlyActiveStudents: Joi.boolean().optional(),

  studentId: Joi.string().hex().length(24).optional(),
  studentIds: Joi.array().items(Joi.string().hex().length(24)).min(1).optional(),
  studentName: Joi.string().min(1).max(100).optional(),
  classScheduleId: Joi.string().hex().length(24).optional(),
  classScheduleIds: Joi.array().items(Joi.string().hex().length(24)).min(1).optional(),
  sessions: Joi.array()
    .items(
      Joi.object({
        classScheduleId: Joi.string().hex().length(24).required(),
        date: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required()
      })
    )
    .min(1)
    .optional(),
  classIds: Joi.array().items(Joi.string().hex().length(24)).min(1).optional(),
  instructor: Joi.string().min(1).max(100).optional(),
  instructors: Joi.array().items(Joi.string().min(1).max(100)).min(1).optional(),
  status: Joi.array()
    .items(Joi.string().valid(...Object.values(AttendanceStatusEnum)))
    .min(1)
    .optional()
}).options({ stripUnknown: true });

const rawAttendanceCsvColumnsSchema = Joi.array()
  .items(
    Joi.string().valid(
      'date',
      'start_time',
      'end_time',
      'student_name',
      'class_name',
      'instructor',
      'status',
      'category',
      'notes',
      'recorded_by',
      'recorded_at'
    )
  )
  .min(1)
  .required();

const aggregatedAttendanceCsvColumnsSchema = Joi.array()
  .items(
    Joi.string().valid(
      'date',
      'start_time',
      'end_time',
      'student_name',
      'class_name',
      'instructor',
      'presentCount',
      'totalCount'
    )
  )
  .min(1)
  .required();

export const rawAttendanceReportExportCsvSchema = rawAttendanceReportQuerySchema.keys({
  columns: rawAttendanceCsvColumnsSchema
});

export const aggregatedAttendanceReportExportCsvSchema = aggregatedAttendanceReportQuerySchema.keys({
  columns: aggregatedAttendanceCsvColumnsSchema
});

// Report preset validation schemas
export const reportPresetIdParamSchema = Joi.object({
  id: Joi.string().hex().length(24).required()
}).options({ stripUnknown: true });

const reportPresetStateSchema = Joi.object<ReportPresetState>({
  mode: Joi.string().valid('raw', 'aggregate').required(),
  groupBy: Joi.string()
    .valid('student', 'instructor', 'session', 'class')
    .when('mode', { is: 'aggregate', then: Joi.required(), otherwise: Joi.optional() }),

  from: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
  to: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),

  search: Joi.string().trim().min(1).max(100).optional(),

  pageSize: Joi.number().integer().min(1).max(100).optional(),

  sortBy: Joi.string()
    .valid(
      'date',
      'start_time',
      'end_time',
      'student_name',
      'class_name',
      'instructor',
      'status',
      'category',
      'notes',
      'recorded_by',
      'recorded_at',
      'presentCount',
      'totalCount'
    )
    .optional(),
  sortDir: Joi.string().valid('asc', 'desc').optional(),

  onlyActiveStudents: Joi.boolean().optional(),

  studentIds: Joi.array().items(Joi.string().hex().length(24)).min(1).max(200).optional(),
  classIds: Joi.array().items(Joi.string().hex().length(24)).min(1).max(200).optional(),
  instructors: Joi.array().items(Joi.string().trim().min(1).max(100)).min(1).max(200).optional(),
  status: Joi.array().items(Joi.string().valid(...Object.values(AttendanceStatusEnum))).min(1).max(20).optional(),
  sessions: Joi.array()
    .items(
      Joi.object({
        classScheduleId: Joi.string().hex().length(24).required(),
        date: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required()
      }).options({ stripUnknown: true })
    )
    .min(1)
    .max(200)
    .optional(),

  rawColumnVisibility: Joi.object()
    .pattern(Joi.string().trim().min(1).max(80), Joi.boolean())
    .max(250)
    .optional(),
  aggregatedColumnVisibility: Joi.object()
    .pattern(Joi.string().trim().min(1).max(80), Joi.boolean())
    .max(250)
    .optional()
}).options({ stripUnknown: true });

export const createReportPresetSchema = Joi.object<CreateReportPresetDto>({
  name: Joi.string().trim().min(1).max(80).required(),
  shared: Joi.boolean().optional(),
  schemaVersion: Joi.number().integer().min(1).max(10).default(1),
  state: reportPresetStateSchema.required()
}).options({ stripUnknown: true });

export const updateReportPresetSchema = Joi.object<UpdateReportPresetDto>({
  name: Joi.string().trim().min(1).max(80).optional(),
  shared: Joi.boolean().optional(),
  schemaVersion: Joi.number().integer().min(1).max(10).optional(),
  state: reportPresetStateSchema.optional()
})
  .or('name', 'shared', 'schemaVersion', 'state')
  .options({ stripUnknown: true });

// DAK (LOK-stöd) club-wide values. Every field is sent on save; blanks are
// allowed so the card can be saved part-filled, and the export refuses to run
// until the required ones are set (DakSettingsService reports which).
export const dakSettingsSchema = Joi.object({
  municipality_code: Joi.string()
    .trim()
    .pattern(/^\d{4}$/)
    .allow('')
    .required()
    .messages({ 'string.pattern.base': 'Kommunkod must be four digits (e.g. 0126)' }),
  // Accepts NNNNNN-NNNN and stores the ten digits.
  organisation_number: Joi.string()
    .trim()
    .replace(/[\s-]/g, '')
    .pattern(/^\d{10}$/)
    .allow('')
    .required()
    .messages({ 'string.pattern.base': 'Organisationsnummer must be ten digits (NNNNNN-NNNN)' }),
  association_id: Joi.string().trim().max(50).allow('').required(),
  association_name: Joi.string().trim().max(150).allow('').required(),
  activity: Joi.string().trim().max(150).allow('').required(),
  venue: Joi.string().trim().max(150).allow('').required(),
  session_type: Joi.string().valid('Traening', 'Match', 'Moete', 'Oevrigt').required(),
  team_sport: Joi.boolean().required()
});

// DAK export (LOK-stöd): a period and, optionally, the classes to include.
export const dakExportQuerySchema = Joi.object({
  from: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
  to: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
  classIds: Joi.array().items(Joi.string().hex().length(24)).min(1).optional()
}).options({ stripUnknown: true });
