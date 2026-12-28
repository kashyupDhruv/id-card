import { useRef, useState } from 'react';
import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  Download,
  FileDown,
  Loader2,
  Lock,
  Pencil,
  Printer,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { EditStudentModal } from '../components/EditStudentModal';
import { StudentIdCard } from '../components/StudentIdCard';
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

interface AdminStudentDetailPageProps {
  student: StudentRecord;
  onNavigate: (route: AppRoute) => void;
  onStudentUpdated: (updated: StudentRecord) => void;
  onStudentDeleted: (studentId: string) => void;
}

export function AdminStudentDetailPage({
  student,
  onNavigate,
  onStudentUpdated,
  onStudentDeleted,
}: AdminStudentDetailPageProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const cardUnlocked = isIdCardUnlocked(student.paymentStatus);
  const paymentMeta = getPaymentStatusMeta(student.paymentStatus);

  async function handleRegenerateCard() {
    if (!cardRef.current) return;
    setBusy('regen');
    setError(null);
    setMessage(null);
    try {
      const dataUrl = await captureIdCardPngDataUrl(cardRef.current);
      const blob = dataUrlToBlob(dataUrl);
      const url = await uploadIdCardPng(student.id, student.rollNumber, blob);
      onStudentUpdated({ ...student, idCardURL: url, updatedAt: new Date() });
      setMessage('ID card regenerated and saved to database.');
    } catch (e) {
      setError(parseFriendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  async function handlePng() {
    if (!cardRef.current) return;
    setBusy('png');
    try {
      await downloadIdCardPngFromElement(cardRef.current, student.rollNumber);
    } finally {
      setBusy(null);
    }
  }

  async function handlePdf() {
    if (!cardRef.current) return;
    setBusy('pdf');
    try {
      await downloadIdCardPdfFromElement(cardRef.current, student.rollNumber);
    } finally {
      setBusy(null);
    }
  }

  async function handleToggleStatus() {
    setBusy('status');
    setError(null);
    setMessage(null);
    try {
      const next = student.status === 'active' ? 'disabled' : 'active';
      const updated = await toggleStudentStatus(student, next);
      onStudentUpdated(updated);
      setMessage(next === 'active' ? 'Student ID activated.' : 'Student ID deactivated.');
    } catch (e) {
      setError(parseFriendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  async function handleDelete() {
    setBusy('delete');
    try {
      await deleteStudentRecord(student);
      onStudentDeleted(student.id);
      onNavigate({ page: 'admin-students' });
    } catch (e) {
      setError(parseFriendlyError(e));
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => onNavigate({ page: 'admin-students' })}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-[#0b1f4d]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Students
        </button>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setEditing(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Pencil className="h-4 w-4" aria-hidden="true" />
            Edit Details
          </button>
          <button
            type="button"
            onClick={handleToggleStatus}
            disabled={busy !== null}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-semibold disabled:opacity-50 ${
              student.status === 'active'
                ? 'border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100'
                : 'border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
            }`}
          >
            {student.status === 'active' ? (
              <>
                <Ban className="h-4 w-4" aria-hidden="true" />
                Deactivate ID
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Activate ID
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => setConfirmDelete(true)}
            disabled={busy !== null}
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-white px-3.5 py-2 text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-50"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Delete
          </button>
        </div>
      </div>

      {message && (
        <div className="no-print rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          {message}
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="no-print rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      <div className="grid items-start gap-8 lg:grid-cols-[auto_1fr]">
        <div className="print-only-card-container flex justify-center">
          <div className="overflow-hidden rounded-md border border-slate-200 shadow-lg">
            <StudentIdCard ref={cardRef} student={student} />
          </div>
        </div>

        <div className="no-print space-y-6 rounded-xl border border-slate-200 bg-white p-6">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#0b1f4d]">
              {student.fullName}
            </h1>
            <p className="mt-1 font-mono text-sm font-semibold text-[#0891b2] tabular-nums">
              {student.rollNumber}
            </p>
          </div>

          <dl className="grid gap-4 border-t border-b border-slate-200 py-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium text-slate-500">Father&apos;s Name</dt>
              <dd className="mt-0.5 font-medium text-slate-900">{student.fatherName || '—'}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Course</dt>
              <dd className="mt-0.5 font-medium text-slate-900">{student.course}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Contact Number</dt>
              <dd className="mt-0.5 font-mono font-medium text-slate-900 tabular-nums">
                {student.contactNumber}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">ID Status</dt>
              <dd
                className={`mt-0.5 font-semibold ${
                  student.status === 'active' ? 'text-emerald-700' : 'text-amber-700'
                }`}
              >
                {student.status === 'active' ? 'Active' : 'Disabled'}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Application ID</dt>
              <dd className="mt-0.5 font-mono text-xs font-semibold text-[#0b1f4d]">
                {student.applicationId || '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Payment Status</dt>
              <dd className="mt-0.5">
                <span
                  className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-semibold ${paymentMeta.badgeClass}`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${paymentMeta.dotClass}`} />
                  {paymentMeta.label}
                </span>
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Stored Card Status</dt>
              <dd className="mt-0.5 text-slate-800">
                {student.idCardURL ? 'Saved in Neon PostgreSQL' : 'Not yet archived'}
              </dd>
            </div>
          </dl>

          {!cardUnlocked ? (
            <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-4 text-sm text-amber-900">
              <div className="flex items-start gap-2.5">
                <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div>
                  <p className="font-bold">ID Card Generation Locked</p>
                  <p className="mt-1 text-xs text-amber-800">
                    This student registered under the ₹100 UPI payment workflow. Manually verify
                    the payment before downloading, printing, or generating the official ID card.
                  </p>
                  <button
                    type="button"
                    onClick={() => onNavigate({ page: 'admin-payments' })}
                    className="mt-3 rounded-lg bg-[#0b1f4d] px-4 py-2 text-xs font-semibold text-white hover:bg-[#112d6e]"
                  >
                    Open Payment Verification
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                onClick={handlePng}
                disabled={busy !== null}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#0b1f4d] px-4 py-2 text-sm font-semibold text-white hover:bg-[#112d6e] disabled:opacity-60"
              >
                {busy === 'png' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                Download PNG
              </button>
              <button
                type="button"
                onClick={handlePdf}
                disabled={busy !== null}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#0b1f4d] bg-white px-4 py-2 text-sm font-semibold text-[#0b1f4d] hover:bg-slate-50 disabled:opacity-60"
              >
                {busy === 'pdf' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FileDown className="h-4 w-4" />
                )}
                Single-Page PDF
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Printer className="h-4 w-4" />
                Print CR80
              </button>
              <button
                type="button"
                onClick={handleRegenerateCard}
                disabled={busy !== null}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#0891b2] bg-white px-4 py-2 text-sm font-semibold text-[#0891b2] hover:bg-[#f0f9ff] disabled:opacity-60"
              >
                {busy === 'regen' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                Regenerate &amp; Save
              </button>
            </div>
          )}
        </div>
      </div>

      {editing && (
        <EditStudentModal
          student={student}
          onClose={() => setEditing(false)}
          onSaved={(updated) => {
            onStudentUpdated(updated);
            setEditing(false);
            setMessage('Student details updated. Click "Regenerate & Save" to update the stored card PNG.');
          }}
        />
      )}

      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h2 className="font-display text-lg font-bold text-[#0b1f4d]">
              Delete Student Record?
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              Permanently delete <strong>{student.fullName}</strong> and remove their stored photograph and ID card?
            </p>
            <div className="mt-5 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDelete}
                disabled={busy === 'delete'}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
