import { useRef, useState } from 'react';
import { ArrowLeft, Download, FileDown, Loader2, Lock, Printer } from 'lucide-react';
import { StudentIdCard } from '../components/StudentIdCard';
import { ID_CARD_SPEC } from '../constants/institute';
import type { StudentRecord } from '../types/student';
import {
  downloadIdCardPdfFromElement,
  downloadIdCardPngFromElement,
} from '../utils/idCardExport';
import { getPaymentStatusMeta, isIdCardUnlocked } from '../utils/payment';

interface IdCardPreviewPageProps {
  student: StudentRecord;
  onBack: () => void;
  onOpenPayments?: () => void;
}

export function IdCardPreviewPage({ student, onBack, onOpenPayments }: IdCardPreviewPageProps) {
  const cardRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<'png' | 'pdf' | null>(null);
  const unlocked = isIdCardUnlocked(student.paymentStatus);
  const statusMeta = getPaymentStatusMeta(student.paymentStatus);

  if (!unlocked) {
    return (
      <div className="mx-auto max-w-lg px-4 py-16 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-50 text-amber-700 ring-1 ring-amber-200">
          <Lock className="h-7 w-7" aria-hidden="true" />
        </div>
        <h1 className="mt-4 font-display text-xl font-bold text-[#0b1f4d]">
          ID Card Locked — Payment Verification Required
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          <strong>{student.fullName}</strong> ({student.rollNumber}) currently has payment status{' '}
          <span className={`inline-flex rounded px-2 py-0.5 text-xs font-semibold ${statusMeta.badgeClass}`}>
            {statusMeta.label}
          </span>
          . Verify the ₹100 UPI payment in Payment Verification before generating, downloading, or
          printing this ID card.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Back
          </button>
          {onOpenPayments && (
            <button
              type="button"
              onClick={onOpenPayments}
              className="rounded-lg bg-[#0b1f4d] px-4 py-2 text-sm font-semibold text-white hover:bg-[#112d6e]"
            >
              Open Payment Verification
            </button>
          )}
        </div>
      </div>
    );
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

  return (
    <div className="mx-auto max-w-4xl px-4 py-10 sm:px-6">
      <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-semibold text-slate-600 hover:text-[#0b1f4d]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back
        </button>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={handlePng}
            disabled={busy !== null}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#0b1f4d] px-4 py-2 text-sm font-semibold text-white hover:bg-[#112d6e] disabled:opacity-60"
          >
            {busy === 'png' ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Download className="h-4 w-4" aria-hidden="true" />
            )}
            PNG
          </button>
          <button
            type="button"
            onClick={handlePdf}
            disabled={busy !== null}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#0b1f4d] bg-white px-4 py-2 text-sm font-semibold text-[#0b1f4d] hover:bg-slate-50 disabled:opacity-60"
          >
            {busy === 'pdf' ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <FileDown className="h-4 w-4" aria-hidden="true" />
            )}
            PDF
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
          >
            <Printer className="h-4 w-4" aria-hidden="true" />
            Print CR80
          </button>
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white p-8 shadow-sm text-center">
        <p className="no-print mb-5 text-xs font-medium text-slate-500 font-mono tabular-nums">
          CR80 Single-Sided Portrait · {ID_CARD_SPEC.widthMm}mm × {ID_CARD_SPEC.heightMm}mm · {student.rollNumber}
        </p>
        <div className="print-only-card-container flex justify-center">
          <div className="overflow-hidden rounded-md border border-slate-200 shadow-lg">
            <StudentIdCard ref={cardRef} student={student} />
          </div>
        </div>
      </div>
    </div>
  );
}
