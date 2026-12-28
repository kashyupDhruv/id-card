import { PAYMENT_CONFIG } from '../constants/institute';
import type { AdminPaymentRecord, PaymentStats, PaymentStatus } from '../types/student';

export const UTR_PATTERN = /^[A-Za-z0-9\-_]{6,30}$/;

export function sanitizeUtrNumber(raw: string): string {
  return raw.replace(/\s+/g, '').trim().toUpperCase();
}

export function validateUtrNumber(raw: string): string | null {
  const cleaned = sanitizeUtrNumber(raw);
  if (!cleaned) {
    return 'Please enter the UTR / UPI Transaction Reference Number.';
  }
  if (cleaned.length < 6) {
    return 'UTR / Reference Number must be at least 6 characters.';
  }
  if (cleaned.length > 30) {
    return 'UTR / Reference Number must not exceed 30 characters.';
  }
  if (!UTR_PATTERN.test(cleaned)) {
    return 'UTR / Reference Number may only contain letters, numbers, hyphens (-), and underscores (_).';
  }
  return null;
}

export function validatePaymentDate(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) {
    return 'Please select the payment date.';
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return 'Enter a valid payment date.';
  }
  const parsed = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return 'Enter a valid payment date.';
  }
  // Allow +1 day to handle timezone differences around midnight
  const tomorrowUtc = new Date();
  tomorrowUtc.setUTCDate(tomorrowUtc.getUTCDate() + 1);
  tomorrowUtc.setUTCHours(23, 59, 59, 999);
  if (parsed.getTime() > tomorrowUtc.getTime()) {
    return 'Payment date cannot be in the future.';
  }
  if (parsed.getUTCFullYear() < 2020) {
    return 'Please enter a valid recent payment date.';
  }
  return null;
}

export function validateScreenshotFile(
  file: { type: string; size: number; name?: string } | null,
): string | null {
  if (!file) {
    return 'Please upload your UPI payment screenshot (JPG, JPEG, PNG, or WEBP).';
  }
  const normalizedType = file.type.toLowerCase();
  const extMatch = file.name ? /\.(jpe?g|png|webp)$/i.test(file.name) : true;
  const typeAllowed = (PAYMENT_CONFIG.allowedScreenshotTypes as readonly string[]).includes(
    normalizedType,
  );
  if (!typeAllowed || !extMatch) {
    return 'Only JPG, JPEG, PNG, and WEBP screenshot images are accepted.';
  }
  if (file.size <= 0) {
    return 'The selected screenshot file appears to be empty.';
  }
  if (file.size > PAYMENT_CONFIG.maxScreenshotBytes) {
    return 'Payment screenshot must be 5 MB or smaller.';
  }
  return null;
}

/**
 * Builds the official standard UPI deep link URI for direct ₹100 payment to BFCTC.
 * Note: UPI URI uses fixed amount 100.00 INR and ravibadgujjarfic@ybl.
 */
export function buildUpiPaymentUri(applicationId?: string): string {
  const pa = PAYMENT_CONFIG.upiId;
  const pn = encodeURIComponent(PAYMENT_CONFIG.receiverName);
  const am = PAYMENT_CONFIG.registrationFeeInr.toFixed(2);
  const cu = PAYMENT_CONFIG.currency;
  const noteRaw = applicationId
    ? `${PAYMENT_CONFIG.defaultNote} ${applicationId}`
    : PAYMENT_CONFIG.defaultNote;
  const tn = encodeURIComponent(noteRaw);
  return `upi://pay?pa=${pa}&pn=${pn}&am=${am}&cu=${cu}&tn=${tn}`;
}

export function isIdCardUnlocked(status: PaymentStatus): boolean {
  return status === 'VERIFIED' || status === 'FREE_ADMIN';
}

export function formatInr(amount: number): string {
  return `₹${Number(amount || 0).toLocaleString('en-IN')}`;
}

export function getPaymentStatusMeta(status: PaymentStatus): {
  label: string;
  shortLabel: string;
  badgeClass: string;
  dotClass: string;
} {
  switch (status) {
    case 'VERIFIED':
      return {
        label: 'Verified',
        shortLabel: 'Verified',
        badgeClass: 'bg-emerald-50 text-emerald-700 border border-emerald-200',
        dotClass: 'bg-emerald-500',
      };
    case 'FREE_ADMIN':
      return {
        label: 'Free Admin',
        shortLabel: 'Free Admin',
        badgeClass: 'bg-sky-50 text-[#0b1f4d] border border-sky-200',
        dotClass: 'bg-[#0891b2]',
      };
    case 'PROOF_SUBMITTED':
    case 'VERIFICATION_PENDING':
      return {
        label: 'Pending Verification',
        shortLabel: 'Pending',
        badgeClass: 'bg-amber-50 text-amber-800 border border-amber-200',
        dotClass: 'bg-amber-500',
      };
    case 'REJECTED':
      return {
        label: 'Rejected',
        shortLabel: 'Rejected',
        badgeClass: 'bg-red-50 text-red-700 border border-red-200',
        dotClass: 'bg-red-500',
      };
    case 'UNPAID':
    default:
      return {
        label: 'Unpaid',
        shortLabel: 'Unpaid',
        badgeClass: 'bg-slate-100 text-slate-700 border border-slate-200',
        dotClass: 'bg-slate-400',
      };
  }
}

export function computePaymentStats(
  records: Pick<AdminPaymentRecord, 'paymentStatus' | 'paymentAmount' | 'createdByAdmin'>[],
): PaymentStats {
  let totalSubmissions = 0;
  let pendingVerification = 0;
  let verifiedCount = 0;
  let rejectedCount = 0;
  let unpaidCount = 0;
  let freeAdminCount = 0;
  let totalVerifiedCollection = 0;

  for (const r of records) {
    if (r.paymentStatus === 'FREE_ADMIN' || r.createdByAdmin) {
      freeAdminCount += 1;
      continue;
    }
    if (r.paymentStatus === 'UNPAID') {
      unpaidCount += 1;
      continue;
    }
    // Any student record that submitted proof counts as a submission
    totalSubmissions += 1;
    if (
      r.paymentStatus === 'PROOF_SUBMITTED' ||
      r.paymentStatus === 'VERIFICATION_PENDING'
    ) {
      pendingVerification += 1;
    } else if (r.paymentStatus === 'VERIFIED') {
      verifiedCount += 1;
      totalVerifiedCollection += Number(r.paymentAmount || 0);
    } else if (r.paymentStatus === 'REJECTED') {
      rejectedCount += 1;
    }
  }

  return {
    totalSubmissions,
    pendingVerification,
    verifiedCount,
    rejectedCount,
    unpaidCount,
    freeAdminCount,
    totalVerifiedCollection,
  };
}
