import type { CourseName } from '../constants/institute';

export type StudentStatus = 'active' | 'disabled';

export type PaymentStatus =
  | 'UNPAID'
  | 'PROOF_SUBMITTED'
  | 'VERIFICATION_PENDING'
  | 'VERIFIED'
  | 'REJECTED'
  | 'FREE_ADMIN';

export interface StudentRecord {
  id: string;
  applicationId: string;
  fullName: string;
  fatherName: string;
  photographURL: string;
  course: CourseName;
  contactNumber: string;
  rollNumber: string;
  status: StudentStatus;
  idCardURL: string;
  paymentStatus: PaymentStatus;
  paymentRequired: boolean;
  createdByAdmin: boolean;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export interface PublicPaymentSummary {
  applicationId: string;
  studentId: string;
  studentName: string;
  fatherName: string;
  course: CourseName;
  rollNumber: string;
  contactNumber: string;
  paymentAmount: number;
  paymentMethod: string;
  upiId: string;
  receiverName: string;
  utrNumber: string;
  paymentDate: string;
  paymentStatus: PaymentStatus;
  rejectionReason: string;
  hasScreenshot: boolean;
  submittedAt: string | null;
  verifiedAt: string | null;
  createdAt: string | null;
  paymentToken?: string;
}

export type PaymentLookupMethod = 'rollNumber' | 'contactNumber';

export interface MaskedPaymentRecordSummary {
  lookupToken: string;
  maskedName: string;
  maskedFatherName: string;
  maskedContact: string;
  rollNumber: string;
  course: CourseName;
  registrationStatus: StudentStatus;
  paymentStatus: PaymentStatus;
  paymentAmount: number;
  paymentMethod: string;
  upiId: string;
  receiverName: string;
  maskedUtrNumber: string;
  paymentDate: string;
  rejectionReason: string;
  hasScreenshot: boolean;
  submittedAt: string | null;
  verifiedAt: string | null;
  createdAt: string | null;
}

export interface PaymentLookupResponse {
  method: PaymentLookupMethod | 'token';
  matchCount: number;
  records: MaskedPaymentRecordSummary[];
}

export interface AdminPaymentRecord {
  paymentId: string;
  applicationId: string;
  studentId: string;
  studentName: string;
  fatherName: string;
  studentPhotoURL: string;
  course: CourseName;
  rollNumber: string;
  contactNumber: string;
  paymentAmount: number;
  paymentMethod: string;
  upiId: string;
  receiverName: string;
  utrNumber: string;
  paymentScreenshotURL: string;
  hasScreenshot: boolean;
  paymentDate: string;
  paymentStatus: PaymentStatus;
  rejectionReason: string;
  verifiedBy: string | null;
  verifiedAt: string | null;
  submittedAt: string | null;
  createdByAdmin: boolean;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface PaymentStats {
  totalSubmissions: number;
  pendingVerification: number;
  verifiedCount: number;
  rejectedCount: number;
  unpaidCount: number;
  freeAdminCount: number;
  totalVerifiedCollection: number;
}

export interface PaymentAuditLogEntry {
  id: string;
  paymentId: string;
  applicationId: string;
  studentId: string;
  action: string;
  actorType: 'student' | 'admin';
  actorId: string;
  reason: string;
  createdAt: string;
}

export interface AdminUser {
  email: string;
  role: 'SUPER_ADMIN';
  isPrimary?: boolean;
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
  | { page: 'payment'; applicationId?: string; summary?: PublicPaymentSummary }
  | { page: 'success'; student?: StudentRecord }
  | { page: 'preview'; studentId?: string }
  | { page: 'admin-login' }
  | { page: 'admin-dashboard' }
  | { page: 'admin-payments' }
  | { page: 'admin-create-free' }
  | { page: 'admin-students' }
  | { page: 'admin-student-detail'; studentId: string }
  | { page: 'admin-cards' };
