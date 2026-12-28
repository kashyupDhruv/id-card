import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  ExternalLink,
  IndianRupee,
  Loader2,
  Lock,
  Search,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { PAYMENT_CONFIG } from '../constants/institute';
import { parseFriendlyError } from '../lib/api';
import { lookupPaymentStatus, submitPaymentProof } from '../services/paymentService';
import type { AppRoute, PublicPaymentSummary } from '../types/student';
import {
  buildUpiPaymentUri,
  formatInr,
  getPaymentStatusMeta,
  sanitizeUtrNumber,
  validatePaymentDate,
  validateScreenshotFile,
  validateUtrNumber,
} from '../utils/payment';

interface PaymentPageProps {
  initialApplicationId?: string;
  initialSummary?: PublicPaymentSummary | null;
  onSummaryUpdated: (summary: PublicPaymentSummary) => void;
  onNavigate: (route: AppRoute) => void;
}

export function PaymentPage({
  initialApplicationId = '',
  initialSummary = null,
  onSummaryUpdated,
  onNavigate,
}: PaymentPageProps) {
  const [summary, setSummary] = useState<PublicPaymentSummary | null>(initialSummary);

  // Lookup state (for returning students visiting #/payment or refreshing)
  const [lookupAppId, setLookupAppId] = useState(initialApplicationId);
  const [lookupContact, setLookupContact] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);

  // QR code state
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrError, setQrError] = useState<string | null>(null);
  const [copiedField, setCopiedField] = useState<'upi' | 'app' | null>(null);

  // Proof submission state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [utrNumber, setUtrNumber] = useState('');
  const [paymentDate, setPaymentDate] = useState(todayStr);
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [screenshotPreviewUrl, setScreenshotPreviewUrl] = useState('');
  const [formErrors, setFormErrors] = useState<{
    utrNumber?: string | null;
    paymentDate?: string | null;
    screenshot?: string | null;
  }>({});
  const [submitBusy, setSubmitBusy] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);

  useEffect(() => {
    if (initialSummary) {
      setSummary(initialSummary);
    }
  }, [initialSummary]);

  useEffect(() => {
    if (initialApplicationId && !summary) {
      setLookupAppId(initialApplicationId);
    }
  }, [initialApplicationId, summary]);

  const upiUri = useMemo(
    () => buildUpiPaymentUri(summary?.applicationId),
    [summary?.applicationId],
  );

  // Generate dynamic crisp QR code PNG data URL for display & download
  useEffect(() => {
    if (!summary) return;
    if (summary.paymentStatus !== 'UNPAID' && summary.paymentStatus !== 'REJECTED') {
      return;
    }
    let cancelled = false;
    setQrError(null);
    QRCode.toDataURL(upiUri, {
      width: 360,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0b1f4d',
        light: '#FFFFFF',
      },
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setQrError('Unable to generate UPI QR code. Use the UPI ID directly.');
      });
    return () => {
      cancelled = true;
    };
  }, [summary, upiUri]);

  useEffect(() => {
    return () => {
      if (screenshotPreviewUrl) {
        URL.revokeObjectURL(screenshotPreviewUrl);
      }
    };
  }, [screenshotPreviewUrl]);

  async function handleCopy(text: string, field: 'upi' | 'app') {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(field);
      setTimeout(() => setCopiedField((prev) => (prev === field ? null : prev)), 2000);
    } catch {
      // Clipboard may be blocked in restricted contexts
    }
  }

  function handleDownloadQr() {
    if (!qrDataUrl || !summary) return;
    const anchor = document.createElement('a');
    anchor.href = qrDataUrl;
    anchor.download = `BFCTC-UPI-QR-${summary.applicationId}.png`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  }

  async function handleLookup(event: React.FormEvent) {
    event.preventDefault();
    setLookupError(null);
    if (!lookupAppId.trim() || !lookupContact.trim()) {
      setLookupError('Enter both your Application ID and registered Contact Number.');
      return;
    }
    setLookupBusy(true);
    try {
      const found = await lookupPaymentStatus({
        applicationId: lookupAppId.trim(),
        contactNumber: lookupContact.trim(),
      });
      setSummary(found);
      onSummaryUpdated(found);
      setUtrNumber('');
      setPaymentDate(todayStr);
      setSuccessNotice(null);
    } catch (error) {
      setLookupError(parseFriendlyError(error));
    } finally {
      setLookupBusy(false);
    }
  }

  function handleScreenshotChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    if (!file) return;
    const err = validateScreenshotFile(file);
    if (err) {
      setFormErrors((prev) => ({ ...prev, screenshot: err }));
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    if (screenshotPreviewUrl) URL.revokeObjectURL(screenshotPreviewUrl);
    setScreenshotFile(file);
    setScreenshotPreviewUrl(URL.createObjectURL(file));
    setFormErrors((prev) => ({ ...prev, screenshot: null }));
    setSubmitError(null);
  }

  function handleRemoveScreenshot() {
    if (screenshotPreviewUrl) URL.revokeObjectURL(screenshotPreviewUrl);
    setScreenshotFile(null);
    setScreenshotPreviewUrl('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  async function handleSubmitProof(event: React.FormEvent) {
    event.preventDefault();
    if (!summary) return;
    setSubmitError(null);
    setSuccessNotice(null);

    const nextErrors = {
      utrNumber: validateUtrNumber(utrNumber),
      paymentDate: validatePaymentDate(paymentDate),
      screenshot: validateScreenshotFile(screenshotFile),
    };
    setFormErrors(nextErrors);

    if (nextErrors.utrNumber || nextErrors.paymentDate || nextErrors.screenshot) {
      return;
    }

    setSubmitBusy(true);
    try {
      const result = await submitPaymentProof({
        applicationId: summary.applicationId,
        contactNumber: summary.contactNumber,
        paymentToken: summary.paymentToken,
        utrNumber: sanitizeUtrNumber(utrNumber),
        paymentDate,
        screenshotFile,
      });
      setSummary(result.paymentSummary);
      onSummaryUpdated(result.paymentSummary);
      setSuccessNotice(result.message);
      handleRemoveScreenshot();
      setUtrNumber('');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      setSubmitError(parseFriendlyError(error));
    } finally {
      setSubmitBusy(false);
    }
  }

  // --- View 1: Lookup Form (when no active application is loaded) ---
  if (!summary) {
    return (
      <div className="mx-auto max-w-lg flex-1 px-4 py-12 sm:px-6 sm:py-16">
        <button
          type="button"
          onClick={() => onNavigate({ page: 'register' })}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-[#0b1f4d]"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Registration
        </button>

        <div className="mt-5 rounded-2xl border border-slate-200 bg-white/95 p-6 shadow-sm backdrop-blur sm:p-8">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#0b1f4d] text-[#f5c842]">
            <IndianRupee className="h-6 w-6" aria-hidden="true" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold text-[#0b1f4d]">
            Pay Registration Fee / Check Status
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Enter your Application ID and registered contact number to pay the ₹100 registration
            fee, submit payment proof, check verification status, or resubmit after rejection.
          </p>

          {lookupError && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <p>{lookupError}</p>
            </div>
          )}

          <form onSubmit={handleLookup} className="mt-6 space-y-4">
            <div>
              <label htmlFor="lookup-app-id" className="block text-sm font-semibold text-[#0b1f4d]">
                Application ID
              </label>
              <input
                id="lookup-app-id"
                type="text"
                required
                value={lookupAppId}
                onChange={(e) => setLookupAppId(e.target.value)}
                placeholder="BFCTC-APP-2026-XXXXXX"
                className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm uppercase text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
              />
            </div>

            <div>
              <label htmlFor="lookup-contact" className="block text-sm font-semibold text-[#0b1f4d]">
                Registered Contact Number
              </label>
              <input
                id="lookup-contact"
                type="tel"
                required
                value={lookupContact}
                onChange={(e) => setLookupContact(e.target.value)}
                placeholder="XXXXXXXXXX"
                className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
              />
            </div>

            <button
              type="submit"
              disabled={lookupBusy}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[#0b1f4d] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#112d6e] disabled:opacity-60"
            >
              {lookupBusy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Search className="h-4 w-4" />
              )}
              Find My Registration
            </button>
          </form>
        </div>
      </div>
    );
  }

  const statusMeta = getPaymentStatusMeta(summary.paymentStatus);
  const canSubmitProof =
    summary.paymentStatus === 'UNPAID' || summary.paymentStatus === 'REJECTED';
  const isPendingReview =
    summary.paymentStatus === 'VERIFICATION_PENDING' ||
    summary.paymentStatus === 'PROOF_SUBMITTED';
  const isApproved =
    summary.paymentStatus === 'VERIFIED' || summary.paymentStatus === 'FREE_ADMIN';

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
      {/* Top Application Header */}
      <div className="rounded-2xl border border-[#0b1f4d]/15 bg-gradient-to-br from-[#0b1f4d] via-[#112d6e] to-[#0b1f4d] p-6 text-white shadow-lg sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="font-display text-xs font-semibold uppercase tracking-[0.14em] text-[#f5c842]">
              {PAYMENT_CONFIG.receiverName}
            </p>
            <h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight sm:text-3xl">
              {isPendingReview
                ? 'Payment Verification Pending'
                : isApproved
                  ? 'Payment Verified'
                  : summary.paymentStatus === 'REJECTED'
                    ? 'Resubmit Payment Proof'
                    : 'Complete Registration Payment'}
            </h1>
            <p className="mt-1.5 text-sm text-blue-100/90">
              Student: <strong className="text-white">{summary.studentName}</strong> · Roll No.:{' '}
              <span className="font-mono text-[#f5c842]">{summary.rollNumber}</span>
            </p>
          </div>

          <div className="flex flex-col items-start gap-2 sm:items-end">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold ${statusMeta.badgeClass}`}
            >
              <span className={`h-2 w-2 rounded-full ${statusMeta.dotClass}`} />
              {statusMeta.label}
            </span>
            <button
              type="button"
              onClick={() => void handleCopy(summary.applicationId, 'app')}
              className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-white/10 px-3 py-1.5 font-mono text-xs font-medium text-white backdrop-blur hover:bg-white/15"
            >
              <span>Ref: {summary.applicationId}</span>
              {copiedField === 'app' ? (
                <Check className="h-3.5 w-3.5 text-[#f5c842]" />
              ) : (
                <Copy className="h-3.5 w-3.5 text-blue-200" />
              )}
            </button>
          </div>
        </div>

        <dl className="mt-5 grid gap-3 border-t border-white/15 pt-4 text-xs sm:grid-cols-4">
          <div>
            <dt className="text-blue-200/80">Course</dt>
            <dd className="mt-0.5 font-medium text-white truncate" title={summary.course}>
              {summary.course}
            </dd>
          </div>
          <div>
            <dt className="text-blue-200/80">Father&apos;s Name</dt>
            <dd className="mt-0.5 font-medium text-white truncate">{summary.fatherName || '—'}</dd>
          </div>
          <div>
            <dt className="text-blue-200/80">Registration Fee</dt>
            <dd className="mt-0.5 font-mono text-sm font-bold text-[#f5c842] tabular-nums">
              {summary.paymentStatus === 'FREE_ADMIN'
                ? '₹0 (Free Admin)'
                : `${formatInr(summary.paymentAmount)} (Fixed)`}
            </dd>
          </div>
          <div>
            <dt className="text-blue-200/80">Payment Method</dt>
            <dd className="mt-0.5 font-medium text-white">Direct UPI (No Gateway)</dd>
          </div>
        </dl>
      </div>

      {/* Status Banners */}
      {summary.paymentStatus === 'REJECTED' && (
        <div
          role="alert"
          className="mt-6 flex items-start gap-3 rounded-xl border border-red-300 bg-red-50 px-5 py-4 text-sm text-red-900"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <div>
            <p className="font-bold">Previous Payment Proof Rejected</p>
            <p className="mt-1">
              <strong>Reason:</strong>{' '}
              {summary.rejectionReason || 'The administrator could not verify your previous proof.'}
            </p>
            <p className="mt-1 text-xs text-red-800">
              Please verify your transaction details and submit a corrected UTR number, payment
              date, and clear screenshot below.
            </p>
          </div>
        </div>
      )}

      {/* --- Pending Verification View --- */}
      {isPendingReview && (
        <div className="mt-8 mx-auto max-w-2xl rounded-2xl border border-amber-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="flex flex-col items-center text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-amber-700 ring-1 ring-amber-200">
              <Clock className="h-8 w-8" />
            </div>
            <h2 className="mt-4 font-display text-xl font-bold text-[#0b1f4d]">
              Awaiting Administrative Verification
            </h2>
            <p className="mt-2 max-w-lg text-sm text-slate-700">
              {successNotice ||
                'Your payment proof has been submitted successfully. Your ID card registration is awaiting administrative verification.'}
            </p>
          </div>

          <dl className="mt-6 grid gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-5 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium text-slate-500">Application ID</dt>
              <dd className="mt-0.5 font-mono font-semibold text-[#0b1f4d]">
                {summary.applicationId}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Payment Status</dt>
              <dd className="mt-0.5 font-semibold text-amber-800">
                PAYMENT_VERIFICATION_PENDING
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Submitted UTR Number</dt>
              <dd className="mt-0.5 font-mono font-semibold text-[#0891b2]">
                {summary.utrNumber || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Payment Date</dt>
              <dd className="mt-0.5 font-mono text-slate-900">{summary.paymentDate || '—'}</dd>
            </div>
          </dl>

          <div className="mt-5 flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#0b1f4d]" />
            <p>
              Your Student ID card remains locked until the institute administrator manually checks
              the bank/UPI transaction history and approves your payment. Save your Application ID (
              <strong className="font-mono text-[#0b1f4d]">{summary.applicationId}</strong>) to
              check status later.
            </p>
          </div>

          <div className="mt-6 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate({ page: 'home' })}
              className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Return Home
            </button>
            <button
              type="button"
              onClick={() => {
                setSummary(null);
                setSuccessNotice(null);
              }}
              className="rounded-lg bg-[#0b1f4d] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#112d6e]"
            >
              Check Another Application
            </button>
          </div>
        </div>
      )}

      {/* --- Verified / Free Admin View --- */}
      {isApproved && (
        <div className="mt-8 mx-auto max-w-2xl rounded-2xl border border-emerald-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="flex flex-col items-center text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <h2 className="mt-4 font-display text-xl font-bold text-[#0b1f4d]">
              {summary.paymentStatus === 'FREE_ADMIN'
                ? 'Admin-Approved Free ID Card'
                : 'Payment Verified Successfully'}
            </h2>
            <p className="mt-2 max-w-lg text-sm text-slate-600">
              {summary.paymentStatus === 'FREE_ADMIN'
                ? 'This ID card was issued directly by the administrator with no payment required.'
                : 'Your ₹100 registration payment has been manually verified by the institute administrator. Your Student ID card is unlocked for issuance.'}
            </p>
          </div>

          <dl className="mt-6 grid gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-5 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium text-slate-500">Application ID</dt>
              <dd className="mt-0.5 font-mono font-semibold text-[#0b1f4d]">
                {summary.applicationId}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Roll No.</dt>
              <dd className="mt-0.5 font-mono font-semibold text-[#0891b2]">
                {summary.rollNumber}
              </dd>
            </div>
            {summary.utrNumber && (
              <div>
                <dt className="text-xs font-medium text-slate-500">Verified UTR</dt>
                <dd className="mt-0.5 font-mono text-slate-900">{summary.utrNumber}</dd>
              </div>
            )}
            {summary.verifiedAt && (
              <div>
                <dt className="text-xs font-medium text-slate-500">Verified On</dt>
                <dd className="mt-0.5 text-slate-900">
                  {new Date(summary.verifiedAt).toLocaleString('en-IN', {
                    day: '2-digit',
                    month: 'short',
                    year: 'numeric',
                  })}
                </dd>
              </div>
            )}
          </dl>

          <p className="mt-5 text-center text-xs text-slate-500">
            Please collect your official printed CR80 Student ID card from the institute office.
          </p>
        </div>
      )}

      {/* --- Step 2 & Step 3: QR Payment + Proof Submission --- */}
      {canSubmitProof && (
        <div className="mt-8 grid items-start gap-8 lg:grid-cols-[0.95fr_1.05fr]">
          {/* Step 2: UPI QR Code Payment Panel */}
          <section className="rounded-2xl border border-slate-200 bg-white/95 p-6 shadow-sm backdrop-blur sm:p-7">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-4">
              <div>
                <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#0891b2]">
                  Step 2 of 3
                </p>
                <h2 className="mt-0.5 font-display text-lg font-bold text-[#0b1f4d]">
                  Scan &amp; Pay ₹100 via UPI
                </h2>
              </div>
              <div className="rounded-lg bg-amber-50 px-3 py-1.5 text-right border border-amber-200">
                <p className="text-[10px] font-semibold uppercase text-amber-800">Fixed Fee</p>
                <p className="font-mono text-base font-bold text-[#0b1f4d] tabular-nums">₹100.00</p>
              </div>
            </div>

            <div className="mt-5 flex flex-col items-center">
              <div className="rounded-2xl border-2 border-[#0b1f4d]/15 bg-white p-3.5 shadow-inner">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt={`UPI QR code to pay ₹100 to ${PAYMENT_CONFIG.receiverName}`}
                    className="h-56 w-56 object-contain sm:h-64 sm:w-64"
                  />
                ) : qrError ? (
                  <div className="flex h-56 w-56 items-center justify-center p-4 text-center text-xs text-red-700 sm:h-64 sm:w-64">
                    {qrError}
                  </div>
                ) : (
                  <div className="flex h-56 w-56 items-center justify-center sm:h-64 sm:w-64">
                    <Loader2 className="h-8 w-8 animate-spin text-[#0b1f4d]" />
                  </div>
                )}
              </div>

              <p className="mt-3 text-center text-xs text-slate-600">
                Scan with PhonePe, Google Pay, Paytm, BHIM, or any UPI app.
              </p>

              {/* UPI Details Box */}
              <div className="mt-5 w-full space-y-2.5 rounded-xl border border-slate-200 bg-slate-50/80 p-4 text-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500">Receiver Name</span>
                  <span className="text-right font-semibold text-[#0b1f4d]">
                    {PAYMENT_CONFIG.receiverName}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-2.5">
                  <span className="text-xs font-medium text-slate-500">UPI ID</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-[#0b1f4d]">
                      {PAYMENT_CONFIG.upiId}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopy(PAYMENT_CONFIG.upiId, 'upi')}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-[#0b1f4d] hover:bg-slate-100"
                    >
                      {copiedField === 'upi' ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-600" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" />
                          Copy
                        </>
                      )}
                    </button>
                  </div>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-2.5">
                  <span className="text-xs font-medium text-slate-500">Amount</span>
                  <span className="font-mono text-sm font-bold text-emerald-700 tabular-nums">
                    ₹100.00 INR
                  </span>
                </div>
              </div>

              <div className="mt-4 grid w-full gap-2.5 sm:grid-cols-2">
                <a
                  href={upiUri}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-[#0b1f4d] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#112d6e]"
                >
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  Open UPI App
                </a>
                <button
                  type="button"
                  onClick={handleDownloadQr}
                  disabled={!qrDataUrl}
                  className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg border border-[#0b1f4d] bg-white px-4 py-2.5 text-sm font-semibold text-[#0b1f4d] transition-colors hover:bg-slate-50 disabled:opacity-50"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Download QR
                </button>
              </div>

              <div className="mt-4 flex w-full items-start gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900">
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <p>
                  This QR code only requests payment. Never enter your UPI PIN or OTP on any
                  website. Actual verification is performed manually by the BFCTC administrator.
                </p>
              </div>
            </div>
          </section>

          {/* Step 3: Payment Proof Submission Form */}
          <section className="rounded-2xl border border-slate-200 bg-white/95 p-6 shadow-sm backdrop-blur sm:p-7">
            <div className="border-b border-slate-200 pb-4">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#0891b2]">
                Step 3 of 3
              </p>
              <h2 className="mt-0.5 font-display text-lg font-bold text-[#0b1f4d]">
                Submit Payment Proof
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                After paying ₹100 via UPI, enter the exact transaction details below so the admin
                can verify your payment.
              </p>
            </div>

            {submitError && (
              <div
                role="alert"
                className="mt-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
                <p>{submitError}</p>
              </div>
            )}

            <form onSubmit={handleSubmitProof} noValidate className="mt-5 space-y-5">
              {/* UTR Number */}
              <div>
                <label
                  htmlFor="payment-utr"
                  className="block text-sm font-semibold text-[#0b1f4d]"
                >
                  1. UTR / UPI Transaction Reference Number <span className="text-red-600">*</span>
                </label>
                <input
                  id="payment-utr"
                  type="text"
                  required
                  maxLength={30}
                  value={utrNumber}
                  onChange={(e) => {
                    setUtrNumber(e.target.value);
                    if (formErrors.utrNumber) {
                      setFormErrors((prev) => ({ ...prev, utrNumber: null }));
                    }
                    if (submitError) setSubmitError(null);
                  }}
                  placeholder="e.g. 423155678901"
                  aria-invalid={Boolean(formErrors.utrNumber)}
                  className={`mt-2 block min-h-[44px] w-full rounded-lg border px-3.5 py-2.5 font-mono text-sm uppercase text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2] ${
                    formErrors.utrNumber ? 'border-red-400' : 'border-slate-300'
                  }`}
                />
                {formErrors.utrNumber ? (
                  <p className="mt-1.5 text-xs font-medium text-red-600">{formErrors.utrNumber}</p>
                ) : (
                  <p className="mt-1.5 text-xs text-slate-500">
                    Copy the 12-digit UTR / Ref ID from your UPI payment receipt. Duplicate UTR
                    numbers are rejected.
                  </p>
                )}
              </div>

              {/* Payment Date */}
              <div>
                <label
                  htmlFor="payment-date"
                  className="block text-sm font-semibold text-[#0b1f4d]"
                >
                  2. Payment Date <span className="text-red-600">*</span>
                </label>
                <input
                  id="payment-date"
                  type="date"
                  required
                  max={todayStr}
                  value={paymentDate}
                  onChange={(e) => {
                    setPaymentDate(e.target.value);
                    if (formErrors.paymentDate) {
                      setFormErrors((prev) => ({ ...prev, paymentDate: null }));
                    }
                  }}
                  aria-invalid={Boolean(formErrors.paymentDate)}
                  className={`mt-2 block min-h-[44px] w-full rounded-lg border px-3.5 py-2.5 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2] ${
                    formErrors.paymentDate ? 'border-red-400' : 'border-slate-300'
                  }`}
                />
                {formErrors.paymentDate && (
                  <p className="mt-1.5 text-xs font-medium text-red-600">
                    {formErrors.paymentDate}
                  </p>
                )}
              </div>

              {/* Payment Screenshot */}
              <div>
                <label
                  htmlFor="payment-screenshot"
                  className="block text-sm font-semibold text-[#0b1f4d]"
                >
                  3. Payment Screenshot <span className="text-red-600">*</span>
                </label>

                <div className="mt-2 flex flex-col gap-3 sm:flex-row sm:items-start">
                  <div className="relative flex h-36 w-28 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                    {screenshotPreviewUrl ? (
                      <>
                        <img
                          src={screenshotPreviewUrl}
                          alt="Payment screenshot preview"
                          className="h-full w-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={handleRemoveScreenshot}
                          aria-label="Remove payment screenshot"
                          className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900/75 text-white hover:bg-slate-900"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </>
                    ) : (
                      <span className="px-2 text-center text-[11px] text-slate-400">
                        Screenshot preview
                      </span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <input
                      ref={fileInputRef}
                      id="payment-screenshot"
                      type="file"
                      accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                      onChange={handleScreenshotChange}
                      className="sr-only"
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-dashed px-4 py-2.5 text-sm font-medium transition-colors ${
                        formErrors.screenshot
                          ? 'border-red-400 bg-red-50/40 text-red-700'
                          : 'border-slate-300 bg-slate-50 text-[#0b1f4d] hover:border-[#0891b2] hover:bg-[#f0f9ff]/50'
                      }`}
                    >
                      <Upload className="h-4 w-4 shrink-0" />
                      {screenshotFile ? 'Replace Screenshot' : 'Upload Screenshot'}
                    </button>
                    <p className="mt-1.5 text-xs text-slate-500">
                      Accepted: JPG, JPEG, PNG, WEBP · Max 5 MB. Ensure the UTR number and ₹100
                      amount are clearly visible.
                    </p>
                    {screenshotFile && (
                      <p className="mt-1 truncate text-xs font-medium text-slate-700">
                        {screenshotFile.name} ({Math.round(screenshotFile.size / 1024)} KB)
                      </p>
                    )}
                  </div>
                </div>

                {formErrors.screenshot && (
                  <p className="mt-1.5 text-xs font-medium text-red-600">{formErrors.screenshot}</p>
                )}
              </div>

              <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-4 py-3 text-xs text-slate-600">
                <p className="font-semibold text-[#0b1f4d]">Application Reference Reminder</p>
                <p className="mt-0.5">
                  Save your Application ID{' '}
                  <strong className="font-mono text-[#0891b2]">{summary.applicationId}</strong>.
                  Your ID card remains locked until manual administrator verification is complete.
                </p>
              </div>

              <button
                type="submit"
                disabled={submitBusy}
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#0b1f4d] px-6 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#112d6e] disabled:opacity-70"
              >
                {submitBusy ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Submitting Payment Proof...
                  </>
                ) : summary.paymentStatus === 'REJECTED' ? (
                  'Resubmit Payment Proof'
                ) : (
                  'Submit Payment Proof'
                )}
              </button>
            </form>
          </section>
        </div>
      )}
    </div>
  );
}
