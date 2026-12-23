import * as XLSX from 'xlsx';
import type { StudentRecord } from '../types/student';

export function exportStudentsToXlsx(students: StudentRecord[]): void {
  const rows = students.map((student, index) => ({
    'S.No.': index + 1,
    'Roll Number': student.rollNumber,
    'Full Name': student.fullName,
    "Father's Name": student.fatherName || '',
    Course: student.course,
    'Contact Number': student.contactNumber,
    Status: student.status === 'active' ? 'Active' : 'Disabled',
    'ID Card Generated': student.idCardURL ? 'Uploaded' : 'Ready',
    'Registered On': student.createdAt
      ? student.createdAt.toLocaleDateString('en-IN', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
        })
      : '',
  }));

  const worksheet = XLSX.utils.json_to_sheet(rows);
  worksheet['!cols'] = [
    { wch: 7 },
    { wch: 20 },
    { wch: 28 },
    { wch: 26 },
    { wch: 42 },
    { wch: 18 },
    { wch: 12 },
    { wch: 18 },
    { wch: 16 },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, 'Students');
  const stamp = new Date().toISOString().slice(0, 10);
  XLSX.writeFile(workbook, `BFCTC-Students-${stamp}.xlsx`);
}
