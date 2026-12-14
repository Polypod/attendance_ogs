export type EmergencyContactForm = {
  name?: string;
  phone?: string;
};

export type CreateStudentForm = {
  name: string;
  categories: string[];
  belt_level: string;
  email: string;
  phone?: string;
  emergency_contact?: EmergencyContactForm;
  active: boolean;
  /** Only part of the form for admins and editors, who see personal numbers. */
  personal_number?: string;
};

export type EditStudentForm = {
  name: string;
  categories: string[];
  belt_level: string;
  phone?: string;
  emergency_contact?: EmergencyContactForm;
  active: boolean;
  /** Only part of the form for admins and editors, who see personal numbers. */
  personal_number?: string;
};

/** YYYYMMDD-NNNN for twelve stored digits; anything else is shown as it is. */
export function formatPersonalNumber(value: string | null | undefined): string {
  if (!value) return "";
  return /^\d{12}$/.test(value) ? `${value.slice(0, 8)}-${value.slice(8)}` : value;
}

export function buildCreateStudentPayload(form: CreateStudentForm): Record<string, unknown> {
  const payload: Record<string, unknown> = { ...form };

  const personalNumber = typeof form.personal_number === "string" ? form.personal_number.trim() : "";
  if (!personalNumber) {
    delete payload.personal_number;
  } else {
    payload.personal_number = personalNumber;
  }

  const phone = typeof form.phone === "string" ? form.phone.trim() : "";
  if (!phone) {
    delete payload.phone;
  } else {
    payload.phone = phone;
  }

  if (form.emergency_contact) {
    const name = typeof form.emergency_contact.name === "string" ? form.emergency_contact.name.trim() : "";
    const emergencyPhone =
      typeof form.emergency_contact.phone === "string" ? form.emergency_contact.phone.trim() : "";

    const hasName = Boolean(name);
    const hasPhone = Boolean(emergencyPhone);

    if (!hasName && !hasPhone) {
      delete payload.emergency_contact;
    } else {
      const ec: Record<string, unknown> = {};
      if (hasName) ec.name = name;
      if (hasPhone) ec.phone = emergencyPhone;
      payload.emergency_contact = ec;
    }
  }

  return payload;
}

export function buildUpdateStudentPayload(form: EditStudentForm): Record<string, unknown> {
  const payload: Record<string, unknown> = { ...form };

  // Left out entirely when the form has no such field (roles that cannot see
  // the number), so saving never clears a number the editor did not see.
  if (typeof form.personal_number === "string") {
    const personalNumber = form.personal_number.trim();
    payload.personal_number = personalNumber ? personalNumber : null;
  } else {
    delete payload.personal_number;
  }

  const phone = typeof form.phone === "string" ? form.phone.trim() : "";
  if (!phone) {
    payload.phone = null;
  } else {
    payload.phone = phone;
  }

  if (form.emergency_contact) {
    const name = typeof form.emergency_contact.name === "string" ? form.emergency_contact.name.trim() : "";
    const emergencyPhone =
      typeof form.emergency_contact.phone === "string" ? form.emergency_contact.phone.trim() : "";

    const hasName = Boolean(name);
    const hasPhone = Boolean(emergencyPhone);

    if (!hasName && !hasPhone) {
      payload.emergency_contact = null;
    } else {
      payload.emergency_contact = {
        name: hasName ? name : null,
        phone: hasPhone ? emergencyPhone : null,
      };
    }
  }

  return payload;
}

export function filterStudentsByActive<T extends { active?: boolean }>(
  students: T[],
  showOnlyActive: boolean
): T[] {
  return students.filter((student) => !showOnlyActive || student.active !== false);
}

export function filterStudentsByCategories<T extends { categories?: string[] }>(
  students: T[],
  selectedCategories: string[]
): T[] {
  if (!Array.isArray(selectedCategories) || selectedCategories.length === 0) return students;

  const allowed = new Set(selectedCategories);
  return students.filter((student) => (student.categories ?? []).some((c) => allowed.has(c)));
}

export function computeAttendanceStats(records: Array<{ status: string }>): {
  total: number;
  present: number;
  late: number;
  excused: number;
  absent: number;
  pct: number;
} {
  const total = records.length;
  const present = records.filter((a) => a.status === "present").length;
  const late = records.filter((a) => a.status === "late").length;
  const excused = records.filter((a) => a.status === "excused").length;
  const absent = records.filter((a) => a.status === "absent").length;

  const pct = total > 0 ? Math.round(((present + excused + late * 0.5) / total) * 100) : 0;

  return { total, present, late, excused, absent, pct };
}
