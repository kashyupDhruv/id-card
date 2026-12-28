import test from 'node:test';
import assert from 'node:assert/strict';
import { PAYMENT_CONFIG } from '../constants/institute';
import {
  buildUpiPaymentUri,
  computePaymentStats,
  formatInr,
  getPaymentStatusMeta,
  isIdCardUnlocked,
  sanitizeUtrNumber,
  validatePaymentDate,
  validateScreenshotFile,
  validateUtrNumber,
} from './payment';

test('buildUpiPaymentUri encodes official UPI ID, fixed Rs.100 amount, INR currency, and note', () => {
  const baseUri = buildUpiPaymentUri();
  assert.equal(
    baseUri,
    'upi://pay?pa=ravibadgujjarfic@ybl&pn=Bright%20Future%20Computer%20Training%20Centre&am=100.00&cu=INR&tn=BFCTC%20ID%20Registration',
  );

  const withApp = buildUpiPaymentUri('BFCTC-APP-2026-AB12CD');
  assert.ok(withApp.includes('pa=ravibadgujjarfic@ybl'));
  assert.ok(withApp.includes('am=100.00'));
  assert.ok(withApp.includes('cu=INR'));
  assert.ok(withApp.includes('BFCTC-APP-2026-AB12CD'));
  assert.equal(PAYMENT_CONFIG.registrationFeeInr, 100);
});

test('validateUtrNumber validates and sanitizes UTR references', () => {
  assert.ok(validateUtrNumber(''));
  assert.ok(validateUtrNumber('12345'));
  assert.ok(validateUtrNumber('bad@utr!number'));
  assert.ok(validateUtrNumber('A'.repeat(31)));
  assert.equal(sanitizeUtrNumber(' 4231 5567 8901 '), '423155678901');
  assert.equal(validateUtrNumber('423155678901'), null);
  assert.equal(validateUtrNumber('UPI-2026-XYZ12'), null);
});

test('validatePaymentDate rejects empty, invalid, and future dates', () => {
  assert.ok(validatePaymentDate(''));
  assert.ok(validatePaymentDate('2026/05/01'));
  assert.ok(validatePaymentDate('2099-01-01'));
  assert.ok(validatePaymentDate('2018-05-01'));
  const today = new Date().toISOString().slice(0, 10);
  assert.equal(validatePaymentDate(today), null);
});

test('validateScreenshotFile allows JPG/JPEG/PNG/WEBP within 5MB and rejects others', () => {
  assert.ok(validateScreenshotFile(null));
  assert.ok(validateScreenshotFile({ type: 'application/pdf', size: 1000, name: 'proof.pdf' }));
  assert.ok(validateScreenshotFile({ type: 'image/svg+xml', size: 1000, name: 'x.svg' }));
  assert.ok(validateScreenshotFile({ type: 'image/png', size: 6 * 1024 * 1024, name: 'huge.png' }));
  assert.equal(validateScreenshotFile({ type: 'image/jpeg', size: 180_000, name: 'pay.jpg' }), null);
  assert.equal(validateScreenshotFile({ type: 'image/webp', size: 80_000, name: 'pay.webp' }), null);
});

test('isIdCardUnlocked unlocks only VERIFIED and FREE_ADMIN records', () => {
  assert.equal(isIdCardUnlocked('UNPAID'), false);
  assert.equal(isIdCardUnlocked('PROOF_SUBMITTED'), false);
  assert.equal(isIdCardUnlocked('VERIFICATION_PENDING'), false);
  assert.equal(isIdCardUnlocked('REJECTED'), false);
  assert.equal(isIdCardUnlocked('VERIFIED'), true);
  assert.equal(isIdCardUnlocked('FREE_ADMIN'), true);
});

test('computePaymentStats excludes FREE_ADMIN and unverified records from verified collection', () => {
  const stats = computePaymentStats([
    { paymentStatus: 'VERIFIED', paymentAmount: 100, createdByAdmin: false },
    { paymentStatus: 'VERIFIED', paymentAmount: 100, createdByAdmin: false },
    { paymentStatus: 'VERIFICATION_PENDING', paymentAmount: 100, createdByAdmin: false },
    { paymentStatus: 'REJECTED', paymentAmount: 100, createdByAdmin: false },
    { paymentStatus: 'UNPAID', paymentAmount: 100, createdByAdmin: false },
    { paymentStatus: 'FREE_ADMIN', paymentAmount: 0, createdByAdmin: true },
    { paymentStatus: 'FREE_ADMIN', paymentAmount: 100, createdByAdmin: true },
  ]);

  assert.equal(stats.totalSubmissions, 4);
  assert.equal(stats.pendingVerification, 1);
  assert.equal(stats.verifiedCount, 2);
  assert.equal(stats.rejectedCount, 1);
  assert.equal(stats.unpaidCount, 1);
  assert.equal(stats.freeAdminCount, 2);
  assert.equal(stats.totalVerifiedCollection, 200);
  assert.equal(formatInr(stats.totalVerifiedCollection), '₹200');
  assert.equal(getPaymentStatusMeta('FREE_ADMIN').label, 'Free Admin');
});
