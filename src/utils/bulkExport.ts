export interface ExportStudentItem {
  id: string;
  applicationId: string;
  fullName: string;
  fatherName: string;
  course: string;
  rollNumber: string;
  contactNumber: string;
  photographURL: string;
  idCardURL: string;
  status: 'active' | 'disabled';
  paymentStatus: string;
  createdAt: string | null;
  batch: string;
}

export interface ExportBatchOption {
  batch: string;
  eligibleCount: number;
  totalCount: number;
}

export interface ExportCourseOption {
  course: string;
  eligibleCount: number;
}

export interface ExportMetaResponse {
  totalActive: number;
  totalEligible: number;
  approvedWithoutCard: number;
  batches: ExportBatchOption[];
  courses: ExportCourseOption[];
}

export interface ExportFilterParams {
  course: string;
  batch: string;
  from: string;
  to: string;
}

export interface ExportFailureItem {
  student: ExportStudentItem;
  reason: string;
}

export const DEFAULT_ZIP_CHUNK_SIZE = 500;
export const EXPORT_PAGE_SIZE = 100;

/**
 * Checks whether a student record is eligible for Bulk ID Card Export:
 * approved (active + verified/free admin payment) and ID card generated.
 */
export function isEligibleForBulkExport(student: {
  status: string;
  paymentStatus: string;
  idCardURL: string;
}): boolean {
  const approvedPayment =
    student.paymentStatus === 'VERIFIED' || student.paymentStatus === 'FREE_ADMIN';
  return (
    student.status === 'active' &&
    approvedPayment &&
    Boolean(student.idCardURL && student.idCardURL.trim().length > 0)
  );
}

/**
 * Sanitizes a string for safe use inside a ZIP entry filename.
 */
export function sanitizeZipEntryName(value: string): string {
  const cleaned = value
    .replace(/[/\\:*?"<>|\x00-\x1f]/g, '')
    .replace(/\.\.+/g, '')
    .replace(/\s+/g, '_')
    .replace(/[^A-Za-z0-9\-_.]/g, '')
    .replace(/^[-_.]+|[-_.]+$/g, '');
  return cleaned || 'Student';
}

/**
 * Builds deterministic, unique, zero-padded filenames:
 * Student_001.pdf, Student_002.pdf, Student_003.pdf (widens smoothly past 999).
 */
export function buildStudentCardFilename(indexOneBased: number, totalCount: number): string {
  const width = Math.max(3, String(Math.max(1, totalCount)).length);
  const padded = String(Math.max(1, indexOneBased)).padStart(width, '0');
  return sanitizeZipEntryName(`Student_${padded}.pdf`);
}

/**
 * Maps each student ID to a guaranteed unique sanitized PDF filename inside Student_ID_Cards/.
 */
export function buildUniqueStudentCardFilenames(
  students: Pick<ExportStudentItem, 'id'>[],
  startIndexOneBased = 1,
  totalCount = students.length,
): Map<string, string> {
  const result = new Map<string, string>();
  const used = new Set<string>();

  students.forEach((student, idx) => {
    let candidate = buildStudentCardFilename(startIndexOneBased + idx, totalCount);
    if (used.has(candidate)) {
      const base = candidate.replace(/\.pdf$/i, '');
      let dup = 2;
      while (used.has(`${base}_${dup}.pdf`)) {
        dup += 1;
      }
      candidate = `${base}_${dup}.pdf`;
    }
    used.add(candidate);
    result.set(student.id, candidate);
  });

  return result;
}

/**
 * Neutralizes spreadsheet formula injection and escapes CSV values per RFC 4180.
 */
export function csvEscapeFormulaSafe(value: unknown): string {
  const raw = String(value ?? '');
  const trimmedStart = raw.replace(/^\s+/, '');
  const safe =
    /^[=+\-@\t\r]/.test(trimmedStart) && trimmedStart.length > 0 ? `'${raw}` : raw;
  return `"${safe.replace(/"/g, '""')}"`;
}

/**
 * Generates Student_Records.csv containing ONLY the required administrative columns:
 * Student ID, Student Name, Course, Registration Number, ID Card Status.
 * Excludes passwords, credentials, UPI IDs, UTRs, and payment screenshots.
 */
export function buildStudentRecordsCsv(
  students: Pick<
    ExportStudentItem,
    'id' | 'applicationId' | 'fullName' | 'course' | 'rollNumber' | 'status'
  >[],
): string {
  const headers = [
    'Student ID',
    'Student Name',
    'Course',
    'Registration Number',
    'ID Card Status',
  ];

  const rows = students.map((student) => [
    student.id,
    student.fullName,
    student.course,
    student.rollNumber || student.applicationId,
    student.status === 'active' ? 'Generated (Active)' : 'Disabled',
  ]);

  const lines = [headers, ...rows].map((row) => row.map(csvEscapeFormulaSafe).join(','));
  return '\uFEFF' + lines.join('\r\n');
}

/**
 * Splits a dataset into bounded chunks so large datasets (thousands of cards)
 * export safely across multiple ZIP archives without exhausting browser memory.
 */
export function planExportChunks<T>(
  items: T[],
  chunkSize = DEFAULT_ZIP_CHUNK_SIZE,
): T[][] {
  if (items.length === 0) return [];
  const safeSize = Math.max(1, Math.floor(chunkSize));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    chunks.push(items.slice(i, i + safeSize));
  }
  return chunks;
}

/**
 * Generates standard ZIP archive filename matching specification.
 */
export function buildZipArchiveFilename(
  partIndexOneBased: number,
  totalParts: number,
  options?: { isRetry?: boolean },
): string {
  if (options?.isRetry) {
    return totalParts > 1
      ? `BFCTC_All_Student_ID_Cards_Retry_Part_${partIndexOneBased}_of_${totalParts}.zip`
      : 'BFCTC_All_Student_ID_Cards_Retry.zip';
  }
  if (totalParts <= 1) {
    return 'BFCTC_All_Student_ID_Cards.zip';
  }
  return `BFCTC_All_Student_ID_Cards_Part_${partIndexOneBased}_of_${totalParts}.zip`;
}

const MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

export function formatBatchLabel(batchKey: string): string {
  const match = batchKey.match(/^(\d{4})-(\d{2})$/);
  if (!match) return batchKey;
  const year = match[1];
  const monthIdx = Number.parseInt(match[2], 10) - 1;
  if (monthIdx < 0 || monthIdx > 11) return batchKey;
  return `${MONTH_NAMES[monthIdx]} ${year}`;
}
