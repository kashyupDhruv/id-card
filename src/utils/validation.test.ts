import test from 'node:test';
import assert from 'node:assert/strict';
import { COURSES, FORBIDDEN_ID_CARD_TERMS, ID_CARD_SPEC } from '../constants/institute';
import {
  computeDashboardStats,
  filterAndSortStudents,
  filterCourses,
  formatRollNumber,
  sanitizeRollNumber,
  validateContactNumber,
  validateCourse,
  validateFatherName,
  validatePhotoFile,
  validateRollNumber,
  validateStudentName,
} from './validation';
import type { StudentRecord } from '../types/student';

test('exact 13 approved courses are present and unchanged', () => {
  assert.equal(COURSES.length, 13);
  assert.deepEqual(COURSES, [
    'CCA — Certificate in Computer Application',
    'DCA — Diploma in Computer Application',
    'ADCA — Advanced Diploma in Computer Application',
    'ADITSM',
    'Tally & Accounting',
    'Programming & Logic',
    'Web Designing',
    'Web Development',
    'Full Stack Development',
    'Artificial Intelligence (AI)',
    'Cyber Security',
    'Video Editing',
    '3D Animation',
  ]);
});

test('CR80 dimensions are single-sided 54mm x 86mm portrait', () => {
  assert.equal(ID_CARD_SPEC.widthMm, 54);
  assert.equal(ID_CARD_SPEC.heightMm, 86);
  assert.equal(ID_CARD_SPEC.orientation, 'portrait');
  assert.ok(FORBIDDEN_ID_CARD_TERMS.includes("Mother's Name"));
  assert.ok(FORBIDDEN_ID_CARD_TERMS.includes('DOB'));
  assert.ok(FORBIDDEN_ID_CARD_TERMS.includes('Student Signature'));
});

test('formatRollNumber pads sequence numbers to 4+ digits', () => {
  assert.equal(formatRollNumber(2026, 1), 'BFCTC-2026-0001');
  assert.equal(formatRollNumber(2026, 42), 'BFCTC-2026-0042');
  assert.equal(formatRollNumber(2026, 10254), 'BFCTC-2026-10254');
  assert.throws(() => formatRollNumber(2026, 0));
});

test('validateStudentName rejects empty or too-short names', () => {
  assert.ok(validateStudentName(''));
  assert.ok(validateStudentName('A'));
  assert.equal(validateStudentName('Rohan Sharma'), null);
  assert.equal(validateStudentName('  Priya   Verma  '), null);
});

test('validateFatherName rejects empty or too-short names', () => {
  assert.ok(validateFatherName(''));
  assert.ok(validateFatherName('R'));
  assert.equal(validateFatherName('Rajesh Kumar'), null);
});

test('validateContactNumber enforces valid phone numbers', () => {
  assert.ok(validateContactNumber(''));
  assert.ok(validateContactNumber('12345'));
  assert.ok(validateContactNumber('abc1234567'));
  assert.equal(validateContactNumber('9992369151'), null);
  assert.equal(validateContactNumber('+91 98765-43210'), null);
});

test('validateCourse only accepts approved courses', () => {
  assert.ok(validateCourse(''));
  assert.ok(validateCourse('Photoshop Basics'));
  assert.equal(validateCourse('Artificial Intelligence (AI)'), null);
  assert.equal(validateCourse('Full Stack Development'), null);
});

test('validateRollNumber validates student-entered Roll No.', () => {
  assert.ok(validateRollNumber(''));
  assert.ok(validateRollNumber('   '));
  assert.ok(validateRollNumber('-badstart'));
  assert.ok(validateRollNumber('bad@char!'));
  assert.ok(validateRollNumber('A'.repeat(31)));
  assert.equal(sanitizeRollNumber('  BFCTC-2026-0042  '), 'BFCTC-2026-0042');
  assert.equal(validateRollNumber('101'), null);
  assert.equal(validateRollNumber('BFCTC-2026-0042'), null);
  assert.equal(validateRollNumber('DCA/2026/07'), null);
});

test('validatePhotoFile accepts JPG/JPEG/PNG/WEBP within 5MB', () => {
  assert.ok(validatePhotoFile(null));
  assert.ok(validatePhotoFile({ type: 'application/pdf', size: 1000, name: 'doc.pdf' }));
  assert.ok(validatePhotoFile({ type: 'image/png', size: 6 * 1024 * 1024, name: 'big.png' }));
  assert.ok(validatePhotoFile({ type: 'image/png', size: 0, name: 'empty.png' }));
  assert.equal(validatePhotoFile({ type: 'image/jpeg', size: 250000, name: 'photo.jpg' }), null);
  assert.equal(validatePhotoFile({ type: 'image/webp', size: 120000, name: 'photo.webp' }), null);
});

test('filterCourses matches case-insensitively across all 13 courses', () => {
  assert.equal(filterCourses('').length, 13);
  assert.deepEqual(filterCourses('web'), ['Web Designing', 'Web Development']);
  assert.deepEqual(filterCourses('tally'), ['Tally & Accounting']);
  assert.deepEqual(filterCourses('3d'), ['3D Animation']);
});

test('computeDashboardStats and filterAndSortStudents compute accurately', () => {
  const sample: StudentRecord[] = [
    {
      id: 's1',
      fullName: 'Aarav Kumar',
      fatherName: 'Rajesh Kumar',
      photographURL: 'https://example.com/1.jpg',
      course: 'Web Development',
      contactNumber: '9876543210',
      rollNumber: 'BFCTC-2026-0001',
      status: 'active',
      idCardURL: 'https://example.com/c1.png',
      applicationId: 'BFCTC-APP-2026-0001',
      paymentStatus: 'VERIFIED',
      paymentRequired: true,
      createdByAdmin: false,
      createdAt: new Date('2026-01-10T10:00:00Z'),
      updatedAt: new Date('2026-01-10T10:00:00Z'),
    },
    {
      id: 's2',
      fullName: 'Neha Singh',
      fatherName: 'Vikram Singh',
      photographURL: 'https://example.com/2.jpg',
      course: 'Cyber Security',
      contactNumber: '9876543211',
      rollNumber: 'BFCTC-2026-0002',
      status: 'disabled',
      idCardURL: '',
      applicationId: 'BFCTC-APP-2026-0002',
      paymentStatus: 'FREE_ADMIN',
      paymentRequired: false,
      createdByAdmin: true,
      createdAt: new Date('2026-01-12T10:00:00Z'),
      updatedAt: new Date('2026-01-12T10:00:00Z'),
    },
  ];

  const stats = computeDashboardStats(sample);
  assert.equal(stats.totalStudents, 2);
  assert.equal(stats.activeIds, 1);
  assert.equal(stats.disabledIds, 1);
  assert.equal(stats.uploadedCardFiles, 1);
  assert.equal(stats.courseStats.find((c) => c.course === 'Web Development')?.count, 1);
  assert.equal(stats.courseStats.find((c) => c.course === 'ADITSM')?.count, 0);

  const bySearch = filterAndSortStudents(sample, { search: '0002' });
  assert.equal(bySearch.length, 1);
  assert.equal(bySearch[0].fullName, 'Neha Singh');

  const sortedAsc = filterAndSortStudents(sample, { sortBy: 'fullName', sortDir: 'asc' });
  assert.equal(sortedAsc[0].fullName, 'Aarav Kumar');
});
