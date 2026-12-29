import { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Download,
  Eye,
  FileDown,
  FolderArchive,
  Loader2,
  Lock,
  Pencil,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  User,
  Wallet,
  X,
} from 'lucide-react';
import { BulkExportModal } from '../components/BulkExportModal';
import { EditStudentModal } from '../components/EditStudentModal';
import { StudentIdCard } from '../components/StudentIdCard';
import { ID_CARD_SPEC } from '../constants/institute';
import { parseFriendlyError } from '../lib/api';
import {
  deleteStudentRecord,
  toggleStudentStatus,
  uploadIdCardPng,
} from '../services/studentService';
import type { AppRoute, StudentRecord } from '../types/student';
import {
  captureIdCardPngDataUrl,
  dataUrlToBlob,
  downloadIdCardPdfFromElement,
  downloadIdCardPngFromElement,
} from '../utils/idCardExport';
import { getPaymentStatusMeta, isIdCardUnlocked } from '../utils/payment';

interface AdminCardsPageProps {
  students: StudentRecord[];
  loading: boolean;
  onNavigate: (route: AppRoute) => void;
  onStudentUpdated: (updated: StudentRecord) => void;
  onStudentDeleted: (studentId: string) => void;
}

function CardGalleryItem({
  student,
  onNavigate,
  onEdit,
  onStudentUpdated,
}: {
  student: StudentRecord;
  onNavigate: (route: AppRoute) => void;
  onEdit: (student: StudentRecord) => void;
  onStudentUpdated: (updated: StudentRecord) => void;
}) {
  const hiddenExportRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<'png' | 'pdf' | 'regen' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const unlocked = isIdCardUnlocked(student.paymentStatus);
  const paymentMeta = getPaymentStatusMeta(student.paymentStatus);

  async function handlePng() {
    if (!unlocked || !hiddenExportRef.current) return;
    setBusy('png');
    setNotice(null);
    try {
      await downloadIdCardPngFromElement(hiddenExportRef.current, student.rollNumber);
    } catch (e) {
      setNotice(parseFriendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  async function handlePdf() {
    if (!unlocked || !hiddenExportRef.current) return;
    setBusy('pdf');
    setNotice(null);
    try {
      await downloadIdCardPdfFromElement(hiddenExportRef.current, student.rollNumber);
    } catch (e) {
      setNotice(parseFriendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  async function handleRegenerate() {
    if (!unlocked || !hiddenExportRef.current) return;
    setBusy('regen');
    setNotice(null);
    try {
      const dataUrl = await captureIdCardPngDataUrl(hiddenExportRef.current);
      const url = await uploadIdCardPng(student.id, student.rollNumber, dataUrlToBlob(dataUrl));
      onStudentUpdated({ ...student, idCardURL: url, updatedAt: new Date() });
      setNotice('Saved to database.');
    } catch (e) {
      setNotice(parseFriendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-4">
      {/* Offscreen full-scale export source using the SAME centralized StudentIdCard */}
      {unlocked && (
        <div className="fixed -left-[9999px] top-0 pointer-events-none" aria-hidden="true">
          <StudentIdCard ref={hiddenExportRef} student={student} />
        </div>
      )}

      {/* Scaled Preview or Locked Overlay */}
      <div className="flex justify-center">
        {unlocked ? (
          <div className="overflow-hidden rounded border border-slate-200 shadow-sm">
            <StudentIdCard student={student} scale={0.72} />
          </div>
        ) : (
          <div className="flex h-[350px] w-[220px] flex-col items-center justify-center rounded border border-dashed border-amber-300 bg-amber-50/70 px-4 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-amber-700 ring-1 ring-amber-200">
              <Lock className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="mt-3 text-xs font-bold text-[#0b1f4d]">ID Card Locked</p>
            <p className="mt-1 text-[11px] text-slate-600">
              Verify the ₹100 UPI payment before generating or downloading this card.
            </p>
            <button
              type="button"
              onClick={() => onNavigate({ page: 'admin-payments' })}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[#0b1f4d] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#112d6e]"
            >
              <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
              Verify Payment
            </button>
          </div>
        )}
      </div>

      <div className="mt-4 border-t border-slate-100 pt-3">
        <div className="flex items-baseline justify-between gap-2">
          <p className="font-display text-sm font-bold text-[#0b1f4d] truncate">
            {student.fullName}
          </p>
          <span
            className={`text-[11px] font-semibold shrink-0 ${
              student.status === 'active' ? 'text-emerald-700' : 'text-amber-700'
            }`}
          >
            {student.status === 'active' ? 'Active' : 'Disabled'}
          </span>
        </div>
        <div className="mt-0.5 flex items-center justify-between gap-2">
          <p className="font-mono text-xs text-[#0891b2] tabular-nums">{student.rollNumber}</p>
          <span className={`inline-flex rounded px-1.5 py-0.5 text-[10px] font-semibold ${paymentMeta.badgeClass}`}>
            {paymentMeta.label}
          </span>
        </div>

        <div className="mt-3 grid grid-cols-6 gap-1.5">
          <button
            type="button"
            onClick={() => onNavigate({ page: 'preview', studentId: student.id })}
            disabled={!unlocked}
            title={unlocked ? 'Preview & Print' : 'Locked until payment is verified'}
            aria-label={`Preview ${student.fullName} ID card`}
            className="flex h-9 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Eye className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onEdit(student)}
            title="Edit Submitted ID"
            aria-label={`Edit ${student.fullName} ID card`}
            className="flex h-9 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 hover:text-[#0b1f4d]"
          >
            <Pencil className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handlePng}
            disabled={!unlocked || busy !== null}
            title={unlocked ? 'Download PNG' : 'Locked until payment is verified'}
            aria-label={`Download PNG for ${student.fullName}`}
            className="flex h-9 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy === 'png' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={handlePdf}
            disabled={!unlocked || busy !== null}
            title={unlocked ? 'Download Single-Page PDF' : 'Locked until payment is verified'}
            aria-label={`Download PDF for ${student.fullName}`}
            className="flex h-9 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy === 'pdf' ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'preview', studentId: student.id })}
            disabled={!unlocked}
            title={unlocked ? 'Print CR80' : 'Locked until payment is verified'}
            aria-label={`Print CR80 card for ${student.fullName}`}
            className="flex h-9 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Printer className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleRegenerate}
            disabled={!unlocked || busy !== null}
            title={unlocked ? 'Regenerate & Archive' : 'Locked until payment is verified'}
            aria-label={`Regenerate ID card for ${student.fullName}`}
            className="flex h-9 items-center justify-center rounded-lg border border-[#0891b2]/50 text-[#0891b2] hover:bg-[#f0f9ff] disabled:cursor-not-allowed disabled:opacity-40"
          >
            {busy === 'regen' ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
          </button>
        </div>

        {notice && (
          <p className="mt-2 text-[11px] text-slate-600 truncate" title={notice}>
            {notice}
          </p>
        )}
      </div>
    </div>
  );
}

export function AdminCardsPage({
  students,
  loading,
  onNavigate,
  onStudentUpdated,
  onStudentDeleted,
}: AdminCardsPageProps) {
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'disabled'>('all');

  const [editing, setEditing] = useState<StudentRecord | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<StudentRecord | null>(null);
  const [showBulkExport, setShowBulkExport] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null,
  );

  const counts = useMemo(() => {
    let active = 0;
    let disabled = 0;
    for (const s of students) {
      if (s.status === 'active') active += 1;
      else disabled += 1;
    }
    return { total: students.length, active, disabled };
  }, [students]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return students.filter((s) => {
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.fullName.toLowerCase().includes(q) ||
        (s.fatherName || '').toLowerCase().includes(q) ||
        s.rollNumber.toLowerCase().includes(q) ||
        s.course.toLowerCase().includes(q) ||
        s.contactNumber.toLowerCase().includes(q)
      );
    });
  }, [students, query, statusFilter]);

  async function handleToggleStatus(student: StudentRecord) {
    setFeedback(null);
    setActionBusyId(student.id);
    try {
      const next = student.status === 'active' ? 'disabled' : 'active';
      const updated = await toggleStudentStatus(student, next);
      onStudentUpdated(updated);
      setFeedback({
        type: 'success',
        message: `${updated.fullName} (${updated.rollNumber}) marked as ${
          updated.status === 'active' ? 'Active' : 'Disabled'
        }.`,
      });
    } catch (error) {
      setFeedback({ type: 'error', message: parseFriendlyError(error) });
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleDeleteConfirmed() {
    if (!confirmDelete) return;
    setFeedback(null);
    setActionBusyId(confirmDelete.id);
    try {
      const target = confirmDelete;
      await deleteStudentRecord(target);
      onStudentDeleted(target.id);
      setConfirmDelete(null);
      setFeedback({
        type: 'success',
        message: `Deleted submitted ID for ${target.fullName} (${target.rollNumber}).`,
      });
    } catch (error) {
      setFeedback({ type: 'error', message: parseFriendlyError(error) });
    } finally {
      setActionBusyId(null);
    }
  }

  return (
    <div className="space-y-8">
      {/* Header & Shared Filters */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0b1f4d]">
            ID Card Management
          </h1>
          <p className="mt-1 text-sm text-slate-600 font-mono tabular-nums">
            Single-sided CR80 ({ID_CARD_SPEC.widthMm}mm × {ID_CARD_SPEC.heightMm}mm portrait) ·{' '}
            {filtered.length} of {counts.total} cards
          </p>
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search name, father, or roll no..."
              aria-label="Filter submitted IDs and cards"
              className="block min-h-[40px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'active' | 'disabled')}
            aria-label="Filter by ID status"
            className="block min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2] sm:w-36"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active ({counts.active})</option>
            <option value="disabled">Disabled ({counts.disabled})</option>
          </select>
          <button
            type="button"
            onClick={() => setShowBulkExport(true)}
            className="inline-flex min-h-[40px] items-center justify-center gap-2 rounded-lg bg-[#0b1f4d] px-4 py-2 text-sm font-semibold text-white hover:bg-[#112d6e] whitespace-nowrap"
          >
            <FolderArchive className="h-4 w-4" aria-hidden="true" />
            Download All ID Cards (ZIP)
          </button>
        </div>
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
          <div className="flex items-start gap-2.5">
            {feedback.type === 'error' ? (
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
            ) : (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            )}
            <p>{feedback.message}</p>
          </div>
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

      {/* Dedicated Manage Submitted IDs Section */}
      <section
        aria-labelledby="manage-submitted-ids-heading"
        className="overflow-hidden rounded-xl border border-slate-200 bg-white"
      >
        <div className="flex flex-col gap-1 border-b border-slate-200 bg-slate-50/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2
              id="manage-submitted-ids-heading"
              className="font-display text-base font-bold text-[#0b1f4d]"
            >
              Manage Submitted IDs
            </h2>
            <p className="text-xs text-slate-600">
              Edit details, replace photos, enable or disable cards, or delete submitted ID records.
            </p>
          </div>
          <p className="font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap">
            {counts.active} Active · {counts.disabled} Disabled
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-white text-xs font-semibold text-slate-600">
                <th className="px-3 py-3">Student</th>
                <th className="px-2.5 py-3">Roll No.</th>
                <th className="px-2.5 py-3">Course</th>
                <th className="px-2.5 py-3">Contact</th>
                <th className="px-2.5 py-3">Payment</th>
                <th className="px-2.5 py-3">Status</th>
                <th className="px-3 py-3 text-right">Manage</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={7} className="px-4 py-4">
                      <div className="h-7 animate-pulse rounded bg-slate-100" />
                    </td>
                  </tr>
                ))
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-sm text-slate-500">
                    {students.length === 0
                      ? 'No submitted student IDs yet.'
                      : 'No submitted IDs match your current search and status filter.'}
                  </td>
                </tr>
              ) : (
                filtered.map((student) => {
                  const busy = actionBusyId === student.id;
                  const paymentMeta = getPaymentStatusMeta(student.paymentStatus);
                  return (
                    <tr key={student.id} className="transition-colors hover:bg-slate-50/70">
                      <td className="px-3 py-2.5 max-w-[210px]">
                        <div className="flex items-center gap-2.5">
                          <div className="h-9 w-7 shrink-0 overflow-hidden rounded border border-slate-200 bg-slate-100">
                            {student.photographURL ? (
                              <img
                                src={student.photographURL}
                                alt={student.fullName}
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
                            <p className="font-semibold text-[#0b1f4d] truncate">
                              {student.fullName}
                            </p>
                            <p className="text-[11px] text-slate-500 truncate">
                              {student.fatherName ? `Father: ${student.fatherName}` : 'Father: —'}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-2.5 py-2.5 font-mono text-xs font-medium text-[#0891b2] tabular-nums whitespace-nowrap">
                        {student.rollNumber}
                      </td>
                      <td
                        className="px-2.5 py-2.5 max-w-[140px] truncate text-xs text-slate-700"
                        title={student.course}
                      >
                        {student.course}
                      </td>
                      <td className="px-2.5 py-2.5 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap">
                        {student.contactNumber}
                      </td>
                      <td className="px-2.5 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold ${paymentMeta.badgeClass}`}
                        >
                          {paymentMeta.label}
                        </span>
                      </td>
                      <td className="px-2.5 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold ${
                            student.status === 'active'
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-amber-50 text-amber-700 border border-amber-200'
                          }`}
                        >
                          {student.status === 'active' ? 'Active' : 'Disabled'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setEditing(student)}
                            disabled={busy}
                            title="Edit Submitted ID"
                            aria-label={`Edit submitted ID for ${student.fullName}`}
                            className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 text-xs font-semibold text-[#0b1f4d] hover:bg-slate-50 disabled:opacity-50"
                          >
                            <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleStatus(student)}
                            disabled={busy}
                            aria-label={
                              student.status === 'active'
                                ? `Disable ID for ${student.fullName}`
                                : `Enable ID for ${student.fullName}`
                            }
                            title={student.status === 'active' ? 'Disable ID' : 'Enable ID'}
                            className={`flex h-8 w-8 items-center justify-center rounded-lg border disabled:opacity-50 ${
                              student.status === 'active'
                                ? 'border-amber-200 bg-amber-50/70 text-amber-700 hover:bg-amber-100/70'
                                : 'border-emerald-200 bg-emerald-50/70 text-emerald-700 hover:bg-emerald-100/70'
                            }`}
                          >
                            {busy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                            ) : student.status === 'active' ? (
                              <Ban className="h-3.5 w-3.5" aria-hidden="true" />
                            ) : (
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onNavigate({ page: 'admin-student-detail', studentId: student.id })
                            }
                            title="Open Full Details"
                            aria-label={`Open full details for ${student.fullName}`}
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 hover:text-[#0b1f4d]"
                          >
                            <Eye className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(student)}
                            disabled={busy}
                            title="Delete Submitted ID"
                            aria-label={`Delete submitted ID for ${student.fullName}`}
                            className="flex h-8 w-8 items-center justify-center rounded-lg border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Card Preview & Download Gallery */}
      <section aria-labelledby="card-gallery-heading" className="space-y-4">
        <div>
          <h2 id="card-gallery-heading" className="font-display text-base font-bold text-[#0b1f4d]">
            Card Previews &amp; Downloads
          </h2>
          <p className="text-xs text-slate-600">
            Preview, edit, export CR80 PNG/PDF, print, or regenerate archived card images.
          </p>
        </div>

        {loading ? (
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {Array.from({ length: 3 }).map((_, i) => (
              <div
                key={i}
                className="h-[440px] animate-pulse rounded-xl border border-slate-200 bg-white"
              />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
            No generated student ID cards found.
          </div>
        ) : (
          <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((student) => (
              <CardGalleryItem
                key={student.id}
                student={student}
                onNavigate={onNavigate}
                onEdit={(target) => setEditing(target)}
                onStudentUpdated={onStudentUpdated}
              />
            ))}
          </div>
        )}
      </section>

      {editing && (
        <EditStudentModal
          student={editing}
          onClose={() => setEditing(null)}
          onSaved={(updated) => {
            onStudentUpdated(updated);
            setEditing(null);
            setFeedback({
              type: 'success',
              message: `Updated ${updated.fullName} (${updated.rollNumber}). Click Regenerate on the card preview below to refresh its archived PNG.`,
            });
          }}
        />
      )}

      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-delete-card-title"
        >
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h2
              id="confirm-delete-card-title"
              className="font-display text-lg font-bold text-[#0b1f4d]"
            >
              Delete Submitted ID?
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              This will permanently remove <strong>{confirmDelete.fullName}</strong> (
              <span className="font-mono text-xs">{confirmDelete.rollNumber}</span>) and their
              submitted ID card.
            </p>
            <div className="mt-5 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                disabled={actionBusyId === confirmDelete.id}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleDeleteConfirmed()}
                disabled={actionBusyId === confirmDelete.id}
                className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {actionBusyId === confirmDelete.id && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                )}
                Delete ID
              </button>
            </div>
          </div>
        </div>
      )}
      {showBulkExport && (
        <BulkExportModal onClose={() => setShowBulkExport(false)} />
      )}
    </div>
  );
}

