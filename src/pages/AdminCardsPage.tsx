import { useRef, useState } from 'react';
import {
  Download,
  Eye,
  FileDown,
  Loader2,
  Printer,
  RefreshCw,
  Search,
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

interface AdminCardsPageProps {
  students: StudentRecord[];
  loading: boolean;
  onNavigate: (route: AppRoute) => void;
  onStudentUpdated: (updated: StudentRecord) => void;
}

function CardGalleryItem({
  student,
  onNavigate,
  onStudentUpdated,
}: {
  student: StudentRecord;
  onNavigate: (route: AppRoute) => void;
  onStudentUpdated: (updated: StudentRecord) => void;
}) {
  const hiddenExportRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<'png' | 'pdf' | 'regen' | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  async function handlePng() {
    if (!hiddenExportRef.current) return;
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
    if (!hiddenExportRef.current) return;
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
    if (!hiddenExportRef.current) return;
    setBusy('regen');
    setNotice(null);
    try {
      const dataUrl = await captureIdCardPngDataUrl(hiddenExportRef.current);
      const url = await uploadIdCardPng(student.id, student.rollNumber, dataUrlToBlob(dataUrl));
      await attachIdCardUrl(student.id, url);
      onStudentUpdated({ ...student, idCardURL: url, updatedAt: new Date() });
      setNotice('Saved to storage.');
    } catch (e) {
      setNotice(parseFriendlyError(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="flex flex-col rounded-xl border border-slate-200 bg-white p-4">
      {/* Offscreen full-scale export source using the SAME centralized StudentIdCard */}
      <div className="fixed -left-[9999px] top-0 pointer-events-none" aria-hidden="true">
        <StudentIdCard ref={hiddenExportRef} student={student} />
      </div>

      {/* Scaled Preview */}
      <div className="flex justify-center">
        <div className="overflow-hidden rounded border border-slate-200 shadow-sm">
          <StudentIdCard student={student} scale={0.72} />
        </div>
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
        <p className="font-mono text-xs text-[#0891b2] tabular-nums">{student.rollNumber}</p>

        <div className="mt-3 grid grid-cols-5 gap-1.5">
          <button
            type="button"
            onClick={() => onNavigate({ page: 'preview', studentId: student.id })}
            title="Preview & Print"
            aria-label={`Preview ${student.fullName} ID card`}
            className="flex h-9 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            <Eye className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handlePng}
            disabled={busy !== null}
            title="Download PNG"
            aria-label={`Download PNG for ${student.fullName}`}
            className="flex h-9 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {busy === 'png' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={handlePdf}
            disabled={busy !== null}
            title="Download Single-Page PDF"
            aria-label={`Download PDF for ${student.fullName}`}
            className="flex h-9 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            {busy === 'pdf' ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileDown className="h-4 w-4" />}
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'preview', studentId: student.id })}
            title="Print CR80"
            aria-label={`Print CR80 card for ${student.fullName}`}
            className="flex h-9 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
          >
            <Printer className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={handleRegenerate}
            disabled={busy !== null}
            title="Regenerate & Archive"
            aria-label={`Regenerate ID card for ${student.fullName}`}
            className="flex h-9 items-center justify-center rounded-lg border border-[#0891b2]/50 text-[#0891b2] hover:bg-[#f0f9ff] disabled:opacity-50"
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
}: AdminCardsPageProps) {
  const [query, setQuery] = useState('');
  const filtered = students.filter((s) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      s.fullName.toLowerCase().includes(q) ||
      s.rollNumber.toLowerCase().includes(q) ||
      s.course.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0b1f4d]">
            ID Card Management
          </h1>
          <p className="mt-1 text-sm text-slate-600 font-mono tabular-nums">
            Single-sided CR80 ({ID_CARD_SPEC.widthMm}mm × {ID_CARD_SPEC.heightMm}mm portrait) · {filtered.length} cards
          </p>
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter by name or roll no..."
            aria-label="Filter ID cards"
            className="block min-h-[40px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
          />
        </div>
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
              onStudentUpdated={onStudentUpdated}
            />
          ))}
        </div>
      )}
    </div>
  );
}
