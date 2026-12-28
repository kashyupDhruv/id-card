export const INSTITUTE = {
  shortName: 'BRIGHT FUTURE',
  subName: 'COMPUTER TRAINING CENTRE',
  fullName: 'Bright Future Computer Training Centre',
  acronym: 'BFCTC',
  tagline: 'LEARN | PRACTICE | BUILD YOUR FUTURE',
  contactNumber: '9992369151',
  address:
    'Sohna Road, Sanjay Colony, Sector-23, Near Lal Kothi, Khasra No. 33/19, Haryana School, 22 Feet Road, N.I.T., Faridabad.',
  logoPath: '/assets/aistudio/801785721_18101259452065191_4563604225218471792_n_ea8b0f8f.jpg',
  samplePreviewPhotoPath: '/src/assets/images/sample_student_portrait_1798012119710.jpg',
  heroImagePath: '/src/assets/images/hero_campus_lab_1798007139836.jpg',
} as const;

/**
 * Official BFCTC direct UPI payment configuration (no payment gateway).
 */
export const PAYMENT_CONFIG = {
  upiId: 'ravibadgujjarfic@ybl',
  receiverName: 'Bright Future Computer Training Centre',
  registrationFeeInr: 100,
  currency: 'INR',
  method: 'UPI',
  defaultNote: 'BFCTC ID Registration',
  maxScreenshotBytes: 5 * 1024 * 1024, // 5 MB
  allowedScreenshotTypes: ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'] as const,
} as const;

/**
 * Exact, approved list of all 13 courses offered by BFCTC.
 * Do not remove, rename, or merge any course.
 */
export const COURSES = [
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
] as const;

export type CourseName = (typeof COURSES)[number];

/**
 * CR80 Portrait ID Card Physical Dimensions (Single-sided only)
 */
export const ID_CARD_SPEC = {
  widthMm: 54,
  heightMm: 86,
  orientation: 'portrait' as const,
  // Base CSS render size at 96dpi (~5.6px/mm for sharp crisp preview; exported at 3x scale for high-res print)
  previewWidthPx: 306,
  previewHeightPx: 487,
  allowedPhotoTypes: ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'] as const,
  maxPhotoBytes: 5 * 1024 * 1024, // 5 MB
} as const;

/**
 * Fields strictly permitted inside the rendered ID card body.
 */
export const APPROVED_ID_CARD_LABELS = [
  'FULL NAME',
  'FATHER NAME',
  'ROLL NO.',
  'COURSE',
  'CONTACT',
] as const;

/**
 * Fields strictly forbidden from ever appearing on the ID card.
 */
export const FORBIDDEN_ID_CARD_TERMS = [
  "Mother's Name",
  'Mother Name',
  'DOB',
  'Date of Birth',
  'Blood Group',
  'Gender',
  'Alternate Number',
  'Email',
  'Residential Address',
  'City',
  'State',
  'PIN Code',
  'Batch Name',
  'Registration Number',
  'Admission Date',
  'Student Signature',
  'Authorized Signature',
  'Principal Signature',
  'Director Signature',
] as const;
