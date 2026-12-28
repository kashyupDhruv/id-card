import * as XLSX from 'xlsx';
import type { AdminPaymentRecord, StudentRecord } from '../types/student';
import { getPaymentStatusMeta } from './payment';

function formatShortDate(value: Date | string | null | undefined): string {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function exportStudentsToXlsx(students: StudentRecord[]): void {
  const rows = students.map((student, index) => ({
    'S.No.': index + 1,
    'Application ID': student.applicationId || '',
    'Roll Number': student.rollNumber,
    'Full Name': student.fullName,
    "Father's Name": student.fatherName || '',
    Course: student.course,
    'Contact Number': student.contactNumber,
    'Payment Status': getPaymentStatusMeta(student.paymentStatus).label,
    'ID Status': student.status === 'active' ? 'Active' : 'Disabled',
    'ID Card Generated': student.idCardURL ? 'Uploaded' : 'Ready',
    'Registered On': formatShortDate(student.createdAt),
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  worksheet['!cols'] = [
    { wch: 7 },
    { wch: 24 },
    { wch: 20 },
    { wch: 28 },
    { wch: 26 },
    { wch: 42 },
    { wch: 18 },
    { wch: 22 },
    { wch: 12 },
    { wch: 18 },
    { wch: 16 },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Students');
  const stamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(workbook, `BFCTC-Students-${stamp}.xlsx`);
}

function buildPaymentExportRows(records: AdminPaymentRecord[]) {
  return records.map((r, index) => ({
    'S.No.': index + 1,
    'Application ID': r.applicationId,
    'Student Name': r.studentName,
    'Roll No.': r.rollNumber,
    Course: r.course,
    'Contact Number': r.contactNumber,
    'Amount (INR)': r.createdByAdmin ? 0 : r.paymentAmount,
    'Payment Method': r.createdByAdmin ? 'FREE ADMIN' : r.paymentMethod,
    'UTR Number': r.utrNumber || '',
    'Payment Date': r.paymentDate || '',
    'Payment Status': getPaymentStatusMeta(r.paymentStatus).label,
    'Rejection Reason': r.rejectionReason || '',
    'Submitted On': formatShortDate(r.submittedAt),
    'Verified By': r.verifiedBy || '',
    'Verified On': formatShortDate(r.verifiedAt),
    'Created By Admin': r.createdByAdmin ? 'Yes' : 'No',
  }));
}

export function exportPaymentsToXlsx(records: AdminPaymentRecord[]): void {
  const rows = buildPaymentExportRows(records);
  const worksheet = XLSX.utils.json_to_sheet(rows);
  worksheet['!cols'] = [
    { wch: 7 },
    { wch: 24 },
    { wch: 24 },
    { wch: 16 },
    { wch: 36 },
    { wch: 16 },
    { wch: 14 },
    { wch: 14 },
    { wch: 22 },
    { wch: 14 },
    { wch: 22 },
    { wch: 28 },
    { wch: 15 },
    { wch: 24 },
    { wch: 15 },
    { wch: 16 },
  ];
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Payments');
  const stamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(workbook, `BFCTC-Payments-${stamp}.xlsx`);
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  // Guard against spreadsheet formula injection
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function exportPaymentsToCsv(records: AdminPaymentRecord[]): void {
  const rows = buildPaymentExportRows(records);
  const headers =
    rows.length > 0
      ? Object.keys(rows[0])
      : [
          'S.No.',
          'Application ID',
          'Student Name',
          'Roll No.',
          'Course',
          'Contact Number',
          'Amount (INR)',
          'Payment Method',
          'UTR Number',
          'Payment Date',
          'Payment Status',
          'Rejection Reason',
          'Submitted On',
          'Verified By',
          'Verified On',
          'Created By Admin',
        ];
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) =>
      headers.map((h) => escapeCsvCell((row as Record<string, unknown>)[h])).join(','),
    ),
  ];
  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  anchor.href = url;
  anchor.download = `BFCTC-Payments-${stamp}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
