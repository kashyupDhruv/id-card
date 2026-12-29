import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  History,
  Image as ImageIcon,
  IndianRupee,
  Loader2,
  Search,
  ShieldCheck,
  Trash2,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { parseFriendlyError } from '../lib/api';
import {
  approveAdminPayment,
  deleteAdminPayment,
  fetchAdminPaymentScreenshotBlobUrl,
  fetchPaymentAuditLogs,
  listAdminPayments,
  rejectAdminPayment,
} from '../services/paymentService';
import type {
  AdminPaymentRecord,
  AppRoute,
  PaymentAuditLogEntry,
  PaymentStats,
} from '../types/student';
import { exportPaymentsToCsv, exportPaymentsToXlsx } from '../utils/excelExport';
import {
  formatInr,
  getDeletePaymentRules,
  getPaymentStatusMeta,
  validateDeletePaymentInput,
} from '../utils/payment';

interface AdminPaymentsPageProps {
  onNavigate: (route: AppRoute) => void;
  onPaymentChanged: () => void;
}

const EMPTY_STATS: PaymentStats = {
  totalSubmissions: 0,
  pendingVerification: 0,
  verifiedCount: 0,
  rejectedCount: 0,
  unpaidCount: 0,
  freeAdminCount: 0,
  totalVerifiedCollection: 0,
};

function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminPaymentsPage({ onNavigate, onPaymentChanged }: AdminPaymentsPageProps) {
  const [payments, setPayments] = useState<AdminPaymentRecord[]>([]);
  const [stats, setStats] = useState<PaymentStats>(EMPTY_STATS);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  );
  const [busyPaymentId, setBusyPaymentId] = useState<string | null>(null);

  // Screenshot viewer modal
  const [shotModal, setShotModal] = useState<{
    record: AdminPaymentRecord;
    blobUrl: string | null;
    loading: boolean;
    error: string | null;
  } | null>(null);

  // Approve confirm modal
  const [approveTarget, setApproveTarget] = useState<AdminPaymentRecord | null>(null);

  // Reject modal
  const [rejectTarget, setRejectTarget] = useState<AdminPaymentRecord | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [rejectError, setRejectError] = useState<string | null>(null);

  // Audit log modal
  const [auditModal, setAuditModal] = useState<{
    record: AdminPaymentRecord;
    logs: PaymentAuditLogEntry[];
    loading: boolean;
    error: string | null;
  } | null>(null);

  // Delete payment modal
  const [deleteTarget, setDeleteTarget] = useState<AdminPaymentRecord | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [confirmVerifiedDelete, setConfirmVerifiedDelete] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState('');
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const loadPayments = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await listAdminPayments({
        status: statusFilter,
        search,
        from: fromDate,
        to: toDate,
      });
      setPayments(res.payments);
      setStats(res.stats);
    } catch (error) {
      setLoadError(parseFriendlyError(error));
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search, fromDate, toDate]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadPayments();
    }, 180);
    return () => clearTimeout(timer);
  }, [loadPayments]);

  useEffect(() => {
    return () => {
      if (shotModal?.blobUrl) {
        URL.revokeObjectURL(shotModal.blobUrl);
      }
    };
  }, [shotModal]);

  async function openScreenshot(record: AdminPaymentRecord) {
    if (shotModal?.blobUrl) URL.revokeObjectURL(shotModal.blobUrl);
    setShotModal({ record, blobUrl: null, loading: true, error: null });
    try {
      const url = await fetchAdminPaymentScreenshotBlobUrl(record.paymentId);
      setShotModal({ record, blobUrl: url, loading: false, error: null });
    } catch (error) {
      setShotModal({
        record,
        blobUrl: null,
        loading: false,
        error: parseFriendlyError(error),
      });
    }
  }

  function closeScreenshot() {
    if (shotModal?.blobUrl) URL.revokeObjectURL(shotModal.blobUrl);
    setShotModal(null);
  }

  async function openAudit(record: AdminPaymentRecord) {
    setAuditModal({ record, logs: [], loading: true, error: null });
    try {
      const logs = await fetchPaymentAuditLogs(record.paymentId);
      setAuditModal({ record, logs, loading: false, error: null });
    } catch (error) {
      setAuditModal({
        record,
        logs: [],
        loading: false,
        error: parseFriendlyError(error),
      });
    }
  }

  async function handleConfirmApprove() {
    if (!approveTarget) return;
    setFeedback(null);
    setBusyPaymentId(approveTarget.paymentId);
    try {
      const updated = await approveAdminPayment(approveTarget.paymentId);
      setApproveTarget(null);
      setFeedback({
        type: 'success',
        message: `Approved ₹${updated.paymentAmount} payment for ${updated.studentName} (${updated.applicationId}). ID card generation is now unlocked.`,
      });
      onPaymentChanged();
      await loadPayments();
    } catch (error) {
      setFeedback({ type: 'error', message: parseFriendlyError(error) });
    } finally {
      setBusyPaymentId(null);
    }
  }

  async function handleConfirmReject(event: React.FormEvent) {
    event.preventDefault();
    if (!rejectTarget) return;
    setRejectError(null);
    const cleaned = rejectReason.trim();
    if (cleaned.length < 3) {
      setRejectError('Enter a clear rejection reason (at least 3 characters).');
      return;
    }
    setBusyPaymentId(rejectTarget.paymentId);
    try {
      const updated = await rejectAdminPayment(rejectTarget.paymentId, cleaned);
      setRejectTarget(null);
      setRejectReason('');
      setFeedback({
        type: 'success',
        message: `Rejected payment proof for ${updated.studentName} (${updated.applicationId}). The student can now resubmit corrected proof.`,
      });
      onPaymentChanged();
      await loadPayments();
    } catch (error) {
      setRejectError(parseFriendlyError(error));
    } finally {
      setBusyPaymentId(null);
    }
  }

  function openDeleteModal(record: AdminPaymentRecord) {
    setDeleteTarget(record);
    setDeleteReason('');
    setConfirmVerifiedDelete(false);
    setDeleteConfirmText('');
    setDeleteError(null);
  }

  function closeDeleteModal() {
    if (deleteTarget && busyPaymentId === deleteTarget.paymentId) return;
    setDeleteTarget(null);
    setDeleteError(null);
  }

  async function handleConfirmDelete(event: React.FormEvent) {
    event.preventDefault();
    if (!deleteTarget) return;
    setDeleteError(null);
    const validationErr = validateDeletePaymentInput({
      status: deleteTarget.paymentStatus,
      reason: deleteReason,
      confirmVerifiedRemoval: confirmVerifiedDelete,
      confirmationText: deleteConfirmText,
    });
    if (validationErr) {
      setDeleteError(validationErr);
      return;
    }

    setBusyPaymentId(deleteTarget.paymentId);
    try {
      const result = await deleteAdminPayment({
        paymentId: deleteTarget.paymentId,
        reason: deleteReason,
        confirmVerifiedRemoval: confirmVerifiedDelete,
        confirmationText: deleteConfirmText,
      });
      setDeleteTarget(null);
      setDeleteReason('');
      setConfirmVerifiedDelete(false);
      setDeleteConfirmText('');
      setFeedback({
        type: 'success',
        message: result.message,
      });
      onPaymentChanged();
      await loadPayments();
    } catch (error) {
      setDeleteError(parseFriendlyError(error));
    } finally {
      setBusyPaymentId(null);
    }
  }

  const kpis = [
    {
      label: 'Total Submissions',
      value: stats.totalSubmissions,
      icon: Wallet,
      accent: 'text-[#0b1f4d]',
    },
    {
      label: 'Pending Verification',
      value: stats.pendingVerification,
      icon: Clock,
      accent: 'text-amber-700',
    },
    {
      label: 'Verified Payments',
      value: stats.verifiedCount,
      icon: CheckCircle2,
      accent: 'text-emerald-700',
    },
    {
      label: 'Rejected Payments',
      value: stats.rejectedCount,
      icon: Ban,
      accent: 'text-red-700',
    },
    {
      label: 'Verified Collection',
      value: formatInr(stats.totalVerifiedCollection),
      icon: IndianRupee,
      accent: 'text-[#0b1f4d]',
    },
    {
      label: 'Free Admin IDs',
      value: stats.freeAdminCount,
      icon: ShieldCheck,
      accent: 'text-[#0891b2]',
    },
  ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0b1f4d]">
            Payment Verification
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Manually verify direct ₹100 UPI transactions before unlocking student ID card
            generation.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => exportPaymentsToCsv(payments)}
            disabled={payments.length === 0}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <Download className="h-4 w-4" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => exportPaymentsToXlsx(payments)}
            disabled={payments.length === 0}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#0b1f4d] bg-white px-3.5 py-2 text-xs font-semibold text-[#0b1f4d] hover:bg-slate-50 disabled:opacity-50"
          >
            <FileSpreadsheet className="h-4 w-4" />
            Export Excel
          </button>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {kpis.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.label}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-[11px] font-medium leading-snug text-slate-500">{item.label}</p>
                <Icon className={`h-4 w-4 shrink-0 ${item.accent}`} aria-hidden="true" />
              </div>
              <p
                className={`mt-3 font-mono text-2xl font-semibold tracking-tight tabular-nums ${item.accent}`}
              >
                {loading && payments.length === 0 ? '—' : item.value}
              </p>
            </div>
          );
        })}
      </div>

      {/* Verification Reminder */}
      <div className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
        <p>
          <strong>Manual Verification Required:</strong> Always confirm the actual ₹100 credit and
          matching UTR inside your bank or UPI app before approving. Free Admin ID cards and
          unverified submissions are excluded from <strong>Verified Collection</strong>.
        </p>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`flex items-start justify-between gap-3 rounded-lg border px-4 py-3 text-sm ${
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-800'
              : 'border-emerald-200 bg-emerald-50 text-emerald-800'
          }`}
        >
          <p>{feedback.message}</p>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss message"
            className="rounded p-0.5 opacity-70 hover:opacity-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {loadError}
        </div>
      )}

      {/* Filters */}
      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 lg:grid-cols-[1.5fr_1fr_auto_auto_auto]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search student name, application ID, or UTR..."
            aria-label="Search payments"
            className="block min-h-[40px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by payment status"
          className="block min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
        >
          <option value="all">All Records</option>
          <option value="pending">Pending Verification ({stats.pendingVerification})</option>
          <option value="verified">Verified ({stats.verifiedCount})</option>
          <option value="rejected">Rejected ({stats.rejectedCount})</option>
          <option value="unpaid">Unpaid ({stats.unpaidCount})</option>
          <option value="free">Free Admin ({stats.freeAdminCount})</option>
        </select>

        <input
          type="date"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          aria-label="From date"
          className="block min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
        />
        <input
          type="date"
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
          aria-label="To date"
          className="block min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
        />

        {(search || statusFilter !== 'all' || fromDate || toDate) && (
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setStatusFilter('all');
              setFromDate('');
              setToDate('');
            }}
            className="min-h-[40px] rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            Reset
          </button>
        )}
      </div>

      {/* Payments Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1040px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Application</th>
                <th className="px-4 py-3">Student</th>
                <th className="px-4 py-3">Course</th>
                <th className="px-4 py-3">UTR Number</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3">Pay Date</th>
                <th className="px-4 py-3">Proof</th>
                <th className="px-4 py-3">Submitted</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={10} className="px-4 py-4">
                      <div className="h-7 animate-pulse rounded bg-slate-100" />
                    </td>
                  </tr>
                ))
              ) : payments.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center text-sm text-slate-500">
                    No payment records match your current filters.
                  </td>
                </tr>
              ) : (
                payments.map((row) => {
                  const meta = getPaymentStatusMeta(row.paymentStatus);
                  const busy = busyPaymentId === row.paymentId;
                  const canApprove =
                    !row.createdByAdmin &&
                    row.paymentStatus !== 'VERIFIED' &&
                    row.paymentStatus !== 'FREE_ADMIN' &&
                    row.paymentStatus !== 'UNPAID' &&
                    Boolean(row.utrNumber) &&
                    row.hasScreenshot;
                  const canReject =
                    !row.createdByAdmin &&
                    (row.paymentStatus === 'PROOF_SUBMITTED' ||
                      row.paymentStatus === 'VERIFICATION_PENDING');

                  return (
                    <tr key={row.paymentId} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            onNavigate({ page: 'admin-student-detail', studentId: row.studentId })
                          }
                          className="font-mono text-xs font-semibold text-[#0b1f4d] hover:text-[#0891b2] hover:underline"
                        >
                          {row.applicationId}
                        </button>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <div className="h-9 w-7 shrink-0 overflow-hidden rounded border border-slate-200 bg-slate-100">
                            {row.studentPhotoURL ? (
                              <img
                                src={row.studentPhotoURL}
                                alt={row.studentName}
                                className="h-full w-full object-cover object-top"
                                referrerPolicy="no-referrer"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-slate-400">
                                <User className="h-3.5 w-3.5" />
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="truncate font-semibold text-[#0b1f4d]">
                              {row.studentName}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500">{row.rollNumber}</p>
                          </div>
                        </div>
                      </td>
                      <td
                        className="px-4 py-3 max-w-[160px] truncate text-xs text-slate-700"
                        title={row.course}
                      >
                        {row.course}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-[#0891b2] whitespace-nowrap">
                        {row.utrNumber || '—'}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs font-semibold text-[#0b1f4d] whitespace-nowrap tabular-nums">
                        {row.createdByAdmin ? '₹0' : formatInr(row.paymentAmount)}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-700 whitespace-nowrap">
                        {row.paymentDate || '—'}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        {row.hasScreenshot ? (
                          <button
                            type="button"
                            onClick={() => void openScreenshot(row)}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-semibold text-[#0b1f4d] hover:bg-slate-50"
                          >
                            <ImageIcon className="h-3.5 w-3.5 text-[#0891b2]" />
                            View
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                        {formatDateTime(row.submittedAt)}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-semibold ${meta.badgeClass}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${meta.dotClass}`} />
                          {meta.shortLabel}
                        </span>
                        {row.rejectionReason && (
                          <p
                            className="mt-0.5 max-w-[140px] truncate text-[10px] text-red-600"
                            title={row.rejectionReason}
                          >
                            {row.rejectionReason}
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1.5">
                          {canApprove && (
                            <button
                              type="button"
                              onClick={() => setApproveTarget(row)}
                              disabled={busy}
                              className="inline-flex h-8 items-center gap-1 rounded-lg bg-emerald-600 px-2.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" />
                              Approve
                            </button>
                          )}
                          {canReject && (
                            <button
                              type="button"
                              onClick={() => {
                                setRejectTarget(row);
                                setRejectReason('');
                                setRejectError(null);
                              }}
                              disabled={busy}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-200 bg-red-50 px-2.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-50"
                            >
                              <Ban className="h-3.5 w-3.5" />
                              Reject
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => void openAudit(row)}
                            title="View Audit Trail"
                            aria-label={`Audit trail for ${row.applicationId}`}
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-[#0b1f4d]"
                          >
                            <History className="h-3.5 w-3.5" />
                          </button>
                          {getDeletePaymentRules(row.paymentStatus).allowed && !row.createdByAdmin && (
                            <button
                              type="button"
                              onClick={() => openDeleteModal(row)}
                              disabled={busy}
                              title="Delete Payment Record"
                              aria-label={`Delete payment record for ${row.studentName} (${row.rollNumber})`}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 text-xs font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Delete
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Screenshot Inspection Modal */}
      {shotModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/65 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="shot-modal-title"
        >
          <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 id="shot-modal-title" className="font-display text-base font-bold text-[#0b1f4d]">
                  Payment Screenshot — {shotModal.record.studentName}
                </h2>
                <p className="font-mono text-xs text-slate-500">
                  {shotModal.record.applicationId} · UTR: {shotModal.record.utrNumber || '—'} ·{' '}
                  {formatInr(shotModal.record.paymentAmount)}
                </p>
              </div>
              <button
                type="button"
                onClick={closeScreenshot}
                aria-label="Close screenshot preview"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex min-h-[300px] items-center justify-center bg-slate-100 p-5">
              {shotModal.loading ? (
                <Loader2 className="h-8 w-8 animate-spin text-[#0b1f4d]" />
              ) : shotModal.error ? (
                <p className="text-sm text-red-700">{shotModal.error}</p>
              ) : shotModal.blobUrl ? (
                <img
                  src={shotModal.blobUrl}
                  alt={`UPI payment screenshot for ${shotModal.record.applicationId}`}
                  className="max-h-[65vh] w-auto rounded-lg border border-slate-300 bg-white object-contain shadow-sm"
                />
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* Approve Confirmation Modal */}
      {approveTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="approve-modal-title"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h2 id="approve-modal-title" className="font-display text-lg font-bold text-[#0b1f4d]">
              Confirm Manual Payment Approval
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Confirm that you have checked your bank/UPI app and verified{' '}
              <strong>₹{approveTarget.paymentAmount}</strong> received from{' '}
              <strong>{approveTarget.studentName}</strong> with UTR{' '}
              <span className="font-mono font-semibold text-[#0891b2]">
                {approveTarget.utrNumber}
              </span>
              .
            </p>
            <p className="mt-2 text-xs text-slate-500">
              Approving unlocks ID card preview, download, and printing for this student.
            </p>
            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setApproveTarget(null)}
                disabled={busyPaymentId === approveTarget.paymentId}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmApprove()}
                disabled={busyPaymentId === approveTarget.paymentId}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
              >
                {busyPaymentId === approveTarget.paymentId && (
                  <Loader2 className="h-4 w-4 animate-spin" />
                )}
                Approve &amp; Unlock ID
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reject Modal */}
      {rejectTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reject-modal-title"
        >
          <form
            onSubmit={handleConfirmReject}
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl"
          >
            <h2 id="reject-modal-title" className="font-display text-lg font-bold text-[#0b1f4d]">
              Reject Payment Proof
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Rejecting proof for <strong>{rejectTarget.studentName}</strong> (
              <span className="font-mono text-xs">{rejectTarget.utrNumber}</span>). The student
              will see your reason and can resubmit corrected details.
            </p>

            {rejectError && (
              <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs font-medium text-red-700 border border-red-200">
                {rejectError}
              </p>
            )}

            <div className="mt-4">
              <label htmlFor="reject-reason-input" className="block text-sm font-semibold text-[#0b1f4d]">
                Rejection Reason <span className="text-red-600">*</span>
              </label>
              <textarea
                id="reject-reason-input"
                rows={3}
                maxLength={300}
                required
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="e.g. UTR not found in bank statement, screenshot blurry, or amount mismatch."
                className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
              />
            </div>

            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                disabled={busyPaymentId === rejectTarget.paymentId}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyPaymentId === rejectTarget.paymentId}
                className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {busyPaymentId === rejectTarget.paymentId && (
                  <Loader2 className="h-4 w-4 animate-spin" />
                )}
                Reject Proof
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Audit Log Modal */}
      {auditModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="audit-modal-title"
        >
          <div className="w-full max-w-lg max-h-[85vh] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 id="audit-modal-title" className="font-display text-base font-bold text-[#0b1f4d]">
                  Payment Audit Trail
                </h2>
                <p className="font-mono text-xs text-slate-500">
                  {auditModal.record.applicationId} · {auditModal.record.studentName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAuditModal(null)}
                aria-label="Close audit log"
                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="p-5">
              {auditModal.loading ? (
                <div className="flex justify-center py-8">
                  <Loader2 className="h-6 w-6 animate-spin text-[#0b1f4d]" />
                </div>
              ) : auditModal.error ? (
                <p className="text-sm text-red-700">{auditModal.error}</p>
              ) : auditModal.logs.length === 0 ? (
                <p className="text-sm text-slate-500">No audit entries recorded yet.</p>
              ) : (
                <ol className="space-y-3">
                  {auditModal.logs.map((entry) => (
                    <li
                      key={entry.id}
                      className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 text-xs"
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-mono font-bold text-[#0b1f4d]">{entry.action}</span>
                        <span className="text-slate-500">{formatDateTime(entry.createdAt)}</span>
                      </div>
                      <p className="mt-1 text-slate-700">{entry.reason || '—'}</p>
                      <p className="mt-1 text-[11px] text-slate-500">
                        By {entry.actorType === 'admin' ? 'Admin' : 'Student'}:{' '}
                        <span className="font-mono">{entry.actorId}</span>
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Delete Payment Record Confirmation Modal */}
      {deleteTarget && (() => {
        const deleteRules = getDeletePaymentRules(deleteTarget.paymentStatus);
        const isDeleting = busyPaymentId === deleteTarget.paymentId;
        const isVerifiedDelete = deleteRules.requiresElevatedConfirmation;
        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-[1px]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-payment-modal-title"
          >
            <form
              onSubmit={handleConfirmDelete}
              className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-2xl"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-red-50 text-red-600 ring-1 ring-red-200">
                    <AlertTriangle className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div>
                    <h2
                      id="delete-payment-modal-title"
                      className="font-display text-lg font-bold text-[#0b1f4d]"
                    >
                      Delete Payment Record?
                    </h2>
                    <p className="mt-0.5 font-mono text-xs text-slate-500">
                      {deleteTarget.studentName} · Roll: {deleteTarget.rollNumber} ·{' '}
                      {deleteTarget.applicationId}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closeDeleteModal}
                  disabled={isDeleting}
                  aria-label="Close delete dialog"
                  className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <p className="mt-4 text-sm leading-relaxed text-slate-700">
                Are you sure you want to delete this payment submission? This action will remove the
                selected payment proof and its associated payment submission record.
              </p>

              {/* Strict Data Preservation Summary */}
              <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
                <p className="font-semibold text-[#0b1f4d]">Protected &amp; Never Deleted:</p>
                <p className="mt-1">
                  The student registration, roll number, contact number, photograph, generated ID
                  card, course details, admin accounts, and all other payment records will remain
                  completely intact.
                </p>
              </div>

              {isVerifiedDelete ? (
                <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-950">
                  <p className="font-bold text-amber-900">
                    Elevated Confirmation Required — Verified Payment
                  </p>
                  <ul className="mt-1.5 list-disc space-y-1 pl-4">
                    <li>
                      A minimal financial audit record (UTR{' '}
                      <span className="font-mono font-semibold">
                        {deleteTarget.utrNumber || 'N/A'}
                      </span>
                      , amount {formatInr(deleteTarget.paymentAmount)}, verifier, and timestamp) will
                      be permanently preserved.
                    </li>
                    <li>
                      The student&apos;s <strong>VERIFIED</strong> payment status will{' '}
                      <strong>not</strong> be reset.
                    </li>
                    <li>
                      Deleting this record does <strong>not</strong> refund any money.
                    </li>
                  </ul>
                </div>
              ) : (
                <p className="mt-3 rounded-lg border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-xs text-[#0b1f4d]">
                  After deletion, the student&apos;s payment status will return to{' '}
                  <strong>PAYMENT NOT SUBMITTED</strong> so they can submit fresh payment proof.
                </p>
              )}

              {deleteError && (
                <div
                  role="alert"
                  className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs font-medium text-red-700"
                >
                  {deleteError}
                </div>
              )}

              <div className="mt-4">
                <label
                  htmlFor="delete-payment-reason"
                  className="block text-sm font-semibold text-[#0b1f4d]"
                >
                  Deletion Reason <span className="text-red-600">*</span>
                </label>
                <textarea
                  id="delete-payment-reason"
                  rows={2}
                  maxLength={300}
                  required
                  value={deleteReason}
                  onChange={(e) => {
                    setDeleteReason(e.target.value);
                    if (deleteError) setDeleteError(null);
                  }}
                  placeholder={
                    isVerifiedDelete
                      ? 'Explain why this verified payment record is being removed...'
                      : 'e.g. Duplicate submission, wrong screenshot uploaded, or reset requested.'
                  }
                  className="mt-1.5 block w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
                />
              </div>

              {isVerifiedDelete && (
                <div className="mt-4 space-y-3 rounded-lg border border-red-200 bg-red-50/60 p-3.5">
                  <label className="flex items-start gap-2.5 text-xs text-red-950 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmVerifiedDelete}
                      onChange={(e) => {
                        setConfirmVerifiedDelete(e.target.checked);
                        if (deleteError) setDeleteError(null);
                      }}
                      className="mt-0.5 h-4 w-4 rounded border-red-300 text-red-600 focus:ring-red-500"
                    />
                    <span>
                      I understand this removes the verified payment proof record only, preserves
                      the financial audit record, does <strong>not</strong> issue a refund, and does{' '}
                      <strong>not</strong> reset the student&apos;s verified status.
                    </span>
                  </label>
                  <div>
                    <label
                      htmlFor="delete-payment-confirm-text"
                      className="block text-xs font-semibold text-red-900"
                    >
                      Type <span className="font-mono font-bold">DELETE</span> to confirm
                    </label>
                    <input
                      id="delete-payment-confirm-text"
                      type="text"
                      value={deleteConfirmText}
                      onChange={(e) => {
                        setDeleteConfirmText(e.target.value);
                        if (deleteError) setDeleteError(null);
                      }}
                      placeholder="DELETE"
                      className="mt-1 block min-h-[38px] w-full rounded-lg border border-red-300 bg-white px-3 py-1.5 font-mono text-sm uppercase text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
                    />
                  </div>
                </div>
              )}

              <div className="mt-6 flex justify-end gap-3">
                <button
                  type="button"
                  onClick={closeDeleteModal}
                  disabled={isDeleting}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isDeleting}
                  className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                >
                  {isDeleting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Deleting...
                    </>
                  ) : (
                    <>
                      <Trash2 className="h-4 w-4" />
                      {isVerifiedDelete ? 'Remove Verified Record' : 'Delete Payment Record'}
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        );
      })()}
    </div>
  );
}
