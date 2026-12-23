import type { CourseName } from '../constants/institute';

export type StudentStatus = 'active' | 'disabled';

export interface StudentRecord {
  id: string;
  fullName: string;
  photographURL: string;
  course: CourseName;
  contactNumber: string;
  rollNumber: string;
  status: StudentStatus;
  idCardURL: string;
  qrVerificationToken: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface PublicVerificationRecord {
  token: string;
  fullName: string;
  rollNumber: string;
  course: CourseName;
  instituteName: string;
  status: StudentStatus;
  updatedAt: Date | null;
}

export interface AdminProfile {
  uid: string;
  name: string;
  email: string;
  role: 'admin' | 'super_admin';
}

export interface StudentRegistrationInput {
  fullName: string;
  course: string;
  contactNumber: string;
  photoFile: File | null;
}

export interface StudentUpdateInput {
  fullName: string;
  course: string;
  contactNumber: string;
  status: StudentStatus;
  photoFile?: File | null;
}

export interface CourseStat {
  course: CourseName;
  count: number;
}

export type AppRoute =
  | { page: 'home' }
  | { page: 'register' }
  | { page: 'success'; student?: StudentRecord }
  | { page: 'preview'; studentId?: string }
  | { page: 'admin-login' }
  | { page: 'admin-dashboard' }
  | { page: 'admin-students' }
  | { page: 'admin-student-detail'; studentId: string }
  | { page: 'admin-cards' };
