import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FolderArchive,
  Loader2,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { StudentIdCard } from './StudentIdCard';
import { COURSES } from '../constants/institute';
import { parseFriendlyError } from '../lib/api';
import {
  exportStudentsToZipArchives,
  fetchAllEligibleStudentsPaginated,
  fetchExportMeta,
  fetchExportStudentsPage,
  imageBlobToSinglePageCr80PdfBlob,
  type BulkExportProgress,
} from '../services/bulkExportService';
import type { StudentRecord } from '../types/student';
import {
  DEFAULT_ZIP_CHUNK_SIZE,
  formatBatchLabel,
  type ExportFailureItem,
  type ExportFilterParams,
  type ExportMetaResponse,
  type ExportStudentItem,
} from '../utils/bulkExport';
import { captureIdCardPngDataUrl, dataUrlToBlob } from '../utils/idCardExport';

interface BulkExportModalProps {
  onClose: () => void;
}

function toStudentRecordForCard(item: ExportStudentItem): StudentRecord {
  return {
    id: item.id,
    applicationId: item.applicationId,
    fullName: item.fullName,
    fatherName: item.fatherName,
    course: item.course as StudentRecord['course'],
    contactNumber: item.contactNumber,
    rollNumber: item.rollNumber,
    photographURL: item.photographURL,
    idCardURL: item.idCardURL,
    status: item.status,
    paymentStatus:
      item.paymentStatus === 'VERIFIED' ||
      item.paymentStatus === 'FREE_ADMIN' ||
      item.paymentStatus === 'REJECTED' ||
      item.paymentStatus === 'VERIFICATION_PENDING' ||
      item.paymentStatus === 'PROOF_SUBMITTED'
        ? item.paymentStatus
        : 'UNPAID',
    paymentRequired: item.paymentStatus !== 'FREE_ADMIN',
    createdByAdmin: item.paymentStatus === 'FREE_ADMIN',
    createdAt: item.createdAt ? new Date(item.createdAt) : null,
    updatedAt: null,
  };
}

export function BulkExportModal({ onClose }: BulkExportModalProps) {
  const [meta, setMeta] = useState<ExportMetaResponse | null>(null);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [metaLoading, setMetaLoading] = useState(true);

  const [course, setCourse] = useState('all');
  const [batch, setBatch] = useState('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const [previewCount, setPreviewCount] = useState<number | null>(null);
  const [previewMissingCount, setPreviewMissingCount] = useState(0);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [exporting, setExporting] = useState(false);
  const [progress, setProgress] = useState<BulkExportProgress | null>(null);
  const [failures, setFailures] = useState<ExportFailureItem[]>([]);
  const [exportError, setExportError] = useState<string | null>(null);
  const [completedSummary, setCompletedSummary] = useState<{
    totalEligible: number;
    exportedCount: number;
    failedCount: number;
    downloadedFiles: string[];
    cancelled: boolean;
  } | null>(null);

  const [fallbackStudent, setFallbackStudent] = useState<StudentRecord | null>(null);
  const fallbackCardRef = useRef<HTMLDivElement>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  const currentFilters: ExportFilterParams = {
    course,
    batch,
    from: fromDate,
    to: toDate,
  };

  // Load initial read-only metadata
  useEffect(() => {
    let active = true;
    async function load() {
      setMetaLoading(true);
      setMetaError(null);
      try {
        const result = await fetchExportMeta();
        if (active) {
          setMeta(result);
        }
      } catch (err) {
        if (active) setMetaError(parseFriendlyError(err));
      } finally {
        if (active) setMetaLoading(false);
      }
    }
    void load();
    return () => {
      active = false;
      abortControllerRef.current?.abort();
    };
  }, []);

  // Refresh live eligible count when filters change (pure read-only pageSize=1 check)
  useEffect(() => {
    let active = true;
    async function checkCount() {
      setPreviewLoading(true);
      setExportError(null);
      try {
        const page = await fetchExportStudentsPage(
          { course, batch, from: fromDate, to: toDate },
          1,
          1,
        );
        if (active) {
          setPreviewCount(page.total);
          setPreviewMissingCount(page.approvedWithoutCard);
        }
      } catch (err) {
        if (active) {
          setPreviewCount(null);
          setExportError(parseFriendlyError(err));
        }
      } finally {
        if (active) setPreviewLoading(false);
      }
    }
    void checkCount();
    return () => {
      active = false;
    };
  }, [course, batch, fromDate, toDate]);

  // Fallback renderer using the exact existing StudentIdCard component if an archived image fails to fetch
  const renderFallbackPdf = useCallback(async (item: ExportStudentItem): Promise<Blob> => {
    setFallbackStudent(toStudentRecordForCard(item));
    await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
    await new Promise((r) => setTimeout(r, 120));
    if (!fallbackCardRef.current) {
      throw new Error('Fallback card renderer unavailable.');
    }
    const pngDataUrl = await captureIdCardPngDataUrl(fallbackCardRef.current);
    const pngBlob = dataUrlToBlob(pngDataUrl);
    return imageBlobToSinglePageCr80PdfBlob(pngBlob);
  }, []);

  async function runExport(studentsToExport?: ExportStudentItem[], isRetry = false) {
    setExportError(null);
    setCompletedSummary(null);
    setFailures([]);
    setExporting(true);

    const controller = new AbortController();
    abortControllerRef.current = controller;

    try {
      let targetStudents = studentsToExport;
      if (!targetStudents) {
        setProgress({
          phase: 'fetching',
          totalEligible: previewCount ?? 0,
          processed: 0,
          exported: 0,
          failed: 0,
          currentPart: 1,
          totalParts: 1,
          currentStudentName: '',
          downloadedFiles: [],
        });

        const fetched = await fetchAllEligibleStudentsPaginated(currentFilters, {
          signal: controller.signal,
          onPageLoaded: (loaded, total) => {
            setProgress({
              phase: 'fetching',
              totalEligible: total,
              processed: loaded,
              exported: 0,
              failed: 0,
              currentPart: 1,
              totalParts: Math.max(1, Math.ceil(total / DEFAULT_ZIP_CHUNK_SIZE)),
              currentStudentName: '',
              downloadedFiles: [],
            });
          },
        });
        targetStudents = fetched.students;
      }

      if (controller.signal.aborted) {
        setCompletedSummary({
          totalEligible: targetStudents.length,
          exportedCount: 0,
          failedCount: 0,
          downloadedFiles: [],
          cancelled: true,
        });
        return;
      }

      if (targetStudents.length === 0) {
        setExportError('No approved students with generated ID cards match your selected filters.');
        return;
      }

      const result = await exportStudentsToZipArchives(targetStudents, {
        chunkSize: DEFAULT_ZIP_CHUNK_SIZE,
        isRetry,
        signal: controller.signal,
        onProgress: setProgress,
        renderFallbackPdf,
      });

      setFailures(result.failures);
      setCompletedSummary({
        totalEligible: result.totalEligible,
        exportedCount: result.exportedCount,
        failedCount: result.failures.length,
        downloadedFiles: result.downloadedFiles,
        cancelled: result.cancelled,
      });
    } catch (error) {
      setExportError(parseFriendlyError(error));
    } finally {
      setFallbackStudent(null);
      setExporting(false);
      abortControllerRef.current = null;
    }
  }

  function handleCancelExport() {
    abortControllerRef.current?.abort();
  }

  const expectedParts =
    previewCount && previewCount > 0 ? Math.ceil(previewCount / DEFAULT_ZIP_CHUNK_SIZE) : 1;

  const progressPercent =
    progress && progress.totalEligible > 0
      ? Math.min(100, Math.round((progress.processed / progress.totalEligible) * 100))
      : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-export-title"
    >
      {/* Hidden offscreen fallback renderer using the exact existing StudentIdCard design */}
      {fallbackStudent && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed -left-[9999px] top-0 overflow-hidden"
        >
          <StudentIdCard ref={fallbackCardRef} student={fallbackStudent} />
        </div>
      )}

      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
        {/* Modal Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 bg-slate-50/70 px-6 py-4">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0b1f4d] text-white">
              <FolderArchive className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <h2 id="bulk-export-title" className="font-display text-lg font-bold text-[#0b1f4d]">
                Download All ID Cards (ZIP)
              </h2>
              <p className="mt-0.5 text-xs text-slate-600">
                Packages approved students&apos; generated CR80 PDF cards and{' '}
                <span className="font-mono">Student_Records.csv</span> into a ZIP archive.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              if (exporting) handleCancelExport();
              onClose();
            }}
            aria-label="Close bulk export dialog"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200/70 hover:text-slate-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
          {/* Read-only notice */}
          <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-900">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" aria-hidden="true" />
            <p>
              <strong>Read-Only Export:</strong> Never modifies, deletes, or overwrites existing
              student records, photos, payment statuses, or ID card designs. Sensitive data
              (passwords, UPI details, screenshots) is excluded from the CSV.
            </p>
          </div>

          {metaError && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <p>{metaError}</p>
            </div>
          )}

          {/* Filter Controls */}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="export-course-filter"
                className="block text-xs font-semibold text-slate-700"
              >
                Course
              </label>
              <select
                id="export-course-filter"
                value={course}
                onChange={(e) => setCourse(e.target.value)}
                disabled={exporting}
                className="mt-1 block min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2] disabled:bg-slate-100"
              >
                <option value="all">All Approved Courses</option>
                {COURSES.map((c) => {
                  const found = meta?.courses.find((mc) => mc.course === c);
                  return (
                    <option key={c} value={c}>
                      {c} {found ? `(${found.eligibleCount})` : '(0)'}
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <label
                htmlFor="export-batch-filter"
                className="block text-xs font-semibold text-slate-700"
              >
                Batch (Registration Month)
              </label>
              <select
                id="export-batch-filter"
                value={batch}
                onChange={(e) => setBatch(e.target.value)}
                disabled={exporting || metaLoading}
                className="mt-1 block min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2] disabled:bg-slate-100"
              >
                <option value="all">All Batches</option>
                {(meta?.batches ?? []).map((b) => (
                  <option key={b.batch} value={b.batch}>
                    {formatBatchLabel(b.batch)} ({b.eligibleCount} eligible)
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="export-from-date"
                className="block text-xs font-semibold text-slate-700"
              >
                From Date
              </label>
              <input
                id="export-from-date"
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                disabled={exporting}
                className="mt-1 block min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2] disabled:bg-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="export-to-date"
                className="block text-xs font-semibold text-slate-700"
              >
                To Date
              </label>
              <input
                id="export-to-date"
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                disabled={exporting}
                className="mt-1 block min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2] disabled:bg-slate-100"
              />
            </div>
          </div>

          {/* Live Eligibility Summary Cards */}
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <p className="text-[11px] font-medium text-slate-500">Total Eligible ID Cards</p>
              <p className="mt-1 font-mono text-2xl font-bold text-[#0b1f4d] tabular-nums">
                {previewLoading ? '—' : (previewCount ?? 0)}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <p className="text-[11px] font-medium text-slate-500">Successfully Exported</p>
              <p className="mt-1 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
                {progress ? progress.exported : completedSummary?.exportedCount ?? 0}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
              <p className="text-[11px] font-medium text-slate-500">Failed Export Count</p>
              <p
                className={`mt-1 font-mono text-2xl font-bold tabular-nums ${
                  (progress?.failed ?? failures.length) > 0 ? 'text-red-600' : 'text-slate-700'
                }`}
              >
                {progress ? progress.failed : failures.length}
              </p>
            </div>
          </div>

          {previewMissingCount > 0 && !exporting && !completedSummary && (
            <p className="rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs text-amber-900">
              <strong>{previewMissingCount}</strong> approved active student
              {previewMissingCount === 1 ? ' does' : 's do'} not have an archived ID card image yet
              and {previewMissingCount === 1 ? 'is' : 'are'} excluded until generated from ID Cards.
            </p>
          )}

          {expectedParts > 1 && !exporting && !completedSummary && (
            <p className="rounded-lg border border-[#0891b2]/30 bg-[#f0f9ff] px-3.5 py-2.5 text-xs text-[#0b1f4d]">
              Large dataset detected: export will automatically split into{' '}
              <strong>{expectedParts}</strong> ZIP archives ({DEFAULT_ZIP_CHUNK_SIZE} cards per
              ZIP) to keep memory usage safe.
            </p>
          )}

          {/* Live Progress Bar */}
          {exporting && progress && (
            <div className="space-y-2 rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-2 font-semibold text-[#0b1f4d]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-[#0891b2]" />
                  {progress.phase === 'fetching' && 'Fetching eligible records (paginated)...'}
                  {progress.phase === 'packaging' &&
                    `Packaging part ${progress.currentPart} of ${progress.totalParts}: ${progress.currentStudentName}`}
                  {progress.phase === 'zipping' &&
                    `Compressing ZIP archive (${progress.currentPart}/${progress.totalParts})...`}
                </span>
                <span className="font-mono font-semibold text-[#0891b2] tabular-nums">
                  {progressPercent}%
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-[#0891b2] transition-all duration-150"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
              <p className="text-[11px] text-slate-500 tabular-nums">
                Processed {progress.processed} of {progress.totalEligible} cards ·{' '}
                {progress.exported} exported · {progress.failed} failed
              </p>
            </div>
          )}

          {exportError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <p>{exportError}</p>
            </div>
          )}

          {/* Completion Summary */}
          {completedSummary && !exporting && (
            <div
              className={`rounded-xl border p-4 text-xs ${
                completedSummary.cancelled
                  ? 'border-amber-200 bg-amber-50/70 text-amber-900'
                  : completedSummary.failedCount > 0
                    ? 'border-amber-200 bg-amber-50/70 text-amber-900'
                    : 'border-emerald-200 bg-emerald-50/70 text-emerald-900'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {completedSummary.cancelled || completedSummary.failedCount > 0 ? (
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                ) : (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                )}
                <div className="space-y-1">
                  <p className="font-semibold">
                    {completedSummary.cancelled
                      ? 'Export cancelled.'
                      : completedSummary.failedCount > 0
                        ? `Export finished with ${completedSummary.failedCount} failed card(s).`
                        : 'Bulk ID card ZIP export completed successfully.'}
                  </p>
                  <p className="tabular-nums">
                    Exported {completedSummary.exportedCount} of {completedSummary.totalEligible}{' '}
                    eligible ID cards.
                  </p>
                  {completedSummary.downloadedFiles.length > 0 && (
                    <p className="font-mono text-[11px]">
                      Downloaded: {completedSummary.downloadedFiles.join(', ')}
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* Failure Report + Retry */}
          {failures.length > 0 && !exporting && (
            <div className="overflow-hidden rounded-xl border border-red-200 bg-white">
              <div className="flex items-center justify-between gap-2 border-b border-red-200 bg-red-50/70 px-4 py-2.5">
                <p className="text-xs font-bold text-red-900">
                  Failed Export Report ({failures.length})
                </p>
                <button
                  type="button"
                  onClick={() =>
                    void runExport(
                      failures.map((f) => f.student),
                      true,
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-red-700"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  Retry Failed Exports
                </button>
              </div>
              <div className="max-h-44 overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Student ID</th>
                      <th className="px-3 py-2">Roll No.</th>
                      <th className="px-3 py-2">Name</th>
                      <th className="px-3 py-2">Reason</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {failures.map((item) => (
                      <tr key={item.student.id}>
                        <td className="px-3 py-2 font-mono text-[11px] text-slate-600">
                          {item.student.id}
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-[#0891b2]">
                          {item.student.rollNumber}
                        </td>
                        <td className="px-3 py-2 font-medium text-[#0b1f4d]">
                          {item.student.fullName}
                        </td>
                        <td className="px-3 py-2 text-red-700">{item.reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 bg-slate-50/70 px-6 py-3.5">
          <p className="text-[11px] text-slate-500 font-mono">
            Structure: Student_ID_Cards/Student_001.pdf + Student_Records.csv
          </p>
          <div className="flex items-center gap-2.5">
            {exporting ? (
              <button
                type="button"
                onClick={handleCancelExport}
                className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-semibold text-red-700 hover:bg-red-50"
              >
                Cancel Export
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex min-h-[40px] items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => void runExport()}
                  disabled={previewLoading || !previewCount || previewCount === 0}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#0b1f4d] px-4 py-2 text-sm font-semibold text-white hover:bg-[#112d6e] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  Start ZIP Export ({previewCount ?? 0})
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
