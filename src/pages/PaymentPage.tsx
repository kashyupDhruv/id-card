import { useEffect, useMemo, useRef, useState } from 'react';
import QRCode from 'qrcode';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Copy,
  Download,
  ExternalLink,
  Hash,
  IndianRupee,
  Loader2,
  Lock,
  Phone,
  Search,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { PAYMENT_CONFIG } from '../constants/institute';
import { parseFriendlyError } from '../lib/api';
import {
  lookupPaymentByContactNumber,
  lookupPaymentByRollNumber,
  lookupPaymentByToken,
  submitPaymentProof,
} from '../services/paymentService';
import type {
  AppRoute,
  MaskedPaymentRecordSummary,
  PaymentLookupMethod,
  PublicPaymentSummary,
} from '../types/student';
import {
  buildUpiPaymentUri,
  formatInr,
  getPaymentStatusMeta,
  getStudentFacingPaymentStatusLabel,
  maskContactNumber,
  maskStudentName,
  maskUtrNumber,
  normalizeContactForLookup,
  normalizeRollForLookup,
  sanitizeUtrNumber,
  validatePaymentDate,
  validateScreenshotFile,
  validateUtrNumber,
} from '../utils/payment';

interface PaymentPageProps {
  initialSummary?: PublicPaymentSummary | null;
  onSummaryUpdated?: (summary: PublicPaymentSummary | null) => void;
  onNavigate: (route: AppRoute) => void;
}

function toMaskedRecord(summary: PublicPaymentSummary): MaskedPaymentRecordSummary {
  return {
    lookupToken: '',
    maskedName: maskStudentName(summary.studentName),
    maskedFatherName: summary.fatherName ? maskStudentName(summary.fatherName) : '—',
    maskedContact: maskContactNumber(summary.contactNumber),
    rollNumber: summary.rollNumber,
    course: summary.course,
    registrationStatus: 'active',
    paymentStatus: summary.paymentStatus,
    paymentAmount: summary.paymentAmount,
    paymentMethod: summary.paymentMethod,
    upiId: summary.upiId,
    receiverName: summary.receiverName,
    maskedUtrNumber: maskUtrNumber(summary.utrNumber),
    paymentDate: summary.paymentDate,
    rejectionReason: summary.rejectionReason,
    hasScreenshot: summary.hasScreenshot,
    submittedAt: summary.submittedAt,
    verifiedAt: summary.verifiedAt,
    createdAt: summary.createdAt,
  };
}

function getStatusBannerClasses(status: MaskedPaymentRecordSummary['paymentStatus']): string {
  switch (status) {
    case 'VERIFIED':
      return 'bg-emerald-50 text-emerald-800 border border-emerald-200';
    case 'FREE_ADMIN':
      return 'bg-sky-50 text-[#0b1f4d] border border-sky-200';
    case 'PROOF_SUBMITTED':
    case 'VERIFICATION_PENDING':
      return 'bg-amber-50 text-amber-900 border border-amber-200';
    case 'REJECTED':
      return 'bg-red-50 text-red-800 border border-red-200';
    case 'UNPAID':
    default:
      return 'bg-slate-100 text-slate-800 border border-slate-200';
  }
}

export function PaymentPage({
  initialSummary = null,
  onSummaryUpdated,
  onNavigate,
}: PaymentPageProps) {
  // Active record (never exposes Application ID or database ID)
  const [selectedRecord, setSelectedRecord] = useState<MaskedPaymentRecordSummary | null>(() =>
    initialSummary ? toMaskedRecord(initialSummary) : null,
  );
  // Kept only in memory when redirected directly from RegistrationPage
  const [directRegistrationAuth, setDirectRegistrationAuth] = useState<PublicPaymentSummary | null>(
    initialSummary,
  );

  // Lookup state (Roll Number or Registered Contact Number only — NO Application ID)
  const [lookupMethod, setLookupMethod] = useState<PaymentLookupMethod>('rollNumber');
  const [rollInput, setRollInput] = useState('');
  const [contactInput, setContactInput] = useState('');
  const [lookupBusy, setLookupBusy] = useState(false);
  const [selectingToken, setSelectingToken] = useState<string | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [matchList, setMatchList] = useState<MaskedPaymentRecordSummary[]>([]);

  // QR code state
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrError, setQrError] = useState<string | null>(null);
  const [copiedUpi, setCopiedUpi] = useState(false);

  // Proof submission state
  const matchListRef = useRef<HTMLElement>(null);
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
      setDirectRegistrationAuth(initialSummary);
      setSelectedRecord(toMaskedRecord(initialSummary));
      setMatchList([]);
    }
  }, [initialSummary]);

  const upiUri = useMemo(
    () => buildUpiPaymentUri(selectedRecord?.rollNumber ? `Roll ${selectedRecord.rollNumber}` : undefined),
    [selectedRecord?.rollNumber],
  );

  // Generate dynamic crisp ₹100 UPI QR code PNG data URL when payment is pending or rejected
  useEffect(() => {
    if (!selectedRecord) return;
    if (selectedRecord.paymentStatus !== 'UNPAID' && selectedRecord.paymentStatus !== 'REJECTED') {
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
  }, [selectedRecord, upiUri]);

  useEffect(() => {
    return () => {
      if (screenshotPreviewUrl) {
        URL.revokeObjectURL(screenshotPreviewUrl);
      }
    };
  }, [screenshotPreviewUrl]);

  function resetToSearch() {
    setSelectedRecord(null);
    setDirectRegistrationAuth(null);
    setMatchList([]);
    setLookupError(null);
    setSuccessNotice(null);
    setSubmitError(null);
    setFormErrors({});
    setUtrNumber('');
    setPaymentDate(todayStr);
    handleRemoveScreenshot();
    onSummaryUpdated?.(null);
  }

  async function handleCopyUpi() {
    try {
      await navigator.clipboard.writeText(PAYMENT_CONFIG.upiId);
      setCopiedUpi(true);
      setTimeout(() => setCopiedUpi(false), 2000);
    } catch {
      // Clipboard may be blocked in restricted contexts
    }
  }

  function handleDownloadQr() {
    if (!qrDataUrl || !selectedRecord) return;
    const safeRoll = selectedRecord.rollNumber.replace(/[^A-Za-z0-9_-]/g, '_') || 'BFCTC';
    const anchor = document.createElement('a');
    anchor.href = qrDataUrl;
    anchor.download = `BFCTC-UPI-QR-${safeRoll}.png`;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
  }

  async function handleLookup(event: React.FormEvent) {
    event.preventDefault();
    setLookupError(null);
    setSuccessNotice(null);
    setMatchList([]);

    if (lookupMethod === 'rollNumber') {
      const normalizedRoll = normalizeRollForLookup(rollInput);
      if (!normalizedRoll) {
        setLookupError('Please enter your registered Roll Number.');
        return;
      }
    } else {
      const normalizedContact = normalizeContactForLookup(contactInput);
      if (!normalizedContact) {
        setLookupError('Please enter a valid 10-digit registered Contact Number.');
        return;
      }
    }

    setLookupBusy(true);
    try {
      const response =
        lookupMethod === 'rollNumber'
          ? await lookupPaymentByRollNumber(rollInput)
          : await lookupPaymentByContactNumber(contactInput);

      setDirectRegistrationAuth(null);
      if (response.records.length === 1) {
        setSelectedRecord(response.records[0]);
        setMatchList([]);
      } else {
        setMatchList(response.records);
        requestAnimationFrame(() => {
          matchListRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        });
      }
      setUtrNumber('');
      setPaymentDate(todayStr);
    } catch (error) {
      setLookupError(parseFriendlyError(error));
    } finally {
      setLookupBusy(false);
    }
  }

  async function handleSelectRecord(record: MaskedPaymentRecordSummary) {
    setLookupError(null);
    setSelectingToken(record.lookupToken);
    try {
      // Re-verify on the backend using the opaque lookup token so status is always fresh
      const fresh = await lookupPaymentByToken(record.lookupToken);
      setDirectRegistrationAuth(null);
      setSelectedRecord(fresh);
      setUtrNumber('');
      setPaymentDate(todayStr);
      setSubmitError(null);
      setSuccessNotice(null);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (error) {
      setLookupError(parseFriendlyError(error));
    } finally {
      setSelectingToken(null);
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
    if (!selectedRecord) return;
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
      const result = selectedRecord.lookupToken
        ? await submitPaymentProof({
            lookupToken: selectedRecord.lookupToken,
            utrNumber: sanitizeUtrNumber(utrNumber),
            paymentDate,
            screenshotFile,
          })
        : await submitPaymentProof({
            applicationId: directRegistrationAuth?.applicationId,
            contactNumber: directRegistrationAuth?.contactNumber,
            paymentToken: directRegistrationAuth?.paymentToken,
            utrNumber: sanitizeUtrNumber(utrNumber),
            paymentDate,
            screenshotFile,
          });

      setSelectedRecord(result.paymentRecord);
      if (result.paymentSummary) {
        setDirectRegistrationAuth(result.paymentSummary);
        onSummaryUpdated?.(result.paymentSummary);
      }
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

  // --- View 1: Lookup Form & Multi-Match Masked List ---
  if (!selectedRecord) {
    return (
      <div className="mx-auto w-full max-w-2xl flex-1 px-4 py-10 sm:px-6 sm:py-14">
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
          <h1 className="mt-4 font-display text-2xl font-bold text-[#0b1f4d] sm:text-3xl">
            Check Registration &amp; Payment Status
          </h1>
          <p className="mt-2 text-sm text-slate-600">
            Search using your registered <strong className="text-[#0b1f4d]">Roll Number</strong> or{' '}
            <strong className="text-[#0b1f4d]">Registered Contact Number</strong> to view your
            registration status, pay the ₹100 UPI fee, submit payment proof, or resubmit after
            rejection.
          </p>

          {/* Method Switcher Tabs */}
          <div
            role="tablist"
            aria-label="Lookup method"
            className="mt-6 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-100 p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={lookupMethod === 'rollNumber'}
              onClick={() => {
                setLookupMethod('rollNumber');
                setLookupError(null);
                setMatchList([]);
              }}
              className={`flex min-h-[42px] items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-all sm:text-sm ${
                lookupMethod === 'rollNumber'
                  ? 'bg-[#0b1f4d] text-white shadow-sm'
                  : 'text-slate-700 hover:text-[#0b1f4d]'
              }`}
            >
              <Hash className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Roll Number</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={lookupMethod === 'contactNumber'}
              onClick={() => {
                setLookupMethod('contactNumber');
                setLookupError(null);
                setMatchList([]);
              }}
              className={`flex min-h-[42px] items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs font-semibold transition-all sm:text-sm ${
                lookupMethod === 'contactNumber'
                  ? 'bg-[#0b1f4d] text-white shadow-sm'
                  : 'text-slate-700 hover:text-[#0b1f4d]'
              }`}
            >
              <Phone className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Contact Number</span>
            </button>
          </div>

          {lookupError && (
            <div
              role="alert"
              className="mt-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <p>{lookupError}</p>
            </div>
          )}

          <form onSubmit={handleLookup} noValidate className="mt-5 space-y-4">
            {lookupMethod === 'rollNumber' ? (
              <div>
                <label htmlFor="lookup-roll-number" className="block text-sm font-semibold text-[#0b1f4d]">
                  Registered Roll Number
                </label>
                <input
                  id="lookup-roll-number"
                  type="text"
                  required
                  value={rollInput}
                  onChange={(e) => {
                    setRollInput(e.target.value);
                    if (lookupError) setLookupError(null);
                  }}
                  placeholder="e.g. DC-395 or BC-441"
                  className="mt-1.5 block min-h-[46px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm uppercase text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
                />
                <p className="mt-1.5 text-xs text-slate-500">
                  Spaces and letter case do not matter when searching.
                </p>
              </div>
            ) : (
              <div>
                <label htmlFor="lookup-contact-number" className="block text-sm font-semibold text-[#0b1f4d]">
                  Registered Contact Number
                </label>
                <input
                  id="lookup-contact-number"
                  type="tel"
                  required
                  value={contactInput}
                  onChange={(e) => {
                    setContactInput(e.target.value);
                    if (lookupError) setLookupError(null);
                  }}
                  placeholder="10-digit mobile number"
                  className="mt-1.5 block min-h-[46px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 font-mono text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
                />
                <p className="mt-1.5 text-xs text-slate-500">
                  Works with 10-digit numbers or numbers saved with +91 / 0 prefix.
                </p>
              </div>
            )}

            <button
              type="submit"
              disabled={lookupBusy}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-lg bg-[#0b1f4d] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#112d6e] disabled:opacity-60"
            >
              {lookupBusy ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Checking Status...
                </>
              ) : (
                <>
                  <Search className="h-4 w-4" />
                  Check Status
                </>
              )}
            </button>
          </form>

          {/* Privacy note */}
          <div className="mt-5 flex items-start gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-[#0891b2]" />
            <p>
              For student privacy, personal details are masked in lookup results and payment
              screenshots are accessible only to authorized institute administrators.
            </p>
          </div>
        </div>

        {/* Multi-Match Selection List (Contact Number with multiple students) */}
        {matchList.length > 1 && (
          <section
            ref={matchListRef}
            className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm sm:p-6"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <h2 className="font-display text-lg font-bold text-[#0b1f4d]">
                  Select Your Registration
                </h2>
                <p className="mt-0.5 text-xs text-slate-600">
                  {matchList.length} matching registrations found. Details are masked for privacy.
                </p>
              </div>
            </div>

            <div className="mt-4 space-y-3">
              {matchList.map((record) => {
                const statusLabel = getStudentFacingPaymentStatusLabel(record.paymentStatus);
                const statusMeta = getPaymentStatusMeta(record.paymentStatus);
                const isSelecting = selectingToken === record.lookupToken;
                return (
                  <button
                    key={record.lookupToken}
                    type="button"
                    disabled={Boolean(selectingToken)}
                    onClick={() => void handleSelectRecord(record)}
                    className="flex w-full items-center justify-between gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-left transition-colors hover:border-[#0891b2] hover:bg-[#f0f9ff]/60 disabled:opacity-60"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-sm font-bold text-[#0b1f4d]">
                          {record.maskedName}
                        </span>
                        <span className="rounded bg-white px-2 py-0.5 font-mono text-xs font-semibold text-[#0891b2] ring-1 ring-slate-200">
                          Roll: {record.rollNumber}
                        </span>
                      </div>
                      <p className="truncate text-xs text-slate-600">
                        Course: <span className="font-medium text-slate-800">{record.course}</span>
                      </p>
                      <p className="text-xs text-slate-500">
                        Father&apos;s Name: {record.maskedFatherName} · Contact: {record.maskedContact}
                      </p>
                      <div className="pt-1">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-bold ${statusMeta.badgeClass}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${statusMeta.dotClass}`} />
                          {statusLabel}
                        </span>
                      </div>
                    </div>
                    <div className="shrink-0 text-[#0b1f4d]">
                      {isSelecting ? (
                        <Loader2 className="h-5 w-5 animate-spin" />
                      ) : (
                        <ChevronRight className="h-5 w-5" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
    );
  }

  // --- View 2: Selected Registration & Payment Status Detail ---
  const statusLabel = getStudentFacingPaymentStatusLabel(selectedRecord.paymentStatus);
  const statusMeta = getPaymentStatusMeta(selectedRecord.paymentStatus);
  const canSubmitProof =
    selectedRecord.paymentStatus === 'UNPAID' || selectedRecord.paymentStatus === 'REJECTED';
  const isPendingReview =
    selectedRecord.paymentStatus === 'VERIFICATION_PENDING' ||
    selectedRecord.paymentStatus === 'PROOF_SUBMITTED';
  const isVerified = selectedRecord.paymentStatus === 'VERIFIED';
  const isFreeAdmin = selectedRecord.paymentStatus === 'FREE_ADMIN';

  return (
    <div className="mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 sm:py-12 lg:px-8">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={resetToSearch}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-[#0b1f4d]"
        >
          <ArrowLeft className="h-4 w-4" />
          Check Another Registration
        </button>
      </div>

      {/* Top Status Header — strictly masked PII, zero Application ID or DB ID */}
      <div className="rounded-2xl border border-[#0b1f4d]/15 bg-gradient-to-br from-[#0b1f4d] via-[#112d6e] to-[#0b1f4d] p-6 text-white shadow-lg sm:p-7">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <p className="font-display text-xs font-semibold uppercase tracking-[0.14em] text-[#f5c842]">
              {PAYMENT_CONFIG.receiverName}
            </p>
            <h1 className="mt-1.5 font-display text-2xl font-bold tracking-normal sm:text-3xl">
              {statusLabel}
            </h1>
            <p className="mt-1.5 text-sm text-blue-100/90">
              Student: <strong className="text-white">{selectedRecord.maskedName}</strong> · Roll
              No.: <span className="font-mono text-[#f5c842]">{selectedRecord.rollNumber}</span>
            </p>
          </div>

          <div className="flex flex-col items-start gap-2 sm:items-end">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold ${getStatusBannerClasses(selectedRecord.paymentStatus)}`}
            >
              <span className={`h-2 w-2 rounded-full ${statusMeta.dotClass}`} />
              {statusLabel}
            </span>
            <span className="rounded-lg border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium text-blue-100">
              Registration:{' '}
              <strong className="text-white">
                {selectedRecord.registrationStatus === 'active' ? 'Active' : 'Disabled'}
              </strong>
            </span>
          </div>
        </div>

        <dl className="mt-5 grid gap-3 border-t border-white/15 pt-4 text-xs sm:grid-cols-4">
          <div>
            <dt className="text-blue-200/80">Course</dt>
            <dd className="mt-0.5 truncate font-medium text-white" title={selectedRecord.course}>
              {selectedRecord.course}
            </dd>
          </div>
          <div>
            <dt className="text-blue-200/80">Father&apos;s Name</dt>
            <dd className="mt-0.5 truncate font-medium text-white">
              {selectedRecord.maskedFatherName}
            </dd>
          </div>
          <div>
            <dt className="text-blue-200/80">Registered Contact</dt>
            <dd className="mt-0.5 font-mono font-medium text-white">
              {selectedRecord.maskedContact}
            </dd>
          </div>
          <div>
            <dt className="text-blue-200/80">Registration Fee</dt>
            <dd className="mt-0.5 font-mono text-sm font-bold text-[#f5c842] tabular-nums">
              {isFreeAdmin
                ? '₹0 (No Payment Required)'
                : `${formatInr(selectedRecord.paymentAmount)} (Fixed)`}
            </dd>
          </div>
        </dl>
      </div>

      {/* Rejection Notice */}
      {selectedRecord.paymentStatus === 'REJECTED' && (
        <div
          role="alert"
          className="mt-6 flex items-start gap-3 rounded-xl border border-red-300 bg-red-50 px-5 py-4 text-sm text-red-900"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <div>
            <p className="font-bold">PAYMENT REJECTED</p>
            <p className="mt-1">
              <strong>Admin Rejection Reason:</strong>{' '}
              {selectedRecord.rejectionReason ||
                'The administrator could not verify your previous payment proof.'}
            </p>
            <p className="mt-1 text-xs text-red-800">
              Please verify your UPI transaction and submit a corrected UTR number, payment date,
              and clear payment screenshot below.
            </p>
          </div>
        </div>
      )}

      {/* --- Verification Pending View --- */}
      {isPendingReview && (
        <div className="mx-auto mt-8 max-w-2xl rounded-2xl border border-amber-200 bg-white p-6 shadow-sm sm:p-8">
          <div className="flex flex-col items-center text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-amber-700 ring-1 ring-amber-200">
              <Clock className="h-8 w-8" />
            </div>
            <h2 className="mt-4 font-display text-xl font-bold text-[#0b1f4d]">
              PAYMENT VERIFICATION PENDING
            </h2>
            <p className="mt-2 max-w-lg text-sm text-slate-700">
              {successNotice ||
                'Your payment proof has been received and is awaiting manual verification by the BFCTC administrator.'}
            </p>
          </div>

          <dl className="mt-6 grid gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-5 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium text-slate-500">Roll Number</dt>
              <dd className="mt-0.5 font-mono font-semibold text-[#0b1f4d]">
                {selectedRecord.rollNumber}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Payment Status</dt>
              <dd className="mt-0.5 font-bold text-amber-800">PAYMENT VERIFICATION PENDING</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Submitted UTR (Masked)</dt>
              <dd className="mt-0.5 font-mono font-semibold text-[#0891b2]">
                {selectedRecord.maskedUtrNumber || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Payment Date</dt>
              <dd className="mt-0.5 font-mono text-slate-900">
                {selectedRecord.paymentDate || '—'}
              </dd>
            </div>
          </dl>

          <div className="mt-5 flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-[#0b1f4d]" />
            <p>
              Your Student ID card remains locked until the administrator manually verifies the UPI
              transaction. Check back anytime using your Roll Number (
              <strong className="font-mono text-[#0b1f4d]">{selectedRecord.rollNumber}</strong>) or
              registered Contact Number.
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
              onClick={resetToSearch}
              className="rounded-lg bg-[#0b1f4d] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#112d6e]"
            >
              Check Another Registration
            </button>
          </div>
        </div>
      )}

      {/* --- Verified / Free Admin View --- */}
      {(isVerified || isFreeAdmin) && (
        <div
          className={`mx-auto mt-8 max-w-2xl rounded-2xl border bg-white p-6 shadow-sm sm:p-8 ${
            isFreeAdmin ? 'border-sky-200' : 'border-emerald-200'
          }`}
        >
          <div className="flex flex-col items-center text-center">
            <div
              className={`flex h-14 w-14 items-center justify-center rounded-full ring-1 ${
                isFreeAdmin
                  ? 'bg-sky-50 text-[#0b1f4d] ring-sky-200'
                  : 'bg-emerald-50 text-emerald-700 ring-emerald-200'
              }`}
            >
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <h2 className="mt-4 font-display text-xl font-bold text-[#0b1f4d]">
              {isFreeAdmin ? 'FREE ADMIN REGISTRATION' : 'PAYMENT VERIFIED'}
            </h2>
            <p className="mt-2 max-w-lg text-sm text-slate-600">
              {isFreeAdmin
                ? 'This registration was approved directly by the institute administrator. No payment is required.'
                : 'Your ₹100 registration payment has been successfully verified by the institute administrator. Your Student ID card is approved and unlocked for issuance.'}
            </p>
          </div>

          <dl className="mt-6 grid gap-4 rounded-xl border border-slate-200 bg-slate-50/70 p-5 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium text-slate-500">Roll Number</dt>
              <dd className="mt-0.5 font-mono font-semibold text-[#0b1f4d]">
                {selectedRecord.rollNumber}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Payment Status</dt>
              <dd
                className={`mt-0.5 font-bold ${isFreeAdmin ? 'text-[#0b1f4d]' : 'text-emerald-700'}`}
              >
                {statusLabel}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Course</dt>
              <dd className="mt-0.5 font-medium text-slate-900">{selectedRecord.course}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Registration Status</dt>
              <dd className="mt-0.5 font-semibold text-slate-900">
                {selectedRecord.registrationStatus === 'active' ? 'Active' : 'Disabled'}
              </dd>
            </div>
            {isVerified && selectedRecord.maskedUtrNumber && (
              <div>
                <dt className="text-xs font-medium text-slate-500">Verified UTR (Masked)</dt>
                <dd className="mt-0.5 font-mono text-slate-900">
                  {selectedRecord.maskedUtrNumber}
                </dd>
              </div>
            )}
            {isVerified && selectedRecord.verifiedAt && (
              <div>
                <dt className="text-xs font-medium text-slate-500">Verified On</dt>
                <dd className="mt-0.5 text-slate-900">
                  {new Date(selectedRecord.verifiedAt).toLocaleString('en-IN', {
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
              onClick={resetToSearch}
              className="rounded-lg bg-[#0b1f4d] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#112d6e]"
            >
              Check Another Registration
            </button>
          </div>
        </div>
      )}

      {/* --- Pending / Rejected: UPI QR Payment + Proof Submission --- */}
      {canSubmitProof && (
        <div className="mt-8 grid items-start gap-8 lg:grid-cols-[0.95fr_1.05fr]">
          {/* UPI QR Code Payment Panel */}
          <section className="rounded-2xl border border-slate-200 bg-white/95 p-6 shadow-sm backdrop-blur sm:p-7">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-4">
              <div>
                <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#0891b2]">
                  Direct UPI Payment
                </p>
                <h2 className="mt-0.5 font-display text-lg font-bold text-[#0b1f4d]">
                  Scan &amp; Pay ₹100 via UPI
                </h2>
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-right">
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
                  <span className="text-xs font-medium text-slate-500">Receiver</span>
                  <span className="text-right font-semibold text-[#0b1f4d]">
                    {PAYMENT_CONFIG.receiverName}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 border-t border-slate-200 pt-2.5">
                  <span className="text-xs font-medium text-slate-500">Official UPI ID</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-[#0b1f4d]">
                      {PAYMENT_CONFIG.upiId}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleCopyUpi()}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-[#0b1f4d] hover:bg-slate-100"
                    >
                      {copiedUpi ? (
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
                  website. Verification is performed manually by the BFCTC administrator.
                </p>
              </div>
            </div>
          </section>

          {/* Payment Proof Submission Form */}
          <section className="rounded-2xl border border-slate-200 bg-white/95 p-6 shadow-sm backdrop-blur sm:p-7">
            <div className="border-b border-slate-200 pb-4">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#0891b2]">
                {selectedRecord.paymentStatus === 'REJECTED'
                  ? 'Resubmit Corrected Proof'
                  : 'Payment Confirmation'}
              </p>
              <h2 className="mt-0.5 font-display text-lg font-bold text-[#0b1f4d]">
                Submit Payment Proof
              </h2>
              <p className="mt-1 text-xs text-slate-600">
                After paying ₹100 via UPI, enter the exact transaction details below so the admin
                can manually verify your payment.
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
                <p className="font-semibold text-[#0b1f4d]">Verification Reminder</p>
                <p className="mt-0.5">
                  You can re-check your payment status anytime using your Roll Number (
                  <strong className="font-mono text-[#0891b2]">{selectedRecord.rollNumber}</strong>)
                  or registered Contact Number. Your ID card remains locked until administrator
                  approval.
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
                ) : selectedRecord.paymentStatus === 'REJECTED' ? (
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
