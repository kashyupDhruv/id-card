import type { CourseName } from '../constants/institute';
import { apiRequest, blobToDataUrl, compressPhotoToDataUrl } from '../lib/api';
import type {
  StudentRecord,
  StudentRegistrationInput,
  StudentStatus,
  StudentUpdateInput,
} from '../types/student';
import {
  sanitizeContactNumber,
  sanitizeFullName,
  sanitizeRollNumber,
  validateContactNumber,
  validateCourse,
  validateFatherName,
  validatePhotoFile,
  validateRollNumber,
  validateStudentName,
} from '../utils/validation';

interface ApiStudentPayload {
  id: string;
  fullName: string;
  fatherName?: string;
  photographURL: string;
  course: string;
  contactNumber: string;
  rollNumber: string;
  status: string;
  idCardURL: string;
  createdAt: string | null;
  updatedAt: string | null;
}

// Ephemeral in-memory map of single-registration upload tokens so RegistrationSuccessPage
// can save the generated CR80 PNG right after submission without exposing write access publicly.
const cardUploadTokens = new Map<string, string>();

function toDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function mapApiStudent(data: ApiStudentPayload): StudentRecord {
  return {
    id: data.id,
    fullName: data.fullName,
    fatherName: data.fatherName || '',
    photographURL: data.photographURL,
    course: data.course as CourseName,
    contactNumber: data.contactNumber,
    rollNumber: data.rollNumber,
    status: data.status === 'disabled' ? 'disabled' : 'active',
    idCardURL: data.idCardURL || '',
    createdAt: toDate(data.createdAt),
    updatedAt: toDate(data.updatedAt),
  };
}

export async function registerStudent(
  input: StudentRegistrationInput,
): Promise<StudentRecord> {
  const fullName = sanitizeFullName(input.fullName);
  const fatherName = sanitizeFullName(input.fatherName);
  const contactNumber = sanitizeContactNumber(input.contactNumber);
  const rollNumber = sanitizeRollNumber(input.rollNumber);
  const course = input.course;

  const nameErr = validateStudentName(fullName);
  if (nameErr) throw new Error(nameErr);

  const fatherErr = validateFatherName(fatherName);
  if (fatherErr) throw new Error(fatherErr);

  const courseErr = validateCourse(course);
  if (courseErr) throw new Error(courseErr);

  const phoneErr = validateContactNumber(contactNumber);
  if (phoneErr) throw new Error(phoneErr);

  const rollErr = validateRollNumber(rollNumber);
  if (rollErr) throw new Error(rollErr);

  const photoErr = validatePhotoFile(input.photoFile);
  if (photoErr || !input.photoFile) {
    throw new Error(photoErr ?? 'Photograph is required.');
  }

  const photoDataUrl = await compressPhotoToDataUrl(input.photoFile);
  const response = await apiRequest<{
    student: ApiStudentPayload;
    cardUploadToken: string;
  }>('/api/students', {
    method: 'POST',
    body: JSON.stringify({
      fullName,
      fatherName,
      course,
      contactNumber,
      rollNumber,
      photoDataUrl,
    }),
  });

  if (response.cardUploadToken) {
    cardUploadTokens.set(response.student.id, response.cardUploadToken);
  }

  return mapApiStudent(response.student);
}

export async function uploadIdCardPng(
  studentId: string,
  _rollNumber: string,
  pngBlob: Blob,
): Promise<string> {
  const pngDataUrl = await blobToDataUrl(pngBlob);
  const cardUploadToken = cardUploadTokens.get(studentId) ?? '';
  const response = await apiRequest<{ idCardURL: string }>(
    `/api/students/${encodeURIComponent(studentId)}/card-png`,
    {
      method: 'POST',
      body: JSON.stringify({ pngDataUrl, cardUploadToken }),
    },
  );
  cardUploadTokens.delete(studentId);
  return response.idCardURL;
}

export async function listAllStudents(): Promise<StudentRecord[]> {
  const response = await apiRequest<{ students: ApiStudentPayload[] }>('/api/admin/students', {
    method: 'GET',
    requireAuth: true,
  });
  return response.students.map(mapApiStudent);
}

export async function getStudentById(studentId: string): Promise<StudentRecord | null> {
  try {
    const response = await apiRequest<{ student: ApiStudentPayload }>(
      `/api/admin/students/${encodeURIComponent(studentId)}`,
      { method: 'GET', requireAuth: true },
    );
    return mapApiStudent(response.student);
  } catch {
    return null;
  }
}

export async function updateStudent(
  student: StudentRecord,
  input: StudentUpdateInput,
): Promise<StudentRecord> {
  const fullName = sanitizeFullName(input.fullName);
  const contactNumber = sanitizeContactNumber(input.contactNumber);
  const course = input.course;

  const nameErr = validateStudentName(fullName);
  if (nameErr) throw new Error(nameErr);

  const courseErr = validateCourse(course);
  if (courseErr) throw new Error(courseErr);

  const phoneErr = validateContactNumber(contactNumber);
  if (phoneErr) throw new Error(phoneErr);

  let fatherName: string | undefined;
  if (typeof input.fatherName === 'string') {
    fatherName = sanitizeFullName(input.fatherName);
    const fatherErr = validateFatherName(fatherName);
    if (fatherErr) throw new Error(fatherErr);
  }

  let rollNumber: string | undefined;
  if (typeof input.rollNumber === 'string') {
    rollNumber = sanitizeRollNumber(input.rollNumber);
    const rollErr = validateRollNumber(rollNumber);
    if (rollErr) throw new Error(rollErr);
  }

  let photoDataUrl: string | undefined;
  if (input.photoFile) {
    const photoErr = validatePhotoFile(input.photoFile);
    if (photoErr) throw new Error(photoErr);
    photoDataUrl = await compressPhotoToDataUrl(input.photoFile);
  }

  const response = await apiRequest<{ student: ApiStudentPayload }>(
    `/api/admin/students/${encodeURIComponent(student.id)}`,
    {
      method: 'PATCH',
      requireAuth: true,
      body: JSON.stringify({
        fullName,
        fatherName,
        course,
        contactNumber,
        rollNumber,
        status: input.status,
        photoDataUrl,
      }),
    },
  );

  return mapApiStudent(response.student);
}

export async function toggleStudentStatus(
  student: StudentRecord,
  nextStatus: StudentStatus,
): Promise<StudentRecord> {
  const response = await apiRequest<{ student: ApiStudentPayload }>(
    `/api/admin/students/${encodeURIComponent(student.id)}/status`,
    {
      method: 'PATCH',
      requireAuth: true,
      body: JSON.stringify({ status: nextStatus }),
    },
  );
  return mapApiStudent(response.student);
}

export async function deleteStudentRecord(student: StudentRecord): Promise<void> {
  await apiRequest<{ ok: boolean }>(`/api/admin/students/${encodeURIComponent(student.id)}`, {
    method: 'DELETE',
    requireAuth: true,
  });
}
