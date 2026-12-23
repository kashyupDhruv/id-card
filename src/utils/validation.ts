import { COURSES, ID_CARD_SPEC, type CourseName } from '../constants/institute';
import type { CourseStat, StudentRecord } from '../types/student';

// Synced verbatim with server-side PostgreSQL validation rules
export const FIELD_LIMITS = {
  fullNameMin: 2,
  fullNameMax: 100,
  contactPattern: /^[+]?[0-9\s\-]{10,16}$/,
  rollPattern: /^BFCTC-[0-9]{4}-[0-9]{4,}$/,
  manualRollMax: 30,
  manualRollPattern: /^[A-Za-z0-9][A-Za-z0-9\s\-_/]*$/,
  idPattern: /^[a-zA-Z0-9_\-]+$/,
} as const;

export function sanitizeFullName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

export function sanitizeContactNumber(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

export function sanitizeRollNumber(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

export function isApprovedCourse(course: string): course is CourseName {
  return (COURSES as readonly string[]).includes(course);
}

export function validateStudentName(name: string): string | null {
  const cleaned = sanitizeFullName(name);
  if (cleaned.length < FIELD_LIMITS.fullNameMin) {
    return 'Please enter the student full name (at least 2 characters).';
  }
  if (cleaned.length > FIELD_LIMITS.fullNameMax) {
    return `Full name must not exceed ${FIELD_LIMITS.fullNameMax} characters.`;
  }
  return null;
}

export function validateFatherName(name: string): string | null {
  const cleaned = sanitizeFullName(name);
  if (cleaned.length < FIELD_LIMITS.fullNameMin) {
    return "Please enter the father's name (at least 2 characters).";
  }
  if (cleaned.length > FIELD_LIMITS.fullNameMax) {
    return `Father's name must not exceed ${FIELD_LIMITS.fullNameMax} characters.`;
  }
  return null;
}

export function validateContactNumber(phone: string): string | null {
  const cleaned = sanitizeContactNumber(phone);
  if (!cleaned) {
    return 'Please enter a contact number.';
  }
  if (!FIELD_LIMITS.contactPattern.test(cleaned)) {
    return 'Enter a valid 10 to 16 character phone number using digits, spaces, +, or hyphens.';
  }
  const digitsOnly = cleaned.replace(/\D/g, '');
  if (digitsOnly.length < 10 || digitsOnly.length > 15) {
    return 'Contact number must contain between 10 and 15 digits.';
  }
  return null;
}

export function validateCourse(course: string): string | null {
  if (!course || !isApprovedCourse(course)) {
    return 'Please select one of the 13 approved BFCTC courses.';
  }
  return null;
}

export function validateRollNumber(rollNumber: string): string | null {
  const cleaned = sanitizeRollNumber(rollNumber);
  if (!cleaned) {
    return 'Please enter your Roll No.';
  }
  if (cleaned.length > FIELD_LIMITS.manualRollMax) {
    return `Roll No. must not exceed ${FIELD_LIMITS.manualRollMax} characters.`;
  }
  if (!FIELD_LIMITS.manualRollPattern.test(cleaned)) {
    return 'Roll No. may contain letters, numbers, spaces, hyphens (-), underscores (_), and slashes (/).';
  }
  return null;
}

export interface PhotoValidationInput {
  type: string;
  size: number;
  name?: string;
}

export function validatePhotoFile(file: PhotoValidationInput | null): string | null {
  if (!file) {
    return 'Please upload a student photograph (JPG, JPEG, PNG, or WEBP).';
  }
  const normalizedType = file.type.toLowerCase();
  const extMatch = file.name
    ? /\.(jpe?g|png|webp)$/i.test(file.name)
    : true;
  const typeAllowed = (ID_CARD_SPEC.allowedPhotoTypes as readonly string[]).includes(
    normalizedType,
  );
  if (!typeAllowed || !extMatch) {
    return 'Only JPG, JPEG, PNG, and WEBP image files are accepted.';
  }
  if (file.size <= 0) {
    return 'The selected image file appears to be empty.';
  }
  if (file.size > ID_CARD_SPEC.maxPhotoBytes) {
    return 'Photograph size must be 5 MB or smaller.';
  }
  return null;
}

export function formatRollNumber(year: number, sequenceNumber: number): string {
  if (!Number.isInteger(year) || year < 2000 || year > 2099) {
    throw new Error(`Invalid year for roll number: ${year}`);
  }
  if (!Number.isInteger(sequenceNumber) || sequenceNumber < 1) {
    throw new Error(`Invalid sequence number for roll number: ${sequenceNumber}`);
  }
  const padded = String(sequenceNumber).padStart(4, '0');
  return `BFCTC-${year}-${padded}`;
}

export function filterCourses(query: string): CourseName[] {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return [...COURSES];
  return COURSES.filter((course) => course.toLowerCase().includes(normalized));
}

export function generateSecureId(length = 24): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  const bytes = new Uint8Array(length);
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.getRandomValues) {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    throw new Error('Secure random generator is unavailable in this environment.');
  }
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

export function computeDashboardStats(students: StudentRecord[]) {
  const totalStudents = students.length;
  const totalGeneratedCards = students.filter((s) => Boolean(s.idCardURL) || Boolean(s.rollNumber)).length;
  const uploadedCardFiles = students.filter((s) => Boolean(s.idCardURL)).length;
  const activeIds = students.filter((s) => s.status === 'active').length;
  const disabledIds = students.filter((s) => s.status === 'disabled').length;

  const counts = new Map<CourseName, number>();
  for (const c of COURSES) counts.set(c, 0);
  for (const s of students) {
    if (isApprovedCourse(s.course)) {
      counts.set(s.course, (counts.get(s.course) ?? 0) + 1);
    }
  }

  const courseStats: CourseStat[] = COURSES.map((course) => ({
    course,
    count: counts.get(course) ?? 0,
  }));

  return {
    totalStudents,
    totalGeneratedCards,
    uploadedCardFiles,
    activeIds,
    disabledIds,
    courseStats,
  };
}

export type SortField = 'createdAt' | 'fullName' | 'rollNumber' | 'course' | 'status';
export type SortDirection = 'asc' | 'desc';

export function filterAndSortStudents(
  students: StudentRecord[],
  options: {
    search?: string;
    course?: string;
    status?: string;
    sortBy?: SortField;
    sortDir?: SortDirection;
  },
): StudentRecord[] {
  const q = (options.search ?? '').trim().toLowerCase();
  const courseFilter = options.course && options.course !== 'all' ? options.course : null;
  const statusFilter = options.status && options.status !== 'all' ? options.status : null;
  const sortBy = options.sortBy ?? 'createdAt';
  const sortDir = options.sortDir ?? 'desc';

  const filtered = students.filter((s) => {
    if (courseFilter && s.course !== courseFilter) return false;
    if (statusFilter && s.status !== statusFilter) return false;
    if (q) {
      const hay = `${s.fullName} ${s.fatherName} ${s.rollNumber} ${s.course} ${s.contactNumber}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const multiplier = sortDir === 'asc' ? 1 : -1;
  return [...filtered].sort((a, b) => {
    switch (sortBy) {
      case 'fullName':
        return a.fullName.localeCompare(b.fullName) * multiplier;
      case 'rollNumber':
        return a.rollNumber.localeCompare(b.rollNumber) * multiplier;
      case 'course':
        return a.course.localeCompare(b.course) * multiplier;
      case 'status':
        return a.status.localeCompare(b.status) * multiplier;
      case 'createdAt':
      default: {
        const at = a.createdAt ? a.createdAt.getTime() : 0;
        const bt = b.createdAt ? b.createdAt.getTime() : 0;
        return (at - bt) * multiplier;
      }
    }
  });
}

export function buildVerificationUrl(token: string, origin?: string): string {
  const base = origin ?? (typeof window !== 'undefined' ? window.location.origin : 'https://bfctc.edu');
  return `${base}/#/verify/${encodeURIComponent(token)}`;
}
