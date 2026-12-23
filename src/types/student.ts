import type { CourseName } from '../constants/institute';

export type StudentStatus = 'active' | 'disabled';

export interface StudentRecord {
  id: string;
  fullName: string;
  fatherName: string;
  photographURL: string;
  course: CourseName;
  contactNumber: string;
  rollNumber: string;
  status: StudentStatus;
  idCardURL: string;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface AdminUser {
  email: string;
  role: 'admin';
}

export interface StudentRegistrationInput {
  fullName: string;
  fatherName: string;
  course: string;
  contactNumber: string;
  rollNumber: string;
  photoFile: File | null;
}

export interface StudentUpdateInput {
  fullName: string;
  fatherName?: string;
  course: string;
  contactNumber: string;
  rollNumber?: string;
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
