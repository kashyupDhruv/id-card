import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import { ID_CARD_SPEC } from '../constants/institute';
import { apiRequest } from '../lib/api';
import {
  buildStudentRecordsCsv,
  buildUniqueStudentCardFilenames,
  buildZipArchiveFilename,
  DEFAULT_ZIP_CHUNK_SIZE,
  EXPORT_PAGE_SIZE,
  planExportChunks,
  type ExportFailureItem,
  type ExportFilterParams,
  type ExportMetaResponse,
  type ExportStudentItem,
} from '../utils/bulkExport';

export interface ExportStudentsPageResponse {
  students: ExportStudentItem[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  approvedWithoutCard: number;
}

export interface BulkExportProgress {
  phase: 'fetching' | 'packaging' | 'zipping' | 'done' | 'cancelled';
  totalEligible: number;
  processed: number;
  exported: number;
  failed: number;
  currentPart: number;
  totalParts: number;
  currentStudentName: string;
  downloadedFiles: string[];
}

export interface BulkExportResult {
  totalEligible: number;
  exportedCount: number;
  failures: ExportFailureItem[];
  downloadedFiles: string[];
  cancelled: boolean;
}

export async function fetchExportMeta(): Promise<ExportMetaResponse> {
  return apiRequest<ExportMetaResponse>('/api/admin/export/meta', {
    requireAuth: true,
  });
}

export async function fetchExportStudentsPage(
  filters: ExportFilterParams,
  page = 1,
  pageSize = EXPORT_PAGE_SIZE,
): Promise<ExportStudentsPageResponse> {
  const params = new URLSearchParams();
  params.set('page', String(page));
  params.set('pageSize', String(pageSize));
  if (filters.course && filters.course !== 'all') params.set('course', filters.course);
  if (filters.batch && filters.batch !== 'all') params.set('batch', filters.batch);
  if (filters.from) params.set('from', filters.from);
  if (filters.to) params.set('to', filters.to);

  return apiRequest<ExportStudentsPageResponse>(`/api/admin/export/students?${params.toString()}`, {
    requireAuth: true,
  });
}

export async function fetchAllEligibleStudentsPaginated(
  filters: ExportFilterParams,
  options?: {
    signal?: AbortSignal;
    onPageLoaded?: (loadedSoFar: number, total: number) => void;
  },
): Promise<{ students: ExportStudentItem[]; approvedWithoutCard: number }> {
  const first = await fetchExportStudentsPage(filters, 1, EXPORT_PAGE_SIZE);
  const collected: ExportStudentItem[] = [...first.students];
  options?.onPageLoaded?.(collected.length, first.total);

  for (let page = 2; page <= first.totalPages; page += 1) {
    if (options?.signal?.aborted) break;
    const next = await fetchExportStudentsPage(filters, page, EXPORT_PAGE_SIZE);
    collected.push(...next.students);
    options?.onPageLoaded?.(collected.length, first.total);
  }

  return {
    students: collected,
    approvedWithoutCard: first.approvedWithoutCard,
  };
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read image data.'));
    reader.readAsDataURL(blob);
  });
}

function getPdfImageFormat(mimeType: string): 'PNG' | 'JPEG' | 'WEBP' {
  const lower = mimeType.toLowerCase();
  if (lower.includes('jpeg') || lower.includes('jpg')) return 'JPEG';
  if (lower.includes('webp')) return 'WEBP';
  return 'PNG';
}

/**
 * Converts an existing archived ID card image Blob into a strictly single-page
 * CR80 portrait PDF (54mm x 86mm). Never calls pdf.addPage().
 */
export async function imageBlobToSinglePageCr80PdfBlob(imageBlob: Blob): Promise<Blob> {
  if (!imageBlob || imageBlob.size === 0) {
    throw new Error('Archived ID card image is empty.');
  }
  const mime = imageBlob.type || 'image/png';
  if (!mime.startsWith('image/')) {
    throw new Error('Archived ID card file is not a valid image.');
  }
  const dataUrl = await blobToDataUrl(imageBlob);
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [ID_CARD_SPEC.widthMm, ID_CARD_SPEC.heightMm],
    compress: true,
  });

  pdf.addImage(
    dataUrl,
    getPdfImageFormat(mime),
    0,
    0,
    ID_CARD_SPEC.widthMm,
    ID_CARD_SPEC.heightMm,
    undefined,
    'FAST',
  );
  return pdf.output('blob');
}

function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = 'noopener';
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  // Immediately release temporary object URL from browser memory
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1500);
}

/**
 * Builds and downloads one or more ZIP archives (splitting automatically at chunkSize)
 * with strictly read-only image fetching and fault-tolerant per-card error handling.
 */
export async function exportStudentsToZipArchives(
  students: ExportStudentItem[],
  options: {
    chunkSize?: number;
    isRetry?: boolean;
    signal?: AbortSignal;
    onProgress?: (progress: BulkExportProgress) => void;
    renderFallbackPdf?: (student: ExportStudentItem) => Promise<Blob>;
  },
): Promise<BulkExportResult> {
  const chunkSize = options.chunkSize ?? DEFAULT_ZIP_CHUNK_SIZE;
  const chunks = planExportChunks(students, chunkSize);
  const totalEligible = students.length;
  const totalParts = chunks.length;

  let processed = 0;
  let exportedCount = 0;
  const failures: ExportFailureItem[] = [];
  const downloadedFiles: string[] = [];

  if (totalEligible === 0) {
    return {
      totalEligible: 0,
      exportedCount: 0,
      failures: [],
      downloadedFiles: [],
      cancelled: false,
    };
  }

  let globalOffset = 0;

  for (let partIdx = 0; partIdx < chunks.length; partIdx += 1) {
    if (options.signal?.aborted) {
      return {
        totalEligible,
        exportedCount,
        failures,
        downloadedFiles,
        cancelled: true,
      };
    }

    const partStudents = chunks[partIdx];
    const partNumber = partIdx + 1;
    const filenameMap = buildUniqueStudentCardFilenames(
      partStudents,
      globalOffset + 1,
      totalEligible,
    );
    globalOffset += partStudents.length;

    const zip = new JSZip();
    const cardsFolder = zip.folder('Student_ID_Cards');
    const exportedInThisPart: ExportStudentItem[] = [];

    for (const student of partStudents) {
      if (options.signal?.aborted) {
        return {
          totalEligible,
          exportedCount,
          failures,
          downloadedFiles,
          cancelled: true,
        };
      }

      options.onProgress?.({
        phase: 'packaging',
        totalEligible,
        processed,
        exported: exportedCount,
        failed: failures.length,
        currentPart: partNumber,
        totalParts,
        currentStudentName: student.fullName || student.rollNumber,
        downloadedFiles: [...downloadedFiles],
      });

      const pdfFileName = filenameMap.get(student.id) || `Student_${processed + 1}.pdf`;

      try {
        let pdfBlob: Blob;
        try {
          const response = await fetch(student.idCardURL, {
            method: 'GET',
            signal: options.signal,
            cache: 'no-store',
          });
          if (!response.ok) {
            throw new Error(`HTTP ${response.status} while fetching archived card.`);
          }
          const imgBlob = await response.blob();
          pdfBlob = await imageBlobToSinglePageCr80PdfBlob(imgBlob);
        } catch (primaryError) {
          if (options.signal?.aborted) throw primaryError;
          if (options.renderFallbackPdf) {
            pdfBlob = await options.renderFallbackPdf(student);
          } else {
            throw primaryError;
          }
        }

        cardsFolder?.file(pdfFileName, pdfBlob);
        exportedInThisPart.push(student);
        exportedCount += 1;
      } catch (error) {
        if (options.signal?.aborted) {
          return {
            totalEligible,
            exportedCount,
            failures,
            downloadedFiles,
            cancelled: true,
          };
        }
        const reason =
          error instanceof Error ? error.message : 'Unable to generate ID card PDF.';
        failures.push({ student, reason });
      } finally {
        processed += 1;
      }
    }

    if (exportedInThisPart.length > 0) {
      options.onProgress?.({
        phase: 'zipping',
        totalEligible,
        processed,
        exported: exportedCount,
        failed: failures.length,
        currentPart: partNumber,
        totalParts,
        currentStudentName: '',
        downloadedFiles: [...downloadedFiles],
      });

      zip.file('Student_Records.csv', buildStudentRecordsCsv(exportedInThisPart));

      const zipBlob = await zip.generateAsync({
        type: 'blob',
        compression: 'STORE',
      });
      const archiveName = buildZipArchiveFilename(partNumber, totalParts, {
        isRetry: options.isRetry,
      });
      triggerBlobDownload(zipBlob, archiveName);
      downloadedFiles.push(archiveName);

      // Brief yield between multi-part downloads so browser saves each file cleanly
      if (partIdx < chunks.length - 1) {
        await new Promise((r) => setTimeout(r, 350));
      }
    }
  }

  options.onProgress?.({
    phase: 'done',
    totalEligible,
    processed,
    exported: exportedCount,
    failed: failures.length,
    currentPart: totalParts,
    totalParts,
    currentStudentName: '',
    downloadedFiles: [...downloadedFiles],
  });

  return {
    totalEligible,
    exportedCount,
    failures,
    downloadedFiles,
    cancelled: false,
  };
}
