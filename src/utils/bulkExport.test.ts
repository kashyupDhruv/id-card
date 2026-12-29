import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildStudentCardFilename,
  buildStudentRecordsCsv,
  buildUniqueStudentCardFilenames,
  buildZipArchiveFilename,
  csvEscapeFormulaSafe,
  formatBatchLabel,
  isEligibleForBulkExport,
  planExportChunks,
  sanitizeZipEntryName,
} from './bulkExport.ts';

test('isEligibleForBulkExport requires active status, verified/free payment, and generated card URL', () => {
  assert.equal(
    isEligibleForBulkExport({
      status: 'active',
      paymentStatus: 'VERIFIED',
      idCardURL: '/api/media/card_1',
    }),
    true,
  );
  assert.equal(
    isEligibleForBulkExport({
      status: 'active',
      paymentStatus: 'FREE_ADMIN',
      idCardURL: '/api/media/card_2',
    }),
    true,
  );
  assert.equal(
    isEligibleForBulkExport({
      status: 'disabled',
      paymentStatus: 'FREE_ADMIN',
      idCardURL: '/api/media/card_3',
    }),
    false,
  );
  assert.equal(
    isEligibleForBulkExport({
      status: 'active',
      paymentStatus: 'VERIFICATION_PENDING',
      idCardURL: '/api/media/card_4',
    }),
    false,
  );
  assert.equal(
    isEligibleForBulkExport({
      status: 'active',
      paymentStatus: 'VERIFIED',
      idCardURL: '',
    }),
    false,
  );
});

test('buildStudentCardFilename zero-pads cleanly for single, hundreds, and thousands of cards', () => {
  assert.equal(buildStudentCardFilename(1, 1), 'Student_001.pdf');
  assert.equal(buildStudentCardFilename(12, 89), 'Student_012.pdf');
  assert.equal(buildStudentCardFilename(1000, 2500), 'Student_1000.pdf');
  assert.equal(buildStudentCardFilename(7, 2500), 'Student_0007.pdf');
});

test('buildUniqueStudentCardFilenames prevents collisions across 2500 students', () => {
  const items = Array.from({ length: 2500 }, (_, i) => ({ id: `stu_${i + 1}` }));
  const map = buildUniqueStudentCardFilenames(items);
  assert.equal(map.size, 2500);
  const uniqueNames = new Set(map.values());
  assert.equal(uniqueNames.size, 2500);
  assert.equal(map.get('stu_1'), 'Student_0001.pdf');
  assert.equal(map.get('stu_2500'), 'Student_2500.pdf');
});

test('sanitizeZipEntryName removes path traversal and unsafe characters', () => {
  assert.equal(sanitizeZipEntryName('../evil/name?.pdf'), 'evilname.pdf');
  assert.equal(sanitizeZipEntryName('Student 001.pdf'), 'Student_001.pdf');
});

test('csvEscapeFormulaSafe neutralizes formula injection and escapes quotes', () => {
  assert.equal(csvEscapeFormulaSafe('=SUM(A1:A2)'), `"'=SUM(A1:A2)"`);
  assert.equal(csvEscapeFormulaSafe('+cmd|calc'), `"'+cmd|calc"`);
  assert.equal(csvEscapeFormulaSafe('A "quoted" name'), `"A ""quoted"" name"`);
});

test('buildStudentRecordsCsv includes only the 5 approved administrative columns', () => {
  const csv = buildStudentRecordsCsv([
    {
      id: 'stu_101',
      applicationId: 'BFCTC-APP-2026-001',
      fullName: 'Aarav Sharma',
      course: 'ADITSM',
      rollNumber: '4099',
      status: 'active',
    },
  ]);
  const clean = csv.replace(/^\uFEFF/, '');
  const lines = clean.split('\r\n');
  assert.equal(
    lines[0],
    '"Student ID","Student Name","Course","Registration Number","ID Card Status"',
  );
  assert.equal(
    lines[1],
    '"stu_101","Aarav Sharma","ADITSM","4099","Generated (Active)"',
  );
  assert.equal(csv.includes('password'), false);
  assert.equal(csv.includes('ybl'), false);
});

test('planExportChunks splits thousands of records without dropping any item', () => {
  const items = Array.from({ length: 1205 }, (_, i) => i + 1);
  const chunks = planExportChunks(items, 500);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].length, 500);
  assert.equal(chunks[1].length, 500);
  assert.equal(chunks[2].length, 205);
  assert.deepEqual(chunks.flat(), items);
});

test('buildZipArchiveFilename matches single, multi-part, and retry archive naming', () => {
  assert.equal(buildZipArchiveFilename(1, 1), 'BFCTC_All_Student_ID_Cards.zip');
  assert.equal(buildZipArchiveFilename(2, 3), 'BFCTC_All_Student_ID_Cards_Part_2_of_3.zip');
  assert.equal(
    buildZipArchiveFilename(1, 1, { isRetry: true }),
    'BFCTC_All_Student_ID_Cards_Retry.zip',
  );
});

test('formatBatchLabel formats YYYY-MM cleanly', () => {
  assert.equal(formatBatchLabel('2026-12'), 'Dec 2026');
  assert.equal(formatBatchLabel('2025-01'), 'Jan 2025');
});
