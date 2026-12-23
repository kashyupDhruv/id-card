import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileDown,
  Loader2,
  Printer,
  UserPlus,
} from 'lucide-react';
import { StudentIdCard } from '../components/StudentIdCard';
import { ID_CARD_SPEC } from '../constants/institute';
import { parseFriendlyError } from '../lib/firebase';
import { attachIdCardUrl, uploadIdCardPng } from '../services/studentService';
import type { AppRoute, StudentRecord } from '../types/student';
import {
  captureIdCardPngDataUrl,
  dataUrlToBlob,
  downloadIdCardPdfFromElement,
  downloadIdCardPngFromElement,
} from '../utils/idCardExport';

interface RegistrationSuccessPageProps {
  student: StudentRecord;
  onNavigate: (route: AppRoute) => void;
  onUpdateStudent: (updated: StudentRecord) => void;
}

export function RegistrationSuccessPage({
  student,
  onNavigate,
  onUpdateStudent,
}: RegistrationSuccessPageProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const uploadedOnceRef = useRef(false);

  const [uploadState, setUploadState] = useState<'idle' | 'saving' | 'saved' | 'error'>(
    student.idCardURL ? 'saved' : 'idle',
  );
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'png' | 'pdf' | null>(null);

  // Automatically generate PNG and save it to Firebase Storage + Firestore once ready
  useEffect(() => {
    if (student.idCardURL || uploadedOnceRef.current || !cardRef.current) {
      return;
    }
    uploadedOnceRef.current = true;
    let cancelled = false;

    async function generateAndStore() {
      if (!cardRef.current) return;
      setUploadState('saving');
      setUploadError(null);
      try {
        // Brief pause so images paint before capture
        await new Promise((r) => setTimeout(r, 350));
        if (cancelled || !cardRef.current) return;
        const dataUrl = await captureIdCardPngDataUrl(cardRef.current);
        const pngBlob = dataUrlToBlob(dataUrl);
        const storageUrl = await uploadIdCardPng(student.id, student.rollNumber, pngBlob);
        await attachIdCardUrl(student.id, storageUrl);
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

  async function handleDownloadPng() {
    if (!cardRef.current) return;
    setBusyAction('png');
    try {
      await downloadIdCardPngFromElement(cardRef.current, student.rollNumber);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDownloadPdf() {
    if (!cardRef.current) return;
    setBusyAction('pdf');
    try {
      await downloadIdCardPdfFromElement(cardRef.current, student.rollNumber);
    } finally {
      setBusyAction(null);
    }
  }

  function handlePrint() {
    window.print();
  }

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
      <div className="no-print mb-8 rounded-xl border border-emerald-200 bg-emerald-50/70 p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-700" aria-hidden="true" />
            <div>
              <h1 className="font-display text-2xl font-bold text-[#0b1f4d]">
                Registration Successful
              </h1>
              <p className="mt-1 text-sm text-slate-700">
                Student record saved and unique roll number allocated:{' '}
                <strong className="font-mono font-semibold text-[#0b1f4d] tabular-nums">
                  {student.rollNumber}
                </strong>
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => onNavigate({ page: 'register' })}
            className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-emerald-300 bg-white px-4 py-2 text-sm font-semibold text-[#0b1f4d] hover:bg-emerald-50 whitespace-nowrap shrink-0"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            Register Another
          </button>
        </div>
      </div>

      <div className="grid items-start gap-8 md:grid-cols-[auto_1fr]">
        {/* Centralized Single-Sided Card (also becomes print root) */}
        <div className="print-only-card-container flex justify-center">
          <div className="overflow-hidden rounded-md border border-slate-200 shadow-lg">
            <StudentIdCard ref={cardRef} student={student} />
          </div>
        </div>

        {/* Actions & Details */}
        <div className="no-print space-y-6 rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0b1f4d]">
              Download Your Student ID Card
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Official single-sided CR80 portrait card ({ID_CARD_SPEC.widthMm}mm ×{' '}
              {ID_CARD_SPEC.heightMm}mm).
            </p>
          </div>

          <dl className="grid gap-3 border-t border-b border-slate-200 py-4 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium text-slate-500">Full Name</dt>
              <dd className="mt-0.5 font-semibold text-[#0b1f4d]">{student.fullName}</dd>
            </div>
            <div>
              <dt className="text-xs font-medium text-slate-500">Roll Number</dt>
              <dd className="mt-0.5 font-mono font-semibold text-[#0891b2] tabular-nums">
                {student.rollNumber}
              </dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs font-medium text-slate-500">Course</dt>
              <dd className="mt-0.5 font-medium text-slate-900">{student.course}</dd>
            </div>
          </dl>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={handleDownloadPng}
              disabled={busyAction !== null}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0b1f4d] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#112d6e] disabled:opacity-60"
            >
              {busyAction === 'png' ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4" aria-hidden="true" />
              )}
              Download PNG
            </button>

            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={busyAction !== null}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-[#0b1f4d] bg-white px-5 py-2.5 text-sm font-semibold text-[#0b1f4d] transition-colors hover:bg-slate-50 disabled:opacity-60"
            >
              {busyAction === 'pdf' ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <FileDown className="h-4 w-4" aria-hidden="true" />
              )}
              Download Single-Page PDF
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              Print CR80 Card
            </button>
          </div>

          <div className="border-t border-slate-100 pt-4 text-xs text-slate-600">
            {uploadState === 'saving' && (
              <span className="inline-flex items-center gap-2 text-slate-600">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0891b2]" aria-hidden="true" />
                Archiving generated PNG to Firebase Storage...
              </span>
            )}
            {uploadState === 'saved' && (
              <span className="text-emerald-700 font-medium">
                Generated ID card PNG saved to cloud storage.
              </span>
            )}
            {uploadState === 'error' && uploadError && (
              <span className="text-amber-700">
                Cloud archive note: {uploadError} You can still download PNG/PDF or print directly from this screen.
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
