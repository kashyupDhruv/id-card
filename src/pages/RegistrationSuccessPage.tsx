import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Loader2, ShieldCheck, UserPlus } from 'lucide-react';
import { StudentIdCard } from '../components/StudentIdCard';
import { parseFriendlyError } from '../lib/api';
import { uploadIdCardPng } from '../services/studentService';
import type { AppRoute, StudentRecord } from '../types/student';
import { captureIdCardPngDataUrl, dataUrlToBlob } from '../utils/idCardExport';
import { isIdCardUnlocked } from '../utils/payment';

interface RegistrationSuccessPageProps {
  student: StudentRecord;
  isAdmin: boolean;
  onNavigate: (route: AppRoute) => void;
  onUpdateStudent: (updated: StudentRecord) => void;
}

export function RegistrationSuccessPage({
  student,
  isAdmin,
  onNavigate,
  onUpdateStudent,
}: RegistrationSuccessPageProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const uploadedOnceRef = useRef(false);

  const [uploadState, setUploadState] = useState<'idle' | 'saving' | 'saved' | 'error'>(
    student.idCardURL ? 'saved' : 'idle',
  );
  const [uploadError, setUploadError] = useState<string | null>(null);

  // Archive the generated CR80 PNG silently only for authenticated admins on unlocked records.
  useEffect(() => {
    if (
      !isAdmin ||
      !isIdCardUnlocked(student.paymentStatus) ||
      student.idCardURL ||
      uploadedOnceRef.current ||
      !cardRef.current
    ) {
      return;
    }
    uploadedOnceRef.current = true;
    let cancelled = false;

    async function generateAndStore() {
      if (!cardRef.current) return;
      setUploadState('saving');
      setUploadError(null);
      try {
        await new Promise((r) => setTimeout(r, 350));
        if (cancelled || !cardRef.current) return;
        const dataUrl = await captureIdCardPngDataUrl(cardRef.current);
        const pngBlob = dataUrlToBlob(dataUrl);
        const storageUrl = await uploadIdCardPng(student.id, student.rollNumber, pngBlob);
        if (!cancelled) {
          setUploadState('saved');
          onUpdateStudent({ ...student, idCardURL: storageUrl });
        }
      } catch (error) {
        if (!cancelled) {
          setUploadState('error');
          setUploadError(parseFriendlyError(error));
        }
      }
    }

    void generateAndStore();
    return () => {
      cancelled = true;
    };
  }, [student, onUpdateStudent]);

  return (
    <div className="mx-auto max-w-2xl px-4 py-12 sm:px-6 sm:py-16">
      {/* Offscreen capture surface so the PNG is archived for the admin while staying hidden from students and print */}
      <div
        aria-hidden="true"
        className="no-print pointer-events-none fixed -left-[9999px] top-0 overflow-hidden"
      >
        <StudentIdCard ref={cardRef} student={student} />
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200">
            <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
          </div>
          <h1 className="mt-4 font-display text-2xl font-bold text-[#0b1f4d]">
            Registration Submitted
          </h1>
          <p className="mt-2 max-w-md text-sm text-slate-600">
            Your student details have been saved successfully. Only the institute administrator
            can download, print, and issue your official Student ID card.
          </p>
        </div>

        <dl className="mt-7 grid gap-4 rounded-lg border border-slate-200 bg-slate-50/70 p-5 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs font-medium text-slate-500">Full Name</dt>
            <dd className="mt-0.5 font-semibold text-[#0b1f4d]">{student.fullName}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Father&apos;s Name</dt>
            <dd className="mt-0.5 font-semibold text-slate-900">{student.fatherName || '—'}</dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Roll No.</dt>
            <dd className="mt-0.5 font-mono font-semibold text-[#0891b2] tabular-nums">
              {student.rollNumber}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-slate-500">Contact Number</dt>
            <dd className="mt-0.5 font-mono text-slate-900 tabular-nums">
              {student.contactNumber}
            </dd>
          </div>
          <div className="sm:col-span-2">
            <dt className="text-xs font-medium text-slate-500">Course</dt>
            <dd className="mt-0.5 font-medium text-slate-900">{student.course}</dd>
          </div>
        </dl>

        <div className="mt-5 flex items-center justify-center gap-2 text-xs text-slate-600">
          {uploadState === 'saving' && (
            <>
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0891b2]" aria-hidden="true" />
              <span>Saving ID card copy for administrator review...</span>
            </>
          )}
          {uploadState === 'saved' && (
            <>
              <ShieldCheck className="h-4 w-4 text-emerald-700" aria-hidden="true" />
              <span className="font-medium text-emerald-700">
                Sent to administrator for ID card issuance.
              </span>
            </>
          )}
          {uploadState === 'error' && uploadError && (
            <span className="text-amber-700">
              Registration saved. The administrator can generate your ID card directly from the Admin panel.
            </span>
          )}
        </div>

        <div className="mt-7 flex flex-wrap items-center justify-center gap-3 border-t border-slate-100 pt-6">
          <button
            type="button"
            onClick={() => onNavigate({ page: 'register' })}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0b1f4d] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#112d6e]"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            Register Another Student
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={() =>
                onNavigate({ page: 'admin-student-detail', studentId: student.id })
              }
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#0b1f4d] bg-white px-5 py-2.5 text-sm font-semibold text-[#0b1f4d] transition-colors hover:bg-slate-50"
            >
              Open in Admin Panel
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
