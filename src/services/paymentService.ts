import {
  apiRequest,
  compressPhotoToDataUrl,
  getAdminSessionToken,
} from '../lib/api';
import type {
  AdminPaymentRecord,
  MaskedPaymentRecordSummary,
  PaymentAuditLogEntry,
  PaymentLookupResponse,
  PaymentStats,
  PublicPaymentSummary,
} from '../types/student';
import {
  normalizeContactForLookup,
  normalizeRollForLookup,
  sanitizeUtrNumber,
  validatePaymentDate,
  validateScreenshotFile,
  validateUtrNumber,
} from '../utils/payment';
import { getPaymentToken, setPaymentToken } from './studentService';

export async function lookupPaymentByRollNumber(
  rollNumber: string,
): Promise<PaymentLookupResponse> {
  const normalized = normalizeRollForLookup(rollNumber);
  if (!normalized) {
    throw new Error('Please enter your registered Roll Number.');
  }
  return await apiRequest<PaymentLookupResponse>('/api/payments/lookup', {
    method: 'POST',
    body: JSON.stringify({
      method: 'rollNumber',
      rollNumber: rollNumber.trim(),
    }),
  });
}

export async function lookupPaymentByContactNumber(
  contactNumber: string,
): Promise<PaymentLookupResponse> {
  const normalized = normalizeContactForLookup(contactNumber);
  if (!normalized) {
    throw new Error('Please enter a valid 10-digit registered Contact Number.');
  }
  return await apiRequest<PaymentLookupResponse>('/api/payments/lookup', {
    method: 'POST',
    body: JSON.stringify({
      method: 'contactNumber',
      contactNumber: normalized,
    }),
  });
}

export async function lookupPaymentByToken(
  lookupToken: string,
): Promise<MaskedPaymentRecordSummary> {
  const res = await apiRequest<PaymentLookupResponse>('/api/payments/lookup', {
    method: 'POST',
    body: JSON.stringify({ lookupToken }),
  });
  if (!res.records || res.records.length === 0) {
    throw new Error('No matching registration was found.');
  }
  return res.records[0];
}

export async function submitPaymentProof(input: {
  lookupToken?: string;
  applicationId?: string;
  contactNumber?: string;
  paymentToken?: string;
  utrNumber: string;
  paymentDate: string;
  screenshotFile: File | null;
}): Promise<{
  message: string;
  paymentRecord: MaskedPaymentRecordSummary;
  paymentSummary?: PublicPaymentSummary;
}> {
  const utrNumber = sanitizeUtrNumber(input.utrNumber);
  const utrErr = validateUtrNumber(utrNumber);
  if (utrErr) throw new Error(utrErr);

  const dateErr = validatePaymentDate(input.paymentDate);
  if (dateErr) throw new Error(dateErr);

  const fileErr = validateScreenshotFile(input.screenshotFile);
  if (fileErr || !input.screenshotFile) {
    throw new Error(fileErr || 'Please upload a payment screenshot.');
  }

  const screenshotDataUrl = await compressPhotoToDataUrl(input.screenshotFile);
  const token =
    input.paymentToken || (input.applicationId ? getPaymentToken(input.applicationId) : undefined);

  const body = input.lookupToken
    ? {
        lookupToken: input.lookupToken,
        utrNumber,
        paymentDate: input.paymentDate.trim(),
        screenshotDataUrl,
      }
    : {
        applicationId: input.applicationId?.trim().toUpperCase(),
        paymentToken: token || undefined,
        contactNumber: input.contactNumber?.trim() || undefined,
        utrNumber,
        paymentDate: input.paymentDate.trim(),
        screenshotDataUrl,
      };

  const res = await apiRequest<{
    message: string;
    paymentRecord: MaskedPaymentRecordSummary;
    paymentSummary?: PublicPaymentSummary;
  }>('/api/payments/submit-proof', {
    method: 'POST',
    body: JSON.stringify(body),
  });

  if (res.paymentSummary?.paymentToken && res.paymentSummary.applicationId) {
    setPaymentToken(res.paymentSummary.applicationId, res.paymentSummary.paymentToken);
  }

  return res;
}

export async function listAdminPayments(params?: {
  status?: string;
  search?: string;
  from?: string;
  to?: string;
}): Promise<{ payments: AdminPaymentRecord[]; stats: PaymentStats }> {
  const qs = new URLSearchParams();
  if (params?.status && params.status !== 'all') qs.set('status', params.status);
  if (params?.search?.trim()) qs.set('search', params.search.trim());
  if (params?.from) qs.set('from', params.from);
  if (params?.to) qs.set('to', params.to);
  const query = qs.toString();

  return await apiRequest<{ payments: AdminPaymentRecord[]; stats: PaymentStats }>(
    `/api/admin/payments${query ? `?${query}` : ''}`,
    {
      method: 'GET',
      requireAuth: true,
    },
  );
}

/**
 * Fetches the private payment screenshot using the in-memory admin bearer token
 * and returns a temporary Blob object URL (caller must revoke it on unmount/close).
 */
export async function fetchAdminPaymentScreenshotBlobUrl(paymentId: string): Promise<string> {
  const token = getAdminSessionToken();
  if (!token) {
    throw new Error('Administrator sign-in required.');
  }
  const response = await fetch(`/api/admin/payments/${encodeURIComponent(paymentId)}/screenshot`, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${token}`,
    },
  });
  if (!response.ok) {
    throw new Error('Unable to load payment screenshot.');
  }
  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

export async function approveAdminPayment(paymentId: string): Promise<AdminPaymentRecord> {
  const res = await apiRequest<{ payment: AdminPaymentRecord }>(
    `/api/admin/payments/${encodeURIComponent(paymentId)}/approve`,
    {
      method: 'POST',
      requireAuth: true,
    },
  );
  return res.payment;
}

export async function rejectAdminPayment(
  paymentId: string,
  reason: string,
): Promise<AdminPaymentRecord> {
  const cleaned = reason.replace(/\s+/g, ' ').trim();
  if (cleaned.length < 3) {
    throw new Error('Please provide a clear rejection reason.');
  }
  const res = await apiRequest<{ payment: AdminPaymentRecord }>(
    `/api/admin/payments/${encodeURIComponent(paymentId)}/reject`,
    {
      method: 'POST',
      requireAuth: true,
      body: JSON.stringify({ reason: cleaned }),
    },
  );
  return res.payment;
}

export async function fetchPaymentAuditLogs(
  paymentId: string,
): Promise<PaymentAuditLogEntry[]> {
  const res = await apiRequest<{ logs: PaymentAuditLogEntry[] }>(
    `/api/admin/payments/${encodeURIComponent(paymentId)}/audit`,
    {
      method: 'GET',
      requireAuth: true,
    },
  );
  return res.logs;
}

export async function deleteAdminPayment(input: {
  paymentId: string;
  reason: string;
  confirmVerifiedRemoval?: boolean;
  confirmationText?: string;
}): Promise<{
  deletedPaymentId: string;
  studentName: string;
  rollNumber: string;
  wasVerified: boolean;
  nextStudentPaymentStatus: string;
  screenshotDeleted: boolean;
  auditPreserved: boolean;
  message: string;
}> {
  return await apiRequest(
    `/api/admin/payments/${encodeURIComponent(input.paymentId)}`,
    {
      method: 'DELETE',
      requireAuth: true,
      body: JSON.stringify({
        reason: input.reason.replace(/\s+/g, ' ').trim(),
        confirmVerifiedRemoval: Boolean(input.confirmVerifiedRemoval),
        confirmationText: input.confirmationText?.trim().toUpperCase(),
      }),
    },
  );
}
