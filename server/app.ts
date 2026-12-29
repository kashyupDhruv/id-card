import crypto from 'node:crypto';
import dotenv from 'dotenv';
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import pg from 'pg';

// Load local env files when running outside Vercel (no-op if missing)
dotenv.config({ path: '.env.local' });
dotenv.config();

const isProduction = process.env.NODE_ENV === 'production';

const DATABASE_URL = process.env.DATABASE_URL?.trim() || '';
const needsSsl =
  DATABASE_URL.includes('sslmode=require') ||
  DATABASE_URL.includes('.neon.tech') ||
  isProduction;

const pool = new pg.Pool({
  connectionString: DATABASE_URL || undefined,
  ssl: needsSsl ? { rejectUnauthorized: true } : undefined,
  max: 10,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 15000,
});

// Session signing key (never hardcoded; ephemeral fallback when SESSION_SECRET is unset)
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');

const SESSION_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_MEDIA_BYTES = 5 * 1024 * 1024; // 5 MB

const APPROVED_COURSES = new Set<string>([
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

const ALLOWED_MIME_TYPES = new Set<string>(['image/jpeg', 'image/png', 'image/webp']);

const SUPER_ADMIN_EMAIL = 'rktiitm@gmail.com';
const SUPER_ADMIN_ROLE = 'SUPER_ADMIN' as const;
const UPI_ID = 'ravibadgujjarfic@ybl';
const UPI_RECEIVER_NAME = 'Bright Future Computer Training Centre';
const REGISTRATION_FEE_INR = 100;
const UTR_PATTERN = /^[A-Za-z0-9\-_]{6,30}$/;

const STUDENT_SELECT_COLS = `id, application_id, full_name, father_name, photograph_url, course, contact_number, roll_number, status, id_card_url, payment_status, payment_required, created_by_admin, created_at, updated_at`;

let schemaPromise: Promise<void> | null = null;

// Initialize PostgreSQL schema idempotently (cached per warm server instance)
export function ensureSchema(): Promise<void> {
  if (!DATABASE_URL) {
    return Promise.resolve();
  }
  if (!schemaPromise) {
    schemaPromise = (async () => {
      const client = await pool.connect();
      try {
        await client.query(`
          CREATE TABLE IF NOT EXISTS roll_number_counters (
            year INTEGER PRIMARY KEY,
            last_allocated_number INTEGER NOT NULL DEFAULT 0
          );

          CREATE TABLE IF NOT EXISTS media_assets (
            id TEXT PRIMARY KEY,
            mime_type TEXT NOT NULL,
            data BYTEA NOT NULL,
            is_private BOOLEAN NOT NULL DEFAULT FALSE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );

          ALTER TABLE media_assets
            ADD COLUMN IF NOT EXISTS is_private BOOLEAN NOT NULL DEFAULT FALSE;

          CREATE TABLE IF NOT EXISTS students (
            id TEXT PRIMARY KEY,
            application_id TEXT,
            full_name TEXT NOT NULL,
            father_name TEXT NOT NULL DEFAULT '',
            photograph_url TEXT NOT NULL,
            course TEXT NOT NULL,
            contact_number TEXT NOT NULL,
            roll_number TEXT NOT NULL UNIQUE,
            status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
            id_card_url TEXT NOT NULL DEFAULT '',
            card_upload_token_hash TEXT NOT NULL,
            payment_status TEXT NOT NULL DEFAULT 'UNPAID'
              CHECK (payment_status IN ('UNPAID', 'PROOF_SUBMITTED', 'VERIFICATION_PENDING', 'VERIFIED', 'REJECTED', 'FREE_ADMIN')),
            payment_required BOOLEAN NOT NULL DEFAULT TRUE,
            created_by_admin BOOLEAN NOT NULL DEFAULT FALSE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );

          ALTER TABLE students
            ADD COLUMN IF NOT EXISTS father_name TEXT NOT NULL DEFAULT '';

          ALTER TABLE students
            ADD COLUMN IF NOT EXISTS application_id TEXT;

          -- Safe one-time migration for pre-existing students created before UPI payments existed
          DO $$
          BEGIN
            IF NOT EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'students' AND column_name = 'payment_status'
            ) THEN
              ALTER TABLE students
                ADD COLUMN payment_status TEXT NOT NULL DEFAULT 'FREE_ADMIN'
                  CHECK (payment_status IN ('UNPAID', 'PROOF_SUBMITTED', 'VERIFICATION_PENDING', 'VERIFIED', 'REJECTED', 'FREE_ADMIN'));
              ALTER TABLE students
                ADD COLUMN IF NOT EXISTS payment_required BOOLEAN NOT NULL DEFAULT FALSE;
              ALTER TABLE students
                ADD COLUMN IF NOT EXISTS created_by_admin BOOLEAN NOT NULL DEFAULT TRUE;
              -- Reset column defaults so future rows default safely to unpaid student registrations
              ALTER TABLE students ALTER COLUMN payment_status SET DEFAULT 'UNPAID';
              ALTER TABLE students ALTER COLUMN payment_required SET DEFAULT TRUE;
              ALTER TABLE students ALTER COLUMN created_by_admin SET DEFAULT FALSE;
            ELSE
              ALTER TABLE students
                ADD COLUMN IF NOT EXISTS payment_required BOOLEAN NOT NULL DEFAULT TRUE;
              ALTER TABLE students
                ADD COLUMN IF NOT EXISTS created_by_admin BOOLEAN NOT NULL DEFAULT FALSE;
            END IF;
          END $$;

          UPDATE students
          SET application_id = 'BFCTC-APP-' || UPPER(REPLACE(id, 'stu_', ''))
          WHERE application_id IS NULL OR application_id = '';

          CREATE UNIQUE INDEX IF NOT EXISTS idx_students_application_id
            ON students (application_id);

          -- Dedicated BFCTC payment tables (isolated from any unrelated tables in the same database)
          CREATE TABLE IF NOT EXISTS bfctc_payments (
            payment_id TEXT PRIMARY KEY,
            application_id TEXT NOT NULL,
            student_id TEXT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
            payment_amount INTEGER NOT NULL DEFAULT 100,
            payment_method TEXT NOT NULL DEFAULT 'UPI',
            upi_id TEXT NOT NULL,
            receiver_name TEXT NOT NULL,
            utr_number TEXT,
            payment_screenshot_url TEXT NOT NULL DEFAULT '',
            payment_screenshot_media_id TEXT NOT NULL DEFAULT '',
            payment_date DATE,
            payment_status TEXT NOT NULL DEFAULT 'UNPAID'
              CHECK (payment_status IN ('UNPAID', 'PROOF_SUBMITTED', 'VERIFICATION_PENDING', 'VERIFIED', 'REJECTED', 'FREE_ADMIN')),
            rejection_reason TEXT NOT NULL DEFAULT '',
            verified_by TEXT,
            verified_at TIMESTAMPTZ,
            submitted_at TIMESTAMPTZ,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );

          -- Database-level uniqueness for submitted UTR numbers across all applications
          CREATE UNIQUE INDEX IF NOT EXISTS idx_bfctc_payments_unique_utr
            ON bfctc_payments (LOWER(utr_number))
            WHERE utr_number IS NOT NULL AND utr_number <> '';

          CREATE INDEX IF NOT EXISTS idx_bfctc_payments_student_id ON bfctc_payments (student_id);
          CREATE INDEX IF NOT EXISTS idx_bfctc_payments_application_id ON bfctc_payments (application_id);
          CREATE INDEX IF NOT EXISTS idx_bfctc_payments_status ON bfctc_payments (payment_status);
          CREATE INDEX IF NOT EXISTS idx_bfctc_payments_submitted_at ON bfctc_payments (submitted_at DESC);
          CREATE INDEX IF NOT EXISTS idx_bfctc_payments_created_at ON bfctc_payments (created_at DESC);

          CREATE TABLE IF NOT EXISTS bfctc_payment_audit_logs (
            id TEXT PRIMARY KEY,
            payment_id TEXT NOT NULL,
            application_id TEXT NOT NULL,
            student_id TEXT NOT NULL,
            action TEXT NOT NULL,
            actor_type TEXT NOT NULL CHECK (actor_type IN ('student', 'admin')),
            actor_id TEXT NOT NULL,
            reason TEXT NOT NULL DEFAULT '',
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );

          CREATE INDEX IF NOT EXISTS idx_bfctc_payment_audit_payment_id
            ON bfctc_payment_audit_logs (payment_id, created_at DESC);

          CREATE TABLE IF NOT EXISTS admin_credentials (
            id TEXT PRIMARY KEY,
            email TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'REVOKED',
            is_active BOOLEAN NOT NULL DEFAULT FALSE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );

          ALTER TABLE admin_credentials
            ADD COLUMN IF NOT EXISTS role TEXT NOT NULL DEFAULT 'REVOKED';
          ALTER TABLE admin_credentials
            ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT FALSE;

          DO $$
          BEGIN
            IF NOT EXISTS (
              SELECT 1 FROM pg_constraint WHERE conname = 'chk_admin_credentials_role'
            ) THEN
              ALTER TABLE admin_credentials
                ADD CONSTRAINT chk_admin_credentials_role
                CHECK (role IN ('SUPER_ADMIN', 'REVOKED'));
            END IF;
          END $$;

          CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_single_super_admin
            ON admin_credentials (role)
            WHERE role = 'SUPER_ADMIN';

          CREATE INDEX IF NOT EXISTS idx_students_created_at ON students (created_at DESC);
          CREATE INDEX IF NOT EXISTS idx_students_status ON students (status);
          CREATE INDEX IF NOT EXISTS idx_students_payment_status ON students (payment_status);
        `);
      } finally {
        client.release();
      }
    })().catch((error) => {
      // Clear cached promise so subsequent requests can retry if Neon was briefly waking up
      schemaPromise = null;
      throw error;
    });
  }
  return schemaPromise;
}

// --- Crypto & Session Helpers ---

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function safeEqualText(a: string, b: string): boolean {
  const aBuf = Buffer.from(a);
  const bBuf = Buffer.from(b);
  if (aBuf.length !== bBuf.length) return false;
  return crypto.timingSafeEqual(aBuf, bBuf);
}

interface SessionPayload {
  email: string;
  role: typeof SUPER_ADMIN_ROLE;
  exp: number;
}

function isSuperAdminEmail(email: string | null | undefined): boolean {
  return typeof email === 'string' && email.trim().toLowerCase() === SUPER_ADMIN_EMAIL;
}

function signSessionToken(email: string): string {
  const normalizedEmail = email.trim().toLowerCase();
  if (!isSuperAdminEmail(normalizedEmail)) {
    throw new Error('Only the authorized Super Admin account may receive a session token.');
  }
  const payload: SessionPayload = {
    email: SUPER_ADMIN_EMAIL,
    role: SUPER_ADMIN_ROLE,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySessionToken(token: string): SessionPayload | null {
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!encoded || !sig) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  if (!safeEqualText(sig, expectedSig)) return null;

  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as SessionPayload;
    if (
      !payload ||
      payload.role !== SUPER_ADMIN_ROLE ||
      !isSuperAdminEmail(payload.email) ||
      typeof payload.exp !== 'number'
    ) {
      return null;
    }
    if (Date.now() > payload.exp) return null;
    return {
      email: SUPER_ADMIN_EMAIL,
      role: SUPER_ADMIN_ROLE,
      exp: payload.exp,
    };
  } catch {
    return null;
  }
}

function extractBearerToken(req: Request): string {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return '';
  return header.slice(7).trim();
}

function getAuthenticatedAdmin(req: Request): SessionPayload | null {
  const token = extractBearerToken(req);
  if (!token) return null;
  return verifySessionToken(token);
}

async function verifyLiveSuperAdmin(
  admin: SessionPayload,
): Promise<{ email: string; role: typeof SUPER_ADMIN_ROLE } | null> {
  if (admin.role !== SUPER_ADMIN_ROLE || !isSuperAdminEmail(admin.email)) {
    return null;
  }

  const result = await pool.query(
    'SELECT email, role, is_active FROM admin_credentials WHERE LOWER(email) = $1 LIMIT 1',
    [SUPER_ADMIN_EMAIL],
  );
  if (result.rowCount && result.rowCount > 0) {
    const row = result.rows[0] as { email: string; role: string; is_active: boolean };
    if (
      isSuperAdminEmail(row.email) &&
      row.role === SUPER_ADMIN_ROLE &&
      row.is_active === true
    ) {
      return { email: row.email, role: SUPER_ADMIN_ROLE };
    }
    return null;
  }

  // Fallback only if admin_credentials table is completely empty and ADMIN_PASSCODE env is configured
  const envPasscode = Boolean(process.env.ADMIN_PASSCODE?.trim());
  if (!envPasscode) return null;
  const countRes = await pool.query('SELECT COUNT(*)::int AS count FROM admin_credentials');
  if (Number(countRes.rows[0]?.count ?? 0) === 0) {
    return { email: SUPER_ADMIN_EMAIL, role: SUPER_ADMIN_ROLE };
  }
  return null;
}

async function requireAdmin(req: Request, res: Response, next: NextFunction): Promise<void> {
  const admin = getAuthenticatedAdmin(req);
  if (!admin) {
    res.status(401).json({ error: 'Super Admin sign-in required.' });
    return;
  }
  try {
    const liveSuperAdmin = await verifyLiveSuperAdmin(admin);
    if (!liveSuperAdmin) {
      res.status(403).json({
        error: 'Access denied. Only the authorized Super Admin may perform this action.',
      });
      return;
    }
    (req as Request & { admin?: SessionPayload }).admin = {
      email: liveSuperAdmin.email,
      role: liveSuperAdmin.role,
      exp: admin.exp,
    };
    next();
  } catch (error) {
    console.error('Super Admin authorization check failed:', error);
    res.status(500).json({ error: 'Unable to verify administrator authorization.' });
  }
}

// Stateless HMAC signing key for opaque student lookup tokens (works across Vercel cold starts, never hardcoded)
const LOOKUP_TOKEN_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? sha256Hex(`${process.env.SESSION_SECRET}:bfctc-lookup-token-v1`)
    : DATABASE_URL
      ? sha256Hex(`${DATABASE_URL}:bfctc-lookup-token-v1`)
      : sha256Hex(`${SESSION_SECRET}:bfctc-lookup-token-v1`);

const LOOKUP_TOKEN_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const LOOKUP_RATE_LIMIT_MAX = 20;
const LOOKUP_RATE_LIMIT_WINDOW_MS = 10 * 60 * 1000; // 10 minutes
const lookupRateBuckets = new Map<string, number[]>();

interface LookupTokenPayload {
  sid: string;
  v: 1;
  exp: number;
}

function signLookupToken(studentId: string): string {
  const payload: LookupTokenPayload = {
    sid: studentId,
    v: 1,
    exp: Date.now() + LOOKUP_TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', LOOKUP_TOKEN_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifyLookupToken(token: string): string | null {
  if (!token) return null;
  const dot = token.indexOf('.');
  if (dot <= 0) return null;
  const encoded = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  if (!encoded || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', LOOKUP_TOKEN_SECRET)
    .update(encoded)
    .digest('base64url');
  if (!safeEqualText(sig, expectedSig)) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8'),
    ) as LookupTokenPayload;
    if (
      !payload ||
      payload.v !== 1 ||
      typeof payload.sid !== 'string' ||
      !isSafeId(payload.sid) ||
      typeof payload.exp !== 'number' ||
      Date.now() > payload.exp
    ) {
      return null;
    }
    return payload.sid;
  } catch {
    return null;
  }
}

function checkLookupRateLimit(req: Request): boolean {
  const forwarded = req.headers['x-forwarded-for'];
  const clientIp =
    (typeof forwarded === 'string' && forwarded.split(',')[0].trim()) ||
    req.ip ||
    req.socket.remoteAddress ||
    'unknown';
  const now = Date.now();
  const cutoff = now - LOOKUP_RATE_LIMIT_WINDOW_MS;

  // Periodic lightweight cleanup to keep memory bounded
  if (lookupRateBuckets.size > 500) {
    for (const [key, timestamps] of lookupRateBuckets.entries()) {
      const fresh = timestamps.filter((t) => t > cutoff);
      if (fresh.length === 0) {
        lookupRateBuckets.delete(key);
      } else {
        lookupRateBuckets.set(key, fresh);
      }
    }
  }

  const recent = (lookupRateBuckets.get(clientIp) || []).filter((t) => t > cutoff);
  if (recent.length >= LOOKUP_RATE_LIMIT_MAX) {
    lookupRateBuckets.set(clientIp, recent);
    return false;
  }
  recent.push(now);
  lookupRateBuckets.set(clientIp, recent);
  return true;
}

function normalizeContactForLookup(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 10) return '';
  return digits.length > 10 ? digits.slice(-10) : digits;
}

function normalizeRollForLookup(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, '').trim().toUpperCase();
}

function maskStudentName(name: string): string {
  const cleaned = name.replace(/\s+/g, ' ').trim();
  if (!cleaned) return '—';
  return cleaned
    .split(' ')
    .map((part) => {
      if (part.length <= 1) return '*';
      if (part.length === 2) return `${part[0]}*`;
      if (part.length === 3) return `${part[0]}**`;
      return `${part.slice(0, 2)}${'*'.repeat(part.length - 2)}`;
    })
    .join(' ');
}

function maskContactNumber(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return 'XXXX';
  return `XXXXXX${digits.slice(-4)}`;
}

function maskUtrNumber(utr: string | null | undefined): string {
  if (!utr) return '';
  const cleaned = sanitizeUtrNumber(utr);
  if (!cleaned) return '';
  if (cleaned.length <= 4) return '****';
  return `${'X'.repeat(Math.min(cleaned.length - 4, 8))}${cleaned.slice(-4)}`;
}

// --- Input & Media Validation ---

function sanitizeFullName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim();
}

function sanitizeContactNumber(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\D/g, '');
}

function validateName(fullName: string): string | null {
  if (!fullName) return 'Student full name is required.';
  if (fullName.length < 2) return 'Full name must be at least 2 characters.';
  if (fullName.length > 100) return 'Full name must not exceed 100 characters.';
  return null;
}

function validateFatherName(fatherName: string): string | null {
  if (!fatherName) return "Father's name is required.";
  if (fatherName.length < 2) return "Father's name must be at least 2 characters.";
  if (fatherName.length > 100) return "Father's name must not exceed 100 characters.";
  return null;
}

function validateCourse(course: unknown): string | null {
  if (typeof course !== 'string' || !APPROVED_COURSES.has(course)) {
    return 'Please select a valid course from the approved institute list.';
  }
  return null;
}

function validateContact(phone: string): string | null {
  if (!phone) return 'Student contact number is required.';
  if (!/^[6-9]\d{9}$/.test(phone) && !/^\d{10,15}$/.test(phone)) {
    return 'Enter a valid 10-digit student contact number.';
  }
  return null;
}

const MAX_ROLL_LENGTH = 30;
const ROLL_NUMBER_PATTERN = /^[A-Za-z0-9][A-Za-z0-9\s\-_/]*$/;

function sanitizeRollNumber(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim();
}

function validateRollNumber(rollNumber: string): string | null {
  if (!rollNumber) return 'Student Roll No. is required.';
  if (rollNumber.length > MAX_ROLL_LENGTH) {
    return `Roll No. must not exceed ${MAX_ROLL_LENGTH} characters.`;
  }
  if (!ROLL_NUMBER_PATTERN.test(rollNumber)) {
    return 'Roll No. may contain letters, numbers, spaces, hyphens (-), underscores (_), and slashes (/).';
  }
  return null;
}

function sanitizeUtrNumber(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, '').trim().toUpperCase();
}

function validateUtrNumber(utr: string): string | null {
  if (!utr) return 'UTR / UPI Transaction Reference Number is required.';
  if (utr.length < 6) return 'UTR / Reference Number must be at least 6 characters.';
  if (utr.length > 30) return 'UTR / Reference Number must not exceed 30 characters.';
  if (!UTR_PATTERN.test(utr)) {
    return 'UTR / Reference Number may only contain letters, numbers, hyphens (-), and underscores (_).';
  }
  return null;
}

function validatePaymentDate(raw: unknown): { dateStr?: string; error?: string } {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { error: 'Payment date is required.' };
  }
  const trimmed = raw.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return { error: 'Enter a valid payment date (YYYY-MM-DD).' };
  }
  const parsed = new Date(`${trimmed}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    return { error: 'Enter a valid payment date.' };
  }
  const tomorrowUtc = new Date();
  tomorrowUtc.setUTCDate(tomorrowUtc.getUTCDate() + 1);
  tomorrowUtc.setUTCHours(23, 59, 59, 999);
  if (parsed.getTime() > tomorrowUtc.getTime()) {
    return { error: 'Payment date cannot be in the future.' };
  }
  if (parsed.getUTCFullYear() < 2020) {
    return { error: 'Please enter a valid recent payment date.' };
  }
  return { dateStr: trimmed };
}

function generateApplicationId(): string {
  const year = new Date().getFullYear();
  const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `BFCTC-APP-${year}-${suffix}`;
}

function formatDateOnly(value: unknown): string {
  if (!value) return '';
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  const str = String(value);
  return /^\d{4}-\d{2}-\d{2}/.test(str) ? str.slice(0, 10) : '';
}

function isIdCardUnlockedStatus(status: string): boolean {
  return status === 'VERIFIED' || status === 'FREE_ADMIN';
}

function detectImageMagic(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (
    buf[0] === 0x52 &&
    buf[1] === 0x49 &&
    buf[2] === 0x46 &&
    buf[3] === 0x46 &&
    buf[8] === 0x57 &&
    buf[9] === 0x45 &&
    buf[10] === 0x42 &&
    buf[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

interface ParsedImage {
  mimeType: string;
  buffer: Buffer;
}

function parseDataUrlImage(raw: unknown): { image?: ParsedImage; error?: string } {
  if (typeof raw !== 'string') return { error: 'Image file data is required.' };
  const match = raw.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/);
  if (!match) {
    return { error: 'Only JPG, JPEG, PNG, and WEBP images are accepted.' };
  }
  const declaredMime = match[1] === 'image/jpg' ? 'image/jpeg' : match[1];
  const base64Clean = match[2].replace(/\s+/g, '');
  const buffer = Buffer.from(base64Clean, 'base64');
  if (buffer.length === 0) return { error: 'Image file appears to be empty.' };
  if (buffer.length > MAX_MEDIA_BYTES) {
    return { error: 'Image size must not exceed 5 MB.' };
  }
  const actualMime = detectImageMagic(buffer);
  if (!actualMime || !ALLOWED_MIME_TYPES.has(actualMime) || actualMime !== declaredMime) {
    return { error: 'Uploaded file does not match a valid JPG, PNG, or WEBP image.' };
  }
  return { image: { mimeType: actualMime, buffer } };
}

function isUniqueViolation(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === 'object' &&
      'code' in error &&
      (error as { code?: unknown }).code === '23505',
  );
}

function isSafeId(id: string): boolean {
  return /^[a-zA-Z0-9_-]{8,80}$/.test(id);
}

interface StudentRow {
  id: string;
  application_id: string | null;
  full_name: string;
  father_name: string;
  photograph_url: string;
  course: string;
  contact_number: string;
  roll_number: string;
  status: string;
  id_card_url: string;
  payment_status: string | null;
  payment_required: boolean | null;
  created_by_admin: boolean | null;
  created_at: Date;
  updated_at: Date;
}

function normalizePaymentStatus(raw: string | null | undefined): string {
  switch (raw) {
    case 'PROOF_SUBMITTED':
    case 'VERIFICATION_PENDING':
    case 'VERIFIED':
    case 'REJECTED':
    case 'FREE_ADMIN':
    case 'UNPAID':
      return raw;
    default:
      return 'UNPAID';
  }
}

function mapStudentRow(row: StudentRow) {
  return {
    id: row.id,
    applicationId: row.application_id || `BFCTC-APP-${row.id.replace(/^stu_/, '').toUpperCase()}`,
    fullName: row.full_name,
    fatherName: row.father_name || '',
    photographURL: row.photograph_url,
    course: row.course,
    contactNumber: row.contact_number,
    rollNumber: row.roll_number,
    status: row.status === 'disabled' ? 'disabled' : 'active',
    idCardURL: row.id_card_url || '',
    paymentStatus: normalizePaymentStatus(row.payment_status),
    paymentRequired: row.payment_required !== false,
    createdByAdmin: Boolean(row.created_by_admin),
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  };
}

interface JoinedPaymentRow {
  payment_id: string;
  application_id: string;
  student_id: string;
  student_name: string;
  father_name: string;
  student_photo_url: string;
  course: string;
  roll_number: string;
  contact_number: string;
  payment_amount: number;
  payment_method: string;
  upi_id: string;
  receiver_name: string;
  utr_number: string | null;
  payment_screenshot_url: string;
  payment_screenshot_media_id: string;
  payment_date: Date | string | null;
  payment_status: string;
  rejection_reason: string;
  verified_by: string | null;
  verified_at: Date | null;
  submitted_at: Date | null;
  created_by_admin: boolean;
  created_at: Date;
  updated_at: Date;
}

function mapPublicPaymentSummary(row: JoinedPaymentRow, paymentToken?: string) {
  return {
    applicationId: row.application_id,
    studentId: row.student_id,
    studentName: row.student_name,
    fatherName: row.father_name || '',
    course: row.course,
    rollNumber: row.roll_number,
    contactNumber: row.contact_number,
    paymentAmount: row.created_by_admin ? 0 : Number(row.payment_amount || REGISTRATION_FEE_INR),
    paymentMethod: row.created_by_admin ? 'FREE_ADMIN' : row.payment_method || 'UPI',
    upiId: row.upi_id || UPI_ID,
    receiverName: row.receiver_name || UPI_RECEIVER_NAME,
    utrNumber: row.utr_number || '',
    paymentDate: formatDateOnly(row.payment_date),
    paymentStatus: normalizePaymentStatus(row.payment_status),
    rejectionReason: row.rejection_reason || '',
    hasScreenshot: Boolean(row.payment_screenshot_media_id),
    submittedAt: row.submitted_at instanceof Date ? row.submitted_at.toISOString() : null,
    verifiedAt: row.verified_at instanceof Date ? row.verified_at.toISOString() : null,
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : null,
    ...(paymentToken ? { paymentToken } : {}),
  };
}

interface LookupPaymentJoinedRow {
  student_id: string;
  student_name: string;
  father_name: string;
  course: string;
  roll_number: string;
  contact_number: string;
  student_status: string;
  student_payment_status: string | null;
  created_by_admin: boolean | null;
  student_created_at: Date;
  payment_id: string | null;
  payment_amount: number | null;
  payment_method: string | null;
  upi_id: string | null;
  receiver_name: string | null;
  utr_number: string | null;
  payment_screenshot_media_id: string | null;
  payment_date: Date | string | null;
  payment_status: string | null;
  rejection_reason: string | null;
  verified_at: Date | null;
  submitted_at: Date | null;
  payment_created_at: Date | null;
}

function mapMaskedPaymentRecordSummary(row: LookupPaymentJoinedRow) {
  const effectiveStatus = normalizePaymentStatus(row.payment_status || row.student_payment_status);
  const isFreeAdmin = effectiveStatus === 'FREE_ADMIN' || Boolean(row.created_by_admin);
  return {
    lookupToken: signLookupToken(row.student_id),
    maskedName: maskStudentName(row.student_name),
    maskedFatherName: row.father_name ? maskStudentName(row.father_name) : '—',
    maskedContact: maskContactNumber(row.contact_number),
    rollNumber: row.roll_number,
    course: row.course,
    registrationStatus: row.student_status === 'disabled' ? 'disabled' : 'active',
    paymentStatus: effectiveStatus,
    paymentAmount: isFreeAdmin ? 0 : Number(row.payment_amount ?? REGISTRATION_FEE_INR),
    paymentMethod: isFreeAdmin ? 'FREE_ADMIN' : row.payment_method || 'UPI',
    upiId: row.upi_id || UPI_ID,
    receiverName: row.receiver_name || UPI_RECEIVER_NAME,
    maskedUtrNumber: maskUtrNumber(row.utr_number),
    paymentDate: formatDateOnly(row.payment_date),
    rejectionReason: row.rejection_reason || '',
    hasScreenshot: Boolean(row.payment_screenshot_media_id),
    submittedAt: row.submitted_at instanceof Date ? row.submitted_at.toISOString() : null,
    verifiedAt: row.verified_at instanceof Date ? row.verified_at.toISOString() : null,
    createdAt:
      row.payment_created_at instanceof Date
        ? row.payment_created_at.toISOString()
        : row.student_created_at instanceof Date
          ? row.student_created_at.toISOString()
          : null,
  };
}

function mapAdminPaymentRecord(row: JoinedPaymentRow) {
  return {
    paymentId: row.payment_id,
    applicationId: row.application_id,
    studentId: row.student_id,
    studentName: row.student_name,
    fatherName: row.father_name || '',
    studentPhotoURL: row.student_photo_url,
    course: row.course,
    rollNumber: row.roll_number,
    contactNumber: row.contact_number,
    paymentAmount: row.created_by_admin ? 0 : Number(row.payment_amount || REGISTRATION_FEE_INR),
    paymentMethod: row.created_by_admin ? 'FREE_ADMIN' : row.payment_method || 'UPI',
    upiId: row.upi_id || UPI_ID,
    receiverName: row.receiver_name || UPI_RECEIVER_NAME,
    utrNumber: row.utr_number || '',
    paymentScreenshotURL: row.payment_screenshot_media_id
      ? `/api/admin/payments/${encodeURIComponent(row.payment_id)}/screenshot`
      : '',
    hasScreenshot: Boolean(row.payment_screenshot_media_id),
    paymentDate: formatDateOnly(row.payment_date),
    paymentStatus: normalizePaymentStatus(row.payment_status),
    rejectionReason: row.rejection_reason || '',
    verifiedBy: row.verified_by || null,
    verifiedAt: row.verified_at instanceof Date ? row.verified_at.toISOString() : null,
    submittedAt: row.submitted_at instanceof Date ? row.submitted_at.toISOString() : null,
    createdByAdmin: Boolean(row.created_by_admin),
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : null,
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : null,
  };
}

async function recordPaymentAudit(
  client: pg.PoolClient,
  entry: {
    paymentId: string;
    applicationId: string;
    studentId: string;
    action: string;
    actorType: 'student' | 'admin';
    actorId: string;
    reason?: string;
  },
): Promise<void> {
  const id = `aud_${crypto.randomBytes(10).toString('hex')}`;
  await client.query(
    `INSERT INTO bfctc_payment_audit_logs (id, payment_id, application_id, student_id, action, actor_type, actor_id, reason)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      id,
      entry.paymentId,
      entry.applicationId,
      entry.studentId,
      entry.action,
      entry.actorType,
      entry.actorId,
      entry.reason || '',
    ],
  );
}

function extractMediaId(url: string): string | null {
  if (!url || !url.startsWith('/api/media/')) return null;
  const id = url.slice('/api/media/'.length).split('?')[0];
  return isSafeId(id) ? id : null;
}

function requireDatabaseConfigured(_req: Request, res: Response, next: NextFunction): void {
  if (!DATABASE_URL) {
    res.status(503).json({
      error: 'DATABASE_URL is not configured on the server. Add it in Vercel Project Settings → Environment Variables.',
    });
    return;
  }
  ensureSchema()
    .then(() => next())
    .catch((error) => {
      console.error('Database schema initialization failed:', error);
      res.status(503).json({ error: 'Unable to connect to Neon PostgreSQL database.' });
    });
}

export function createApiApp(): Express {
  const app = express();
  app.set('trust proxy', 1);

  // Skip json body parsing if a serverless runtime already parsed req.body
  app.use((req, res, next) => {
    if (req.body && typeof req.body === 'object' && Object.keys(req.body).length > 0) {
      next();
      return;
    }
    express.json({ limit: '10mb' })(req, res, next);
  });

  // Security headers
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // Guard all /api routes with DB configuration + lazy schema init
  app.use('/api', requireDatabaseConfigured);

  // Health check
  app.get('/api/health', async (_req, res) => {
    try {
      await pool.query('SELECT 1');
      res.json({ ok: true, database: 'neon-postgresql' });
    } catch (error) {
      console.error('Health check failed:', error);
      res.status(503).json({ ok: false, error: 'Database connection unavailable.' });
    }
  });

  // Serve public student photo / archived card images safely from PostgreSQL.
  // Payment screenshots (is_private = TRUE) are strictly blocked on this public route.
  app.get('/api/media/:id', async (req, res) => {
    const id = req.params.id;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Invalid media ID.' });
      return;
    }
    try {
      const result = await pool.query(
        'SELECT mime_type, data, is_private FROM media_assets WHERE id = $1',
        [id],
      );
      if (result.rowCount === 0) {
        res.status(404).end();
        return;
      }
      const row = result.rows[0] as { mime_type: string; data: Buffer; is_private: boolean };
      if (row.is_private) {
        res.status(403).json({ error: 'Administrator authentication required.' });
        return;
      }
      if (!ALLOWED_MIME_TYPES.has(row.mime_type)) {
        res.status(415).end();
        return;
      }
      res.setHeader('Content-Type', row.mime_type);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      res.send(row.data);
    } catch (error) {
      console.error('Media read error:', error);
      res.status(500).end();
    }
  });

  // --- Admin Auth Status / First-Run Setup / Login ---

  app.get('/api/auth/status', async (req, res) => {
    try {
      const envPasscode = Boolean(process.env.ADMIN_PASSCODE?.trim());
      const dbResult = await pool.query(
        'SELECT 1 FROM admin_credentials LIMIT 1',
      );
      const dbClaimed = (dbResult.rowCount ?? 0) > 0;
      const configured = dbClaimed || envPasscode;
      const tokenAdmin = getAuthenticatedAdmin(req);
      const liveSuperAdmin = tokenAdmin ? await verifyLiveSuperAdmin(tokenAdmin) : null;
      res.json({
        configured,
        source: dbClaimed ? 'db' : envPasscode ? 'env' : 'unclaimed',
        authenticated: Boolean(liveSuperAdmin),
        admin: liveSuperAdmin
          ? {
              email: liveSuperAdmin.email,
              role: SUPER_ADMIN_ROLE,
              isPrimary: true,
            }
          : null,
      });
    } catch (error) {
      console.error('Auth status error:', error);
      res.status(500).json({ error: 'Unable to check authentication status.' });
    }
  });

  // One-time atomic first-run Super Admin setup (permanently locked once configured)
  app.post('/api/auth/setup', async (req, res) => {
    if (process.env.ADMIN_PASSCODE?.trim()) {
      res.status(409).json({
        error: 'Super Admin access is already managed via server environment configuration.',
      });
      return;
    }

    const emailRaw =
      typeof req.body?.email === 'string'
        ? req.body.email.trim().toLowerCase()
        : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!emailRaw || !emailRaw.includes('@')) {
      res.status(400).json({ error: 'Enter a valid administrator email address.' });
      return;
    }
    if (!isSuperAdminEmail(emailRaw)) {
      res.status(403).json({
        error: 'Only the authorized Super Admin account may be configured.',
      });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Administrator password must be at least 8 characters.' });
      return;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('LOCK TABLE admin_credentials IN EXCLUSIVE MODE');
      const existing = await client.query('SELECT COUNT(*)::int AS count FROM admin_credentials');
      if (Number(existing.rows[0]?.count ?? 0) > 0) {
        await client.query('ROLLBACK');
        res.status(409).json({ error: 'Super Admin account has already been configured.' });
        return;
      }

      const passwordHash = hashPassword(password);
      await client.query(
        `INSERT INTO admin_credentials (id, email, password_hash, role, is_active)
         VALUES ($1, $2, $3, $4, TRUE)`,
        ['super_admin', SUPER_ADMIN_EMAIL, passwordHash, SUPER_ADMIN_ROLE],
      );
      await client.query('COMMIT');

      const token = signSessionToken(SUPER_ADMIN_EMAIL);
      res.status(201).json({
        token,
        admin: {
          email: SUPER_ADMIN_EMAIL,
          role: SUPER_ADMIN_ROLE,
          isPrimary: true,
        },
      });
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Admin setup error:', error);
      res.status(500).json({ error: 'Unable to complete administrator setup.' });
    } finally {
      client.release();
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    const emailInput = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!emailInput || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    try {
      const countRes = await pool.query('SELECT COUNT(*)::int AS count FROM admin_credentials');
      const hasDbAdmins = Number(countRes.rows[0]?.count ?? 0) > 0;
      if (hasDbAdmins) {
        const result = await pool.query(
          'SELECT email, password_hash, role, is_active FROM admin_credentials WHERE LOWER(email) = $1 LIMIT 1',
          [emailInput],
        );
        if (!result.rowCount || result.rowCount === 0) {
          res.status(401).json({ error: 'Invalid administrator credentials.' });
          return;
        }
        const stored = result.rows[0] as {
          email: string;
          password_hash: string;
          role: string;
          is_active: boolean;
        };
        if (!verifyPassword(password, stored.password_hash)) {
          res.status(401).json({ error: 'Invalid administrator credentials.' });
          return;
        }
        if (
          !isSuperAdminEmail(stored.email) ||
          stored.role !== SUPER_ADMIN_ROLE ||
          stored.is_active !== true
        ) {
          res.status(403).json({
            error: 'Administrator access for this account has been revoked.',
          });
          return;
        }
        const token = signSessionToken(stored.email);
        res.json({
          token,
          admin: {
            email: stored.email,
            role: SUPER_ADMIN_ROLE,
            isPrimary: true,
          },
        });
        return;
      }

      const envPasscode = process.env.ADMIN_PASSCODE?.trim();
      if (envPasscode) {
        if (!isSuperAdminEmail(emailInput) || !safeEqualText(password, envPasscode)) {
          res.status(401).json({ error: 'Invalid administrator credentials.' });
          return;
        }
        const token = signSessionToken(SUPER_ADMIN_EMAIL);
        res.json({
          token,
          admin: {
            email: SUPER_ADMIN_EMAIL,
            role: SUPER_ADMIN_ROLE,
            isPrimary: true,
          },
        });
        return;
      }

      res.status(403).json({
        error: 'No Super Admin password has been configured yet. Complete first-run setup.',
      });
    } catch (error) {
      console.error('Admin login error:', error);
      res.status(500).json({ error: 'Sign-in failed. Please try again.' });
    }
  });

  // --- Public Student Registration ---

  app.post('/api/students', async (req, res) => {
    const fullName = sanitizeFullName(req.body?.fullName);
    const fatherName = sanitizeFullName(req.body?.fatherName);
    const course = req.body?.course;
    const contactNumber = sanitizeContactNumber(req.body?.contactNumber);
    const rollNumber = sanitizeRollNumber(req.body?.rollNumber);

    const nameErr = validateName(fullName);
    if (nameErr) {
      res.status(400).json({ error: nameErr });
      return;
    }
    const fatherErr = validateFatherName(fatherName);
    if (fatherErr) {
      res.status(400).json({ error: fatherErr });
      return;
    }
    const courseErr = validateCourse(course);
    if (courseErr) {
      res.status(400).json({ error: courseErr });
      return;
    }
    const phoneErr = validateContact(contactNumber);
    if (phoneErr) {
      res.status(400).json({ error: phoneErr });
      return;
    }
    const rollErr = validateRollNumber(rollNumber);
    if (rollErr) {
      res.status(400).json({ error: rollErr });
      return;
    }

    const parsedPhoto = parseDataUrlImage(req.body?.photoDataUrl);
    if (parsedPhoto.error || !parsedPhoto.image) {
      res.status(400).json({ error: parsedPhoto.error || 'Student photograph is required.' });
      return;
    }

    const studentId = `stu_${crypto.randomBytes(12).toString('hex')}`;
    const paymentId = `pay_${crypto.randomBytes(12).toString('hex')}`;
    const applicationId = generateApplicationId();
    const photoId = `pho_${crypto.randomBytes(12).toString('hex')}`;
    const paymentToken = crypto.randomBytes(24).toString('base64url');
    const paymentTokenHash = sha256Hex(paymentToken);
    const photographURL = `/api/media/${photoId}`;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const duplicate = await client.query(
        'SELECT 1 FROM students WHERE LOWER(roll_number) = LOWER($1) LIMIT 1',
        [rollNumber],
      );
      if (duplicate.rowCount && duplicate.rowCount > 0) {
        await client.query('ROLLBACK');
        res.status(409).json({
          error: 'This Roll No. is already registered. Please enter a unique Roll No.',
        });
        return;
      }

      await client.query(
        `INSERT INTO media_assets (id, mime_type, data, is_private) VALUES ($1, $2, $3, FALSE)`,
        [photoId, parsedPhoto.image.mimeType, parsedPhoto.image.buffer],
      );

      // Strictly ignore any client-supplied payment fields: student registrations are always UNPAID.
      const inserted = await client.query(
        `INSERT INTO students (
           id, application_id, full_name, father_name, photograph_url, course, contact_number, roll_number,
           status, id_card_url, card_upload_token_hash, payment_status, payment_required, created_by_admin
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active', '', $9, 'UNPAID', TRUE, FALSE)
         RETURNING ${STUDENT_SELECT_COLS}`,
        [studentId, applicationId, fullName, fatherName, photographURL, course, contactNumber, rollNumber, paymentTokenHash],
      );

      await client.query(
        `INSERT INTO bfctc_payments (
           payment_id, application_id, student_id, payment_amount, payment_method, upi_id, receiver_name, payment_status
         ) VALUES ($1, $2, $3, $4, 'UPI', $5, $6, 'UNPAID')`,
        [paymentId, applicationId, studentId, REGISTRATION_FEE_INR, UPI_ID, UPI_RECEIVER_NAME],
      );

      await recordPaymentAudit(client, {
        paymentId,
        applicationId,
        studentId,
        action: 'CREATED',
        actorType: 'student',
        actorId: applicationId,
        reason: 'Student registration saved as UNPAID awaiting Rs.100 UPI payment proof.',
      });

      await client.query('COMMIT');

      const student = mapStudentRow(inserted.rows[0] as StudentRow);
      res.status(201).json({
        student,
        applicationId,
        paymentToken,
        paymentSummary: {
          applicationId,
          studentId: student.id,
          studentName: student.fullName,
          fatherName: student.fatherName,
          course: student.course,
          rollNumber: student.rollNumber,
          contactNumber: student.contactNumber,
          paymentAmount: REGISTRATION_FEE_INR,
          paymentMethod: 'UPI',
          upiId: UPI_ID,
          receiverName: UPI_RECEIVER_NAME,
          utrNumber: '',
          paymentDate: '',
          paymentStatus: 'UNPAID',
          rejectionReason: '',
          hasScreenshot: false,
          submittedAt: null,
          verifiedAt: null,
          createdAt: student.createdAt,
          paymentToken,
        },
      });
    } catch (error) {
      await client.query('ROLLBACK');
      if (isUniqueViolation(error)) {
        res.status(409).json({
          error: 'This Roll No. is already registered. Please enter a unique Roll No.',
        });
        return;
      }
      console.error('Student registration error:', error);
      res.status(500).json({ error: 'Unable to save registration. Please try again.' });
    } finally {
      client.release();
    }
  });

  // --- Public Student Payment Lookup (Read-Only, Masked PII, Rate-Limited) & Proof Submission ---

  const LOOKUP_SELECT_SQL = `
    SELECT s.id AS student_id,
           s.full_name AS student_name,
           s.father_name,
           s.course,
           s.roll_number,
           s.contact_number,
           s.status AS student_status,
           s.payment_status AS student_payment_status,
           s.created_by_admin,
           s.created_at AS student_created_at,
           p.payment_id,
           p.payment_amount,
           p.payment_method,
           p.upi_id,
           p.receiver_name,
           p.utr_number,
           p.payment_screenshot_media_id,
           p.payment_date,
           p.payment_status,
           p.rejection_reason,
           p.verified_at,
           p.submitted_at,
           p.created_at AS payment_created_at
    FROM students s
    LEFT JOIN bfctc_payments p ON p.student_id = s.id`;

  app.post('/api/payments/lookup', async (req, res) => {
    if (!checkLookupRateLimit(req)) {
      res.status(429).json({
        error: 'Too many status lookup attempts. Please wait a few minutes and try again.',
      });
      return;
    }

    const lookupToken =
      typeof req.body?.lookupToken === 'string' ? req.body.lookupToken.trim() : '';
    const method =
      req.body?.method === 'rollNumber' || req.body?.method === 'contactNumber'
        ? req.body.method
        : '';
    const rawRoll = typeof req.body?.rollNumber === 'string' ? req.body.rollNumber : '';
    const rawContact = typeof req.body?.contactNumber === 'string' ? req.body.contactNumber : '';

    try {
      // Option A: Refresh or open a selected record via opaque HMAC-signed lookupToken
      if (lookupToken) {
        const studentId = verifyLookupToken(lookupToken);
        if (!studentId) {
          res.status(401).json({
            error: 'Your lookup session expired. Please search again using your Roll Number or Contact Number.',
          });
          return;
        }
        const result = await pool.query(`${LOOKUP_SELECT_SQL} WHERE s.id = $1 LIMIT 1`, [
          studentId,
        ]);
        if (result.rowCount === 0) {
          res.status(404).json({ error: 'No matching student registration was found.' });
          return;
        }
        const records = (result.rows as LookupPaymentJoinedRow[]).map(
          mapMaskedPaymentRecordSummary,
        );
        res.json({ method: 'token', matchCount: records.length, records });
        return;
      }

      // Option B: Search by Roll Number (case- & space-insensitive, strictly read-only)
      if (method === 'rollNumber' || (!method && rawRoll.trim())) {
        const normalizedRoll = normalizeRollForLookup(rawRoll);
        if (!normalizedRoll || normalizedRoll.length < 1 || normalizedRoll.length > MAX_ROLL_LENGTH) {
          res.status(400).json({ error: 'Please enter a valid registered Roll Number.' });
          return;
        }
        const result = await pool.query(
          `${LOOKUP_SELECT_SQL}
           WHERE UPPER(REGEXP_REPLACE(s.roll_number, '\\s+', '', 'g')) = $1
           ORDER BY s.created_at DESC
           LIMIT 5`,
          [normalizedRoll],
        );
        if (!result.rowCount || result.rowCount === 0) {
          res.status(404).json({
            error: 'No registration found with that Roll Number. Please check and try again.',
          });
          return;
        }
        const records = (result.rows as LookupPaymentJoinedRow[]).map(
          mapMaskedPaymentRecordSummary,
        );
        res.json({ method: 'rollNumber', matchCount: records.length, records });
        return;
      }

      // Option C: Search by Registered Contact Number (normalized to last 10 digits, strictly read-only)
      if (method === 'contactNumber' || (!method && rawContact.trim())) {
        const normalizedContact = normalizeContactForLookup(rawContact);
        if (!normalizedContact || !/^\d{10}$/.test(normalizedContact)) {
          res.status(400).json({
            error: 'Please enter a valid 10-digit registered Contact Number.',
          });
          return;
        }
        const result = await pool.query(
          `${LOOKUP_SELECT_SQL}
           WHERE LENGTH(REGEXP_REPLACE(s.contact_number, '\\D', '', 'g')) >= 10
             AND RIGHT(REGEXP_REPLACE(s.contact_number, '\\D', '', 'g'), 10) = $1
           ORDER BY s.created_at DESC
           LIMIT 20`,
          [normalizedContact],
        );
        if (!result.rowCount || result.rowCount === 0) {
          res.status(404).json({
            error: 'No registration found for that Contact Number. Please check and try again.',
          });
          return;
        }
        const records = (result.rows as LookupPaymentJoinedRow[]).map(
          mapMaskedPaymentRecordSummary,
        );
        res.json({ method: 'contactNumber', matchCount: records.length, records });
        return;
      }

      res.status(400).json({
        error: 'Select Roll Number or Registered Contact Number to check your status.',
      });
    } catch (error) {
      console.error('Payment lookup error:', error);
      res.status(500).json({ error: 'Unable to check registration status. Please try again.' });
    }
  });

  app.post('/api/payments/submit-proof', async (req, res) => {
    const lookupToken =
      typeof req.body?.lookupToken === 'string' ? req.body.lookupToken.trim() : '';
    const applicationId =
      typeof req.body?.applicationId === 'string'
        ? req.body.applicationId.trim().toUpperCase()
        : '';
    const paymentToken =
      typeof req.body?.paymentToken === 'string' ? req.body.paymentToken.trim() : '';
    const contactNumber = sanitizeContactNumber(req.body?.contactNumber);
    const utrNumber = sanitizeUtrNumber(req.body?.utrNumber);

    const verifiedStudentId = lookupToken ? verifyLookupToken(lookupToken) : null;
    if (lookupToken && !verifiedStudentId) {
      res.status(401).json({
        error: 'Your lookup session expired. Please search again using your Roll Number or Contact Number.',
      });
      return;
    }

    if (!verifiedStudentId && (!applicationId || (!paymentToken && !contactNumber))) {
      res.status(403).json({
        error: 'Please look up your registration first before submitting payment proof.',
      });
      return;
    }

    const utrErr = validateUtrNumber(utrNumber);
    if (utrErr) {
      res.status(400).json({ error: utrErr });
      return;
    }

    const dateCheck = validatePaymentDate(req.body?.paymentDate);
    if (dateCheck.error || !dateCheck.dateStr) {
      res.status(400).json({ error: dateCheck.error || 'Payment date is required.' });
      return;
    }

    const parsedScreenshot = parseDataUrlImage(req.body?.screenshotDataUrl);
    if (parsedScreenshot.error || !parsedScreenshot.image) {
      res.status(400).json({
        error: parsedScreenshot.error || 'Payment screenshot is required (JPG, PNG, or WEBP).',
      });
      return;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const existingRes = verifiedStudentId
        ? await client.query(
            `SELECT p.payment_id, COALESCE(p.application_id, s.application_id) AS application_id, s.id AS student_id,
                    s.full_name AS student_name, s.father_name, s.photograph_url AS student_photo_url,
                    s.course, s.roll_number, s.contact_number, s.status AS student_status,
                    s.payment_status AS student_payment_status, s.card_upload_token_hash,
                    s.created_by_admin, s.created_at AS student_created_at,
                    p.payment_amount, p.payment_method, p.upi_id, p.receiver_name,
                    p.utr_number, p.payment_screenshot_url, p.payment_screenshot_media_id,
                    p.payment_date, COALESCE(p.payment_status, s.payment_status) AS payment_status,
                    p.rejection_reason, p.verified_by, p.verified_at, p.submitted_at,
                    p.created_at, p.updated_at
             FROM students s
             LEFT JOIN bfctc_payments p ON p.student_id = s.id
             WHERE s.id = $1
             FOR UPDATE OF s`,
            [verifiedStudentId],
          )
        : await client.query(
            `SELECT p.payment_id, p.application_id, p.student_id,
                    s.full_name AS student_name, s.father_name, s.photograph_url AS student_photo_url,
                    s.course, s.roll_number, s.contact_number, s.status AS student_status,
                    s.payment_status AS student_payment_status, s.card_upload_token_hash,
                    s.created_by_admin, s.created_at AS student_created_at,
                    p.payment_amount, p.payment_method, p.upi_id, p.receiver_name,
                    p.utr_number, p.payment_screenshot_url, p.payment_screenshot_media_id,
                    p.payment_date, p.payment_status, p.rejection_reason,
                    p.verified_by, p.verified_at, p.submitted_at, p.created_at, p.updated_at
             FROM bfctc_payments p
             INNER JOIN students s ON s.id = p.student_id
             WHERE UPPER(p.application_id) = $1
             FOR UPDATE OF p, s`,
            [applicationId],
          );

      if (existingRes.rowCount === 0) {
        await client.query('ROLLBACK');
        res.status(404).json({ error: 'Matching registration not found.' });
        return;
      }

      const row = existingRes.rows[0] as JoinedPaymentRow & {
        card_upload_token_hash: string;
        student_status: string;
        student_payment_status: string | null;
        student_created_at: Date;
      };

      let tokenMatches = false;
      if (!verifiedStudentId) {
        const storedPhoneDigits = normalizeContactForLookup(row.contact_number);
        const inputPhoneDigits = normalizeContactForLookup(contactNumber);
        tokenMatches = Boolean(
          paymentToken && safeEqualText(sha256Hex(paymentToken), row.card_upload_token_hash),
        );
        const phoneMatches = Boolean(inputPhoneDigits && storedPhoneDigits === inputPhoneDigits);
        if (!tokenMatches && !phoneMatches) {
          await client.query('ROLLBACK');
          res.status(403).json({ error: 'Not authorized to submit payment proof for this registration.' });
          return;
        }
      }

      const effectiveStatus = normalizePaymentStatus(
        row.payment_status || row.student_payment_status,
      );

      // Only UNPAID and REJECTED applications may submit/resubmit payment proof.
      if (effectiveStatus !== 'UNPAID' && effectiveStatus !== 'REJECTED') {
        await client.query('ROLLBACK');
        res.status(409).json({
          error:
            effectiveStatus === 'VERIFIED' || effectiveStatus === 'FREE_ADMIN'
              ? effectiveStatus === 'FREE_ADMIN'
                ? 'This is a Free Admin Registration. No payment is required.'
                : 'Payment is already verified for this registration.'
              : 'Your payment proof is already submitted and awaiting administrator verification.',
        });
        return;
      }

      const isCreatingFreshPayment = !row.payment_id;
      const targetPaymentId = isCreatingFreshPayment
        ? `pay_${crypto.randomBytes(10).toString('hex')}`
        : row.payment_id;

      // Reject duplicate UTR numbers across all applications
      const dupUtr = await client.query(
        `SELECT 1 FROM bfctc_payments
         WHERE LOWER(utr_number) = LOWER($1) AND payment_id <> $2
         LIMIT 1`,
        [utrNumber, targetPaymentId],
      );
      if (dupUtr.rowCount && dupUtr.rowCount > 0) {
        await client.query('ROLLBACK');
        res.status(409).json({
          error: 'This UTR / Transaction Reference Number has already been submitted. Enter a unique transaction reference.',
        });
        return;
      }

      const newScreenshotId = `scr_${crypto.randomBytes(12).toString('hex')}`;
      const oldScreenshotId = row.payment_screenshot_media_id || '';
      const screenshotApiUrl = `/api/admin/payments/${encodeURIComponent(targetPaymentId)}/screenshot`;

      // Payment screenshots are strictly private (is_private = TRUE) — never served on public /api/media
      await client.query(
        `INSERT INTO media_assets (id, mime_type, data, is_private) VALUES ($1, $2, $3, TRUE)`,
        [newScreenshotId, parsedScreenshot.image.mimeType, parsedScreenshot.image.buffer],
      );

      const isResubmission = effectiveStatus === 'REJECTED';

      const updatedPay = isCreatingFreshPayment
        ? await client.query(
            `INSERT INTO bfctc_payments (
               payment_id, application_id, student_id, payment_amount, payment_method,
               upi_id, receiver_name, utr_number, payment_date, payment_screenshot_media_id,
               payment_screenshot_url, payment_status, rejection_reason, submitted_at, updated_at
             ) VALUES (
               $1, $2, $3, $4, 'UPI', $5, $6, $7, $8::date, $9, $10, 'VERIFICATION_PENDING', '', NOW(), NOW()
             )
             RETURNING payment_date, payment_status, rejection_reason, submitted_at, verified_at, updated_at`,
            [
              targetPaymentId,
              row.application_id,
              row.student_id,
              REGISTRATION_FEE_INR,
              UPI_ID,
              UPI_RECEIVER_NAME,
              utrNumber,
              dateCheck.dateStr,
              newScreenshotId,
              screenshotApiUrl,
            ],
          )
        : await client.query(
            `UPDATE bfctc_payments
             SET utr_number = $1,
                 payment_date = $2::date,
                 payment_screenshot_media_id = $3,
                 payment_screenshot_url = $4,
                 payment_status = 'VERIFICATION_PENDING',
                 rejection_reason = '',
                 submitted_at = NOW(),
                 updated_at = NOW()
             WHERE payment_id = $5
             RETURNING payment_date, payment_status, rejection_reason, submitted_at, verified_at, updated_at`,
            [utrNumber, dateCheck.dateStr, newScreenshotId, screenshotApiUrl, targetPaymentId],
          );

      row.payment_id = targetPaymentId;

      await client.query(
        `UPDATE students
         SET payment_status = 'VERIFICATION_PENDING', updated_at = NOW()
         WHERE id = $1`,
        [row.student_id],
      );

      if (oldScreenshotId) {
        await client.query('DELETE FROM media_assets WHERE id = $1', [oldScreenshotId]);
      }

      await recordPaymentAudit(client, {
        paymentId: row.payment_id,
        applicationId: row.application_id,
        studentId: row.student_id,
        action: isResubmission ? 'RESUBMITTED' : 'PROOF_SUBMITTED',
        actorType: 'student',
        actorId: row.roll_number,
        reason: `Submitted UTR ${utrNumber} dated ${dateCheck.dateStr}.`,
      });

      await client.query('COMMIT');

      const mergedLookup: LookupPaymentJoinedRow = {
        student_id: row.student_id,
        student_name: row.student_name,
        father_name: row.father_name,
        course: row.course,
        roll_number: row.roll_number,
        contact_number: row.contact_number,
        student_status: row.student_status,
        student_payment_status: 'VERIFICATION_PENDING',
        created_by_admin: row.created_by_admin,
        student_created_at: row.student_created_at,
        payment_id: row.payment_id,
        payment_amount: row.payment_amount,
        payment_method: row.payment_method,
        upi_id: row.upi_id,
        receiver_name: row.receiver_name,
        utr_number: utrNumber,
        payment_screenshot_media_id: newScreenshotId,
        payment_date: updatedPay.rows[0].payment_date,
        payment_status: 'VERIFICATION_PENDING',
        rejection_reason: '',
        verified_at: updatedPay.rows[0].verified_at,
        submitted_at: updatedPay.rows[0].submitted_at,
        payment_created_at: row.created_at,
      };

      const paymentRecord = mapMaskedPaymentRecordSummary(mergedLookup);

      if (verifiedStudentId) {
        res.json({
          message:
            'Your payment proof has been submitted successfully. Your ID card registration is awaiting administrative verification.',
          paymentRecord,
        });
        return;
      }

      const merged: JoinedPaymentRow = {
        ...row,
        utr_number: utrNumber,
        payment_date: updatedPay.rows[0].payment_date,
        payment_screenshot_media_id: newScreenshotId,
        payment_screenshot_url: screenshotApiUrl,
        payment_status: 'VERIFICATION_PENDING',
        rejection_reason: '',
        submitted_at: updatedPay.rows[0].submitted_at,
        verified_at: updatedPay.rows[0].verified_at,
        updated_at: updatedPay.rows[0].updated_at,
      };

      res.json({
        message:
          'Your payment proof has been submitted successfully. Your ID card registration is awaiting administrative verification.',
        paymentRecord,
        paymentSummary: mapPublicPaymentSummary(merged, tokenMatches ? paymentToken : undefined),
      });
    } catch (error) {
      await client.query('ROLLBACK');
      if (isUniqueViolation(error)) {
        res.status(409).json({
          error: 'This UTR / Transaction Reference Number has already been submitted. Enter a unique transaction reference.',
        });
        return;
      }
      console.error('Submit payment proof error:', error);
      res.status(500).json({ error: 'Unable to submit payment proof. Please try again.' });
    } finally {
      client.release();
    }
  });

  // Upload generated ID card PNG — strictly restricted to authenticated admins AND unlocked records (VERIFIED or FREE_ADMIN).
  app.post('/api/students/:id/card-png', requireAdmin, async (req, res) => {
    const studentId = req.params.id;
    if (!isSafeId(studentId)) {
      res.status(400).json({ error: 'Invalid student ID.' });
      return;
    }

    const parsedPng = parseDataUrlImage(req.body?.pngDataUrl);
    if (parsedPng.error || !parsedPng.image || parsedPng.image.mimeType !== 'image/png') {
      res.status(400).json({ error: parsedPng.error || 'A valid PNG ID card image is required.' });
      return;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const existingRes = await client.query(
        'SELECT id, id_card_url, payment_status FROM students WHERE id = $1 FOR UPDATE',
        [studentId],
      );
      if (existingRes.rowCount === 0) {
        await client.query('ROLLBACK');
        res.status(404).json({ error: 'Student record not found.' });
        return;
      }

      const row = existingRes.rows[0] as {
        id: string;
        id_card_url: string;
        payment_status: string;
      };

      if (!isIdCardUnlockedStatus(row.payment_status)) {
        await client.query('ROLLBACK');
        res.status(403).json({
          error: 'ID card generation is locked until the Rs.100 payment is manually verified by an administrator.',
        });
        return;
      }

      const newCardId = `crd_${crypto.randomBytes(12).toString('hex')}`;
      const newCardUrl = `/api/media/${newCardId}`;
      const oldCardId = extractMediaId(row.id_card_url);

      await client.query(
        'INSERT INTO media_assets (id, mime_type, data, is_private) VALUES ($1, $2, $3, FALSE)',
        [newCardId, 'image/png', parsedPng.image.buffer],
      );

      await client.query(
        'UPDATE students SET id_card_url = $1, updated_at = NOW() WHERE id = $2',
        [newCardUrl, studentId],
      );

      if (oldCardId) {
        await client.query('DELETE FROM media_assets WHERE id = $1', [oldCardId]);
      }

      await client.query('COMMIT');
      res.json({ idCardURL: newCardUrl });
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Card PNG upload error:', error);
      res.status(500).json({ error: 'Unable to save ID card image.' });
    } finally {
      client.release();
    }
  });

  // --- Admin Payment Verification & Reports Routes ---

  app.get('/api/admin/payments', requireAdmin, async (req, res) => {
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.toLowerCase() : 'all';
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const fromDate = typeof req.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from) ? req.query.from : '';
    const toDate = typeof req.query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to) ? req.query.to : '';

    try {
      const allRes = await pool.query(
        `SELECT p.payment_id, p.application_id, p.student_id,
                s.full_name AS student_name, s.father_name, s.photograph_url AS student_photo_url,
                s.course, s.roll_number, s.contact_number, s.created_by_admin,
                p.payment_amount, p.payment_method, p.upi_id, p.receiver_name,
                p.utr_number, p.payment_screenshot_url, p.payment_screenshot_media_id,
                p.payment_date, p.payment_status, p.rejection_reason,
                p.verified_by, p.verified_at, p.submitted_at, p.created_at, p.updated_at
         FROM bfctc_payments p
         INNER JOIN students s ON s.id = p.student_id
         ORDER BY COALESCE(p.submitted_at, p.created_at) DESC
         LIMIT 1000`,
      );

      const allMapped = (allRes.rows as JoinedPaymentRow[]).map(mapAdminPaymentRecord);

      // Compute KPI totals excluding FREE_ADMIN and unverified submissions from verified collection
      let totalSubmissions = 0;
      let pendingVerification = 0;
      let verifiedCount = 0;
      let rejectedCount = 0;
      let unpaidCount = 0;
      let freeAdminCount = 0;
      let totalVerifiedCollection = 0;

      for (const r of allMapped) {
        if (r.paymentStatus === 'FREE_ADMIN' || r.createdByAdmin) {
          freeAdminCount += 1;
          continue;
        }
        if (r.paymentStatus === 'UNPAID') {
          unpaidCount += 1;
          continue;
        }
        totalSubmissions += 1;
        if (r.paymentStatus === 'PROOF_SUBMITTED' || r.paymentStatus === 'VERIFICATION_PENDING') {
          pendingVerification += 1;
        } else if (r.paymentStatus === 'VERIFIED') {
          verifiedCount += 1;
          totalVerifiedCollection += Number(r.paymentAmount || 0);
        } else if (r.paymentStatus === 'REJECTED') {
          rejectedCount += 1;
        }
      }

      const filtered = allMapped.filter((r) => {
        if (statusFilter === 'pending') {
          if (r.paymentStatus !== 'PROOF_SUBMITTED' && r.paymentStatus !== 'VERIFICATION_PENDING') {
            return false;
          }
        } else if (statusFilter === 'verified') {
          if (r.paymentStatus !== 'VERIFIED') return false;
        } else if (statusFilter === 'rejected') {
          if (r.paymentStatus !== 'REJECTED') return false;
        } else if (statusFilter === 'unpaid') {
          if (r.paymentStatus !== 'UNPAID') return false;
        } else if (statusFilter === 'free') {
          if (r.paymentStatus !== 'FREE_ADMIN') return false;
        }

        if (search) {
          const hay = `${r.studentName} ${r.applicationId} ${r.utrNumber} ${r.rollNumber} ${r.course}`.toLowerCase();
          if (!hay.includes(search)) return false;
        }

        if (fromDate || toDate) {
          const refDate = (r.submittedAt || r.createdAt || '').slice(0, 10);
          if (fromDate && (!refDate || refDate < fromDate)) return false;
          if (toDate && (!refDate || refDate > toDate)) return false;
        }

        return true;
      });

      const freeAdminRes = await pool.query(
        `SELECT COUNT(*)::int AS count FROM students WHERE payment_status = 'FREE_ADMIN' OR created_by_admin = TRUE`,
      );
      const freeAdminCountFromStudents = Number(freeAdminRes.rows[0]?.count ?? 0);

      res.json({
        payments: filtered,
        stats: {
          totalSubmissions,
          pendingVerification,
          verifiedCount,
          rejectedCount,
          unpaidCount,
          freeAdminCount: freeAdminCountFromStudents,
          totalVerifiedCollection,
        },
      });
    } catch (error) {
      console.error('List admin payments error:', error);
      res.status(500).json({ error: 'Unable to fetch payment records.' });
    }
  });

  app.get('/api/admin/payments/:paymentId/screenshot', requireAdmin, async (req, res) => {
    const paymentId = req.params.paymentId;
    if (!isSafeId(paymentId)) {
      res.status(400).json({ error: 'Invalid payment ID.' });
      return;
    }
    try {
      const result = await pool.query(
        `SELECT m.mime_type, m.data
         FROM bfctc_payments p
         INNER JOIN media_assets m ON m.id = p.payment_screenshot_media_id
         WHERE p.payment_id = $1`,
        [paymentId],
      );
      if (result.rowCount === 0) {
        res.status(404).json({ error: 'Payment screenshot not found.' });
        return;
      }
      const row = result.rows[0] as { mime_type: string; data: Buffer };
      if (!ALLOWED_MIME_TYPES.has(row.mime_type)) {
        res.status(415).end();
        return;
      }
      res.setHeader('Content-Type', row.mime_type);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'private, no-store');
      res.send(row.data);
    } catch (error) {
      console.error('Payment screenshot fetch error:', error);
      res.status(500).json({ error: 'Unable to load payment screenshot.' });
    }
  });

  app.get('/api/admin/payments/:paymentId/audit', requireAdmin, async (req, res) => {
    const paymentId = req.params.paymentId;
    if (!isSafeId(paymentId)) {
      res.status(400).json({ error: 'Invalid payment ID.' });
      return;
    }
    try {
      const result = await pool.query(
        `SELECT id, payment_id, application_id, student_id, action, actor_type, actor_id, reason, created_at
         FROM bfctc_payment_audit_logs
         WHERE payment_id = $1
         ORDER BY created_at DESC`,
        [paymentId],
      );
      res.json({
        logs: result.rows.map((r) => ({
          id: r.id,
          paymentId: r.payment_id,
          applicationId: r.application_id,
          studentId: r.student_id,
          action: r.action,
          actorType: r.actor_type,
          actorId: r.actor_id,
          reason: r.reason || '',
          createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at),
        })),
      });
    } catch (error) {
      console.error('Payment audit fetch error:', error);
      res.status(500).json({ error: 'Unable to fetch audit trail.' });
    }
  });

  app.post('/api/admin/payments/:paymentId/approve', requireAdmin, async (req, res) => {
    const paymentId = req.params.paymentId;
    if (!isSafeId(paymentId)) {
      res.status(400).json({ error: 'Invalid payment ID.' });
      return;
    }
    const admin = (req as Request & { admin: SessionPayload }).admin;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const existingRes = await client.query(
        `SELECT payment_id, application_id, student_id, payment_status, utr_number, payment_screenshot_media_id
         FROM bfctc_payments
         WHERE payment_id = $1
         FOR UPDATE`,
        [paymentId],
      );
      if (existingRes.rowCount === 0) {
        await client.query('ROLLBACK');
        res.status(404).json({ error: 'Payment record not found.' });
        return;
      }
      const row = existingRes.rows[0] as {
        payment_id: string;
        application_id: string;
        student_id: string;
        payment_status: string;
        utr_number: string | null;
        payment_screenshot_media_id: string;
      };
      if (row.payment_status === 'FREE_ADMIN') {
        await client.query('ROLLBACK');
        res.status(409).json({ error: 'Free admin records do not require payment verification.' });
        return;
      }
      if (row.payment_status === 'UNPAID' || !row.utr_number || !row.payment_screenshot_media_id) {
        await client.query('ROLLBACK');
        res.status(400).json({
          error: 'Cannot verify payment before the student submits UTR and payment screenshot.',
        });
        return;
      }
      if (row.payment_status === 'VERIFIED') {
        await client.query('ROLLBACK');
        res.status(409).json({ error: 'This payment has already been verified.' });
        return;
      }

      await client.query(
        `UPDATE bfctc_payments
         SET payment_status = 'VERIFIED',
             rejection_reason = '',
             verified_by = $1,
             verified_at = NOW(),
             updated_at = NOW()
         WHERE payment_id = $2`,
        [admin.email, paymentId],
      );
      await client.query(
        `UPDATE students
         SET payment_status = 'VERIFIED', updated_at = NOW()
         WHERE id = $1`,
        [row.student_id],
      );

      await recordPaymentAudit(client, {
        paymentId: row.payment_id,
        applicationId: row.application_id,
        studentId: row.student_id,
        action: 'APPROVED',
        actorType: 'admin',
        actorId: admin.email,
        reason: `Manually verified UTR ${row.utr_number}. ID card generation unlocked.`,
      });

      const joinedRes = await client.query(
        `SELECT p.payment_id, p.application_id, p.student_id,
                s.full_name AS student_name, s.father_name, s.photograph_url AS student_photo_url,
                s.course, s.roll_number, s.contact_number, s.created_by_admin,
                p.payment_amount, p.payment_method, p.upi_id, p.receiver_name,
                p.utr_number, p.payment_screenshot_url, p.payment_screenshot_media_id,
                p.payment_date, p.payment_status, p.rejection_reason,
                p.verified_by, p.verified_at, p.submitted_at, p.created_at, p.updated_at
         FROM bfctc_payments p
         INNER JOIN students s ON s.id = p.student_id
         WHERE p.payment_id = $1`,
        [paymentId],
      );

      await client.query('COMMIT');
      res.json({ payment: mapAdminPaymentRecord(joinedRes.rows[0] as JoinedPaymentRow) });
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Approve payment error:', error);
      res.status(500).json({ error: 'Unable to approve payment.' });
    } finally {
      client.release();
    }
  });

  app.post('/api/admin/payments/:paymentId/reject', requireAdmin, async (req, res) => {
    const paymentId = req.params.paymentId;
    if (!isSafeId(paymentId)) {
      res.status(400).json({ error: 'Invalid payment ID.' });
      return;
    }
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.replace(/\s+/g, ' ').trim() : '';
    if (reason.length < 3) {
      res.status(400).json({ error: 'Please provide a clear rejection reason (at least 3 characters).' });
      return;
    }
    if (reason.length > 300) {
      res.status(400).json({ error: 'Rejection reason must not exceed 300 characters.' });
      return;
    }

    const admin = (req as Request & { admin: SessionPayload }).admin;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const existingRes = await client.query(
        `SELECT payment_id, application_id, student_id, payment_status, utr_number
         FROM bfctc_payments
         WHERE payment_id = $1
         FOR UPDATE`,
        [paymentId],
      );
      if (existingRes.rowCount === 0) {
        await client.query('ROLLBACK');
        res.status(404).json({ error: 'Payment record not found.' });
        return;
      }
      const row = existingRes.rows[0] as {
        payment_id: string;
        application_id: string;
        student_id: string;
        payment_status: string;
        utr_number: string | null;
      };
      if (row.payment_status === 'FREE_ADMIN') {
        await client.query('ROLLBACK');
        res.status(409).json({ error: 'Free admin records cannot be rejected as payments.' });
        return;
      }
      if (row.payment_status === 'UNPAID') {
        await client.query('ROLLBACK');
        res.status(400).json({ error: 'Cannot reject an unpaid application with no proof submitted.' });
        return;
      }
      if (row.payment_status === 'VERIFIED') {
        await client.query('ROLLBACK');
        res.status(409).json({ error: 'Verified payments cannot be rejected.' });
        return;
      }

      await client.query(
        `UPDATE bfctc_payments
         SET payment_status = 'REJECTED',
             rejection_reason = $1,
             verified_by = $2,
             verified_at = NOW(),
             updated_at = NOW()
         WHERE payment_id = $3`,
        [reason, admin.email, paymentId],
      );
      await client.query(
        `UPDATE students
         SET payment_status = 'REJECTED', updated_at = NOW()
         WHERE id = $1`,
        [row.student_id],
      );

      await recordPaymentAudit(client, {
        paymentId: row.payment_id,
        applicationId: row.application_id,
        studentId: row.student_id,
        action: 'REJECTED',
        actorType: 'admin',
        actorId: admin.email,
        reason,
      });

      const joinedRes = await client.query(
        `SELECT p.payment_id, p.application_id, p.student_id,
                s.full_name AS student_name, s.father_name, s.photograph_url AS student_photo_url,
                s.course, s.roll_number, s.contact_number, s.created_by_admin,
                p.payment_amount, p.payment_method, p.upi_id, p.receiver_name,
                p.utr_number, p.payment_screenshot_url, p.payment_screenshot_media_id,
                p.payment_date, p.payment_status, p.rejection_reason,
                p.verified_by, p.verified_at, p.submitted_at, p.created_at, p.updated_at
         FROM bfctc_payments p
         INNER JOIN students s ON s.id = p.student_id
         WHERE p.payment_id = $1`,
        [paymentId],
      );

      await client.query('COMMIT');
      res.json({ payment: mapAdminPaymentRecord(joinedRes.rows[0] as JoinedPaymentRow) });
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Reject payment error:', error);
      res.status(500).json({ error: 'Unable to reject payment.' });
    } finally {
      client.release();
    }
  });

  app.delete('/api/admin/payments/:paymentId', requireAdmin, async (req, res) => {
    const paymentId = req.params.paymentId;
    if (!isSafeId(paymentId)) {
      res.status(400).json({ error: 'Invalid payment ID.' });
      return;
    }

    const reason =
      typeof req.body?.reason === 'string' ? req.body.reason.replace(/\s+/g, ' ').trim() : '';
    const confirmVerifiedRemoval = req.body?.confirmVerifiedRemoval === true;
    const confirmationText =
      typeof req.body?.confirmationText === 'string'
        ? req.body.confirmationText.trim().toUpperCase()
        : '';

    const admin = (req as Request & { admin: SessionPayload }).admin;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const existingRes = await client.query(
        `SELECT p.payment_id, p.application_id, p.student_id, p.payment_amount, p.payment_status,
                p.utr_number, p.payment_date, p.payment_screenshot_media_id,
                p.verified_by, p.verified_at,
                s.roll_number, s.full_name AS student_name, s.payment_status AS student_payment_status,
                s.created_by_admin
         FROM bfctc_payments p
         INNER JOIN students s ON s.id = p.student_id
         WHERE p.payment_id = $1
         FOR UPDATE OF p, s`,
        [paymentId],
      );

      if (existingRes.rowCount === 0) {
        await client.query('ROLLBACK');
        res.status(404).json({ error: 'Payment record not found.' });
        return;
      }

      const row = existingRes.rows[0] as {
        payment_id: string;
        application_id: string;
        student_id: string;
        payment_amount: number;
        payment_status: string;
        utr_number: string | null;
        payment_date: Date | string | null;
        payment_screenshot_media_id: string | null;
        verified_by: string | null;
        verified_at: Date | null;
        roll_number: string;
        student_name: string;
        student_payment_status: string;
        created_by_admin: boolean;
      };

      const effectiveStatus = normalizePaymentStatus(row.payment_status);

      if (effectiveStatus === 'FREE_ADMIN' || row.created_by_admin) {
        await client.query('ROLLBACK');
        res.status(409).json({
          error: 'Free Admin registrations have no payment submission to delete.',
        });
        return;
      }

      const isVerified = effectiveStatus === 'VERIFIED';
      const minReasonLen = isVerified ? 5 : 3;
      if (reason.length < minReasonLen) {
        await client.query('ROLLBACK');
        res.status(400).json({
          error: `Please provide a clear deletion reason (at least ${minReasonLen} characters).`,
        });
        return;
      }
      if (reason.length > 300) {
        await client.query('ROLLBACK');
        res.status(400).json({ error: 'Deletion reason must not exceed 300 characters.' });
        return;
      }

      if (isVerified) {
        if (!confirmVerifiedRemoval || confirmationText !== 'DELETE') {
          await client.query('ROLLBACK');
          res.status(400).json({
            error:
              'Deleting a verified payment record requires elevated confirmation. Check the acknowledgment box and type DELETE.',
          });
          return;
        }
      }

      // Build immutable minimal audit record BEFORE removing the submission row
      const payDateStr = formatDateOnly(row.payment_date) || 'N/A';
      const verifiedAtIso =
        row.verified_at instanceof Date ? row.verified_at.toISOString() : 'N/A';
      const auditReason = isVerified
        ? [
            `Deleted verified payment record`,
            `Amount: ₹${Number(row.payment_amount || REGISTRATION_FEE_INR)}`,
            `UTR: ${row.utr_number || 'N/A'}`,
            `PayDate: ${payDateStr}`,
            `VerifiedBy: ${row.verified_by || 'N/A'}`,
            `VerifiedAt: ${verifiedAtIso}`,
            `AdminReason: ${reason}`,
            `No refund issued; student VERIFIED status preserved.`,
          ].join(' | ')
        : [
            `Deleted payment submission`,
            `PreviousStatus: ${effectiveStatus}`,
            `UTR: ${row.utr_number || 'N/A'}`,
            `PayDate: ${payDateStr}`,
            `AdminReason: ${reason}`,
            `Student workflow reset to UNPAID (PAYMENT NOT SUBMITTED).`,
          ].join(' | ');

      await recordPaymentAudit(client, {
        paymentId: row.payment_id,
        applicationId: row.application_id,
        studentId: row.student_id,
        action: isVerified ? 'VERIFIED_PAYMENT_DELETED' : 'PAYMENT_DELETED',
        actorType: 'admin',
        actorId: admin.email,
        reason: auditReason,
      });

      // Remove ONLY the selected payment record (never touches students table deletion, IDs, photos, or cards)
      const deletedRes = await client.query(
        `DELETE FROM bfctc_payments WHERE payment_id = $1`,
        [row.payment_id],
      );
      if (deletedRes.rowCount !== 1) {
        await client.query('ROLLBACK');
        res.status(500).json({ error: 'Unable to delete payment record safely.' });
        return;
      }

      // For unpaid / unverified / rejected records, return student payment workflow to UNPAID (PAYMENT NOT SUBMITTED).
      // For VERIFIED records, preserve the verified student status intact!
      let nextStudentPaymentStatus = row.student_payment_status;
      if (!isVerified) {
        await client.query(
          `UPDATE students
           SET payment_status = 'UNPAID', updated_at = NOW()
           WHERE id = $1 AND payment_status <> 'FREE_ADMIN' AND payment_status <> 'VERIFIED'`,
          [row.student_id],
        );
        nextStudentPaymentStatus = 'UNPAID';
      }

      // Delete associated payment screenshot ONLY if it is a private payment screenshot (scr_*)
      // and is not referenced by any other payment record or student profile/card.
      let screenshotDeleted = false;
      const screenshotMediaId = (row.payment_screenshot_media_id || '').trim();
      if (screenshotMediaId && screenshotMediaId.startsWith('scr_') && isSafeId(screenshotMediaId)) {
        const payRefCheck = await client.query(
          `SELECT COUNT(*)::int AS cnt FROM bfctc_payments WHERE payment_screenshot_media_id = $1`,
          [screenshotMediaId],
        );
        const studentRefCheck = await client.query(
          `SELECT COUNT(*)::int AS cnt
           FROM students
           WHERE POSITION($1 IN COALESCE(photograph_url, '')) > 0
              OR POSITION($1 IN COALESCE(id_card_url, '')) > 0`,
          [screenshotMediaId],
        );
        const totalRefs =
          Number(payRefCheck.rows[0]?.cnt ?? 0) + Number(studentRefCheck.rows[0]?.cnt ?? 0);
        if (totalRefs === 0) {
          const delMedia = await client.query(
            `DELETE FROM media_assets WHERE id = $1 AND is_private = TRUE`,
            [screenshotMediaId],
          );
          screenshotDeleted = Boolean(delMedia.rowCount && delMedia.rowCount > 0);
        }
      }

      await client.query('COMMIT');

      res.json({
        deletedPaymentId: row.payment_id,
        studentName: row.student_name,
        rollNumber: row.roll_number,
        wasVerified: isVerified,
        nextStudentPaymentStatus,
        screenshotDeleted,
        auditPreserved: true,
        message: isVerified
          ? `Removed verified payment proof record for ${row.student_name} (${row.roll_number}). A financial audit record was preserved, no refund was issued, and the student's VERIFIED status was kept intact.`
          : `Deleted payment submission for ${row.student_name} (${row.roll_number}). Student status returned to PAYMENT NOT SUBMITTED so fresh payment proof can be submitted.`,
      });
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Delete payment error:', error);
      res.status(500).json({ error: 'Unable to delete payment record. No changes were applied.' });
    } finally {
      client.release();
    }
  });

  // --- Admin Free Student ID Creation (bypasses Rs.100 payment completely) ---

  app.post('/api/admin/students/free', requireAdmin, async (req, res) => {
    const admin = (req as Request & { admin: SessionPayload }).admin;
    const fullName = sanitizeFullName(req.body?.fullName);
    const fatherName = sanitizeFullName(req.body?.fatherName);
    const course = req.body?.course;
    const contactNumber = sanitizeContactNumber(req.body?.contactNumber);
    const rollNumber = sanitizeRollNumber(req.body?.rollNumber);

    const nameErr = validateName(fullName);
    if (nameErr) {
      res.status(400).json({ error: nameErr });
      return;
    }
    const fatherErr = validateFatherName(fatherName);
    if (fatherErr) {
      res.status(400).json({ error: fatherErr });
      return;
    }
    const courseErr = validateCourse(course);
    if (courseErr) {
      res.status(400).json({ error: courseErr });
      return;
    }
    const phoneErr = validateContact(contactNumber);
    if (phoneErr) {
      res.status(400).json({ error: phoneErr });
      return;
    }
    const rollErr = validateRollNumber(rollNumber);
    if (rollErr) {
      res.status(400).json({ error: rollErr });
      return;
    }

    const parsedPhoto = parseDataUrlImage(req.body?.photoDataUrl);
    if (parsedPhoto.error || !parsedPhoto.image) {
      res.status(400).json({ error: parsedPhoto.error || 'Student photograph is required.' });
      return;
    }

    const studentId = `stu_${crypto.randomBytes(12).toString('hex')}`;
    const paymentId = `pay_${crypto.randomBytes(12).toString('hex')}`;
    const applicationId = generateApplicationId();
    const photoId = `pho_${crypto.randomBytes(12).toString('hex')}`;
    const tokenHash = sha256Hex(crypto.randomBytes(24).toString('base64url'));
    const photographURL = `/api/media/${photoId}`;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const duplicate = await client.query(
        'SELECT 1 FROM students WHERE LOWER(roll_number) = LOWER($1) LIMIT 1',
        [rollNumber],
      );
      if (duplicate.rowCount && duplicate.rowCount > 0) {
        await client.query('ROLLBACK');
        res.status(409).json({
          error: 'This Roll No. is already registered. Please enter a unique Roll No.',
        });
        return;
      }

      await client.query(
        `INSERT INTO media_assets (id, mime_type, data, is_private) VALUES ($1, $2, $3, FALSE)`,
        [photoId, parsedPhoto.image.mimeType, parsedPhoto.image.buffer],
      );

      const inserted = await client.query(
        `INSERT INTO students (
           id, application_id, full_name, father_name, photograph_url, course, contact_number, roll_number,
           status, id_card_url, card_upload_token_hash, payment_status, payment_required, created_by_admin
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'active', '', $9, 'FREE_ADMIN', FALSE, TRUE)
         RETURNING ${STUDENT_SELECT_COLS}`,
        [studentId, applicationId, fullName, fatherName, photographURL, course, contactNumber, rollNumber, tokenHash],
      );

      // No UTR, no screenshot, payment_amount = 0, excluded from verified revenue collection.
      await client.query(
        `INSERT INTO bfctc_payments (
           payment_id, application_id, student_id, payment_amount, payment_method, upi_id, receiver_name,
           utr_number, payment_status, verified_by, verified_at
         ) VALUES ($1, $2, $3, 0, 'FREE_ADMIN', '', $4, NULL, 'FREE_ADMIN', $5, NOW())`,
        [paymentId, applicationId, studentId, UPI_RECEIVER_NAME, admin.email],
      );

      await recordPaymentAudit(client, {
        paymentId,
        applicationId,
        studentId,
        action: 'FREE_ADMIN_CREATED',
        actorType: 'admin',
        actorId: admin.email,
        reason: 'Created directly by administrator with Rs.0 fee (payment bypassed).',
      });

      await client.query('COMMIT');
      res.status(201).json({
        student: mapStudentRow(inserted.rows[0] as StudentRow),
      });
    } catch (error) {
      await client.query('ROLLBACK');
      if (isUniqueViolation(error)) {
        res.status(409).json({
          error: 'This Roll No. is already registered. Please enter a unique Roll No.',
        });
        return;
      }
      console.error('Free admin student create error:', error);
      res.status(500).json({ error: 'Unable to create student ID record.' });
    } finally {
      client.release();
    }
  });

  // --- Admin Student Management Routes ---

  app.get('/api/admin/students', requireAdmin, async (_req, res) => {
    try {
      const result = await pool.query(
        `SELECT ${STUDENT_SELECT_COLS}
         FROM students
         ORDER BY created_at DESC
         LIMIT 500`,
      );
      res.json({
        students: (result.rows as StudentRow[]).map(mapStudentRow),
      });
    } catch (error) {
      console.error('List students error:', error);
      res.status(500).json({ error: 'Unable to fetch student records.' });
    }
  });

  // Strictly READ-ONLY bulk export metadata (zero writes, zero sensitive fields).
  app.get('/api/admin/export/meta', requireAdmin, async (_req, res) => {
    try {
      const [summaryRes, batchesRes, coursesRes] = await Promise.all([
        pool.query(
          `SELECT
             COUNT(*) FILTER (WHERE status = 'active')::int AS total_active,
             COUNT(*) FILTER (
               WHERE status = 'active'
                 AND payment_status IN ('VERIFIED', 'FREE_ADMIN')
                 AND id_card_url IS NOT NULL AND id_card_url <> ''
             )::int AS total_eligible,
             COUNT(*) FILTER (
               WHERE status = 'active'
                 AND payment_status IN ('VERIFIED', 'FREE_ADMIN')
                 AND (id_card_url IS NULL OR id_card_url = '')
             )::int AS approved_without_card
           FROM students`,
        ),
        pool.query(
          `SELECT
             TO_CHAR(created_at, 'YYYY-MM') AS batch,
             COUNT(*) FILTER (
               WHERE status = 'active'
                 AND payment_status IN ('VERIFIED', 'FREE_ADMIN')
                 AND id_card_url IS NOT NULL AND id_card_url <> ''
             )::int AS eligible_count,
             COUNT(*)::int AS total_count
           FROM students
           WHERE created_at IS NOT NULL
           GROUP BY 1
           ORDER BY 1 DESC`,
        ),
        pool.query(
          `SELECT
             course,
             COUNT(*)::int AS eligible_count
           FROM students
           WHERE status = 'active'
             AND payment_status IN ('VERIFIED', 'FREE_ADMIN')
             AND id_card_url IS NOT NULL AND id_card_url <> ''
           GROUP BY 1
           ORDER BY 2 DESC, 1 ASC`,
        ),
      ]);

      const summary = summaryRes.rows[0] as {
        total_active: number;
        total_eligible: number;
        approved_without_card: number;
      };

      res.json({
        totalActive: Number(summary?.total_active ?? 0),
        totalEligible: Number(summary?.total_eligible ?? 0),
        approvedWithoutCard: Number(summary?.approved_without_card ?? 0),
        batches: (batchesRes.rows as { batch: string; eligible_count: number; total_count: number }[]).map(
          (r) => ({
            batch: r.batch,
            eligibleCount: Number(r.eligible_count ?? 0),
            totalCount: Number(r.total_count ?? 0),
          }),
        ),
        courses: (coursesRes.rows as { course: string; eligible_count: number }[]).map((r) => ({
          course: r.course,
          eligibleCount: Number(r.eligible_count ?? 0),
        })),
      });
    } catch (error) {
      console.error('Export metadata error:', error);
      res.status(500).json({ error: 'Unable to load export metadata.' });
    }
  });

  // Strictly READ-ONLY paginated export query for eligible approved students with generated ID cards.
  // Never performs INSERT/UPDATE/DELETE and never returns passwords, credentials, UPI info, or payment screenshots.
  app.get('/api/admin/export/students', requireAdmin, async (req, res) => {
    const rawPage = Number.parseInt(String(req.query.page ?? '1'), 10);
    const rawPageSize = Number.parseInt(String(req.query.pageSize ?? '100'), 10);
    const page = Number.isFinite(rawPage) && rawPage >= 1 ? rawPage : 1;
    const pageSize =
      Number.isFinite(rawPageSize) && rawPageSize >= 1 ? Math.min(rawPageSize, 200) : 100;

    const course = typeof req.query.course === 'string' ? req.query.course.trim() : 'all';
    const batch = typeof req.query.batch === 'string' ? req.query.batch.trim() : 'all';
    const fromDate =
      typeof req.query.from === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.from)
        ? req.query.from
        : '';
    const toDate =
      typeof req.query.to === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.query.to)
        ? req.query.to
        : '';

    const whereClauses: string[] = [
      `status = 'active'`,
      `payment_status IN ('VERIFIED', 'FREE_ADMIN')`,
    ];
    const params: unknown[] = [];

    if (course && course !== 'all') {
      if (!APPROVED_COURSES.has(course)) {
        res.status(400).json({ error: 'Invalid course filter.' });
        return;
      }
      params.push(course);
      whereClauses.push(`course = $${params.length}`);
    }

    if (batch && batch !== 'all') {
      if (!/^\d{4}-\d{2}$/.test(batch)) {
        res.status(400).json({ error: 'Invalid batch filter.' });
        return;
      }
      params.push(batch);
      whereClauses.push(`TO_CHAR(created_at, 'YYYY-MM') = $${params.length}`);
    }

    if (fromDate) {
      params.push(fromDate);
      whereClauses.push(`created_at::date >= $${params.length}::date`);
    }

    if (toDate) {
      params.push(toDate);
      whereClauses.push(`created_at::date <= $${params.length}::date`);
    }

    const baseWhereSql = whereClauses.join(' AND ');
    const eligibleWhereSql = `${baseWhereSql} AND id_card_url IS NOT NULL AND id_card_url <> ''`;

    try {
      const [countRes, missingCardRes] = await Promise.all([
        pool.query(`SELECT COUNT(*)::int AS total FROM students WHERE ${eligibleWhereSql}`, params),
        pool.query(
          `SELECT COUNT(*)::int AS missing_count FROM students WHERE ${baseWhereSql} AND (id_card_url IS NULL OR id_card_url = '')`,
          params,
        ),
      ]);

      const total = Number(countRes.rows[0]?.total ?? 0);
      const approvedWithoutCard = Number(missingCardRes.rows[0]?.missing_count ?? 0);
      const totalPages = Math.max(1, Math.ceil(total / pageSize));
      const offset = (page - 1) * pageSize;

      const listParams = [...params, pageSize, offset];
      const rowsRes = await pool.query(
        `SELECT id, application_id, full_name, father_name, course, roll_number, contact_number,
                photograph_url, id_card_url, status, payment_status, created_at,
                TO_CHAR(created_at, 'YYYY-MM') AS batch
         FROM students
         WHERE ${eligibleWhereSql}
         ORDER BY created_at ASC, id ASC
         LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
        listParams,
      );

      res.json({
        students: rowsRes.rows.map((r) => ({
          id: String(r.id),
          applicationId: String(r.application_id || ''),
          fullName: String(r.full_name || ''),
          fatherName: String(r.father_name || ''),
          course: String(r.course || ''),
          rollNumber: String(r.roll_number || ''),
          contactNumber: String(r.contact_number || ''),
          photographURL: String(r.photograph_url || ''),
          idCardURL: String(r.id_card_url || ''),
          status: r.status === 'disabled' ? 'disabled' : 'active',
          paymentStatus: normalizePaymentStatus(String(r.payment_status || 'UNPAID')),
          createdAt: r.created_at instanceof Date ? r.created_at.toISOString() : null,
          batch: String(r.batch || ''),
        })),
        page,
        pageSize,
        total,
        totalPages,
        approvedWithoutCard,
      });
    } catch (error) {
      console.error('Export students page error:', error);
      res.status(500).json({ error: 'Unable to fetch eligible student records for export.' });
    }
  });

  app.get('/api/admin/students/:id', requireAdmin, async (req, res) => {
    const id = req.params.id;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Invalid student ID.' });
      return;
    }
    try {
      const result = await pool.query(
        `SELECT ${STUDENT_SELECT_COLS}
         FROM students
         WHERE id = $1`,
        [id],
      );
      if (result.rowCount === 0) {
        res.status(404).json({ error: 'Student not found.' });
        return;
      }
      res.json({ student: mapStudentRow(result.rows[0] as StudentRow) });
    } catch (error) {
      console.error('Get student error:', error);
      res.status(500).json({ error: 'Unable to load student record.' });
    }
  });

  app.patch('/api/admin/students/:id', requireAdmin, async (req, res) => {
    const id = req.params.id;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Invalid student ID.' });
      return;
    }

    const fullName = sanitizeFullName(req.body?.fullName);
    const hasFatherInput = req.body?.fatherName !== undefined;
    const nextFatherInput = hasFatherInput ? sanitizeFullName(req.body?.fatherName) : '';
    const course = req.body?.course;
    const contactNumber = sanitizeContactNumber(req.body?.contactNumber);
    const status = req.body?.status === 'disabled' ? 'disabled' : 'active';
    const hasRollInput = req.body?.rollNumber !== undefined;
    const nextRollInput = hasRollInput ? sanitizeRollNumber(req.body?.rollNumber) : '';

    const nameErr = validateName(fullName);
    if (nameErr) {
      res.status(400).json({ error: nameErr });
      return;
    }
    if (hasFatherInput) {
      const fatherErr = validateFatherName(nextFatherInput);
      if (fatherErr) {
        res.status(400).json({ error: fatherErr });
        return;
      }
    }
    const courseErr = validateCourse(course);
    if (courseErr) {
      res.status(400).json({ error: courseErr });
      return;
    }
    const phoneErr = validateContact(contactNumber);
    if (phoneErr) {
      res.status(400).json({ error: phoneErr });
      return;
    }
    if (hasRollInput) {
      const rollErr = validateRollNumber(nextRollInput);
      if (rollErr) {
        res.status(400).json({ error: rollErr });
        return;
      }
    }

    let replacementPhoto: ParsedImage | null = null;
    if (typeof req.body?.photoDataUrl === 'string' && req.body.photoDataUrl.length > 0) {
      const parsed = parseDataUrlImage(req.body.photoDataUrl);
      if (parsed.error || !parsed.image) {
        res.status(400).json({ error: parsed.error || 'Invalid replacement photograph.' });
        return;
      }
      replacementPhoto = parsed.image;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const existingRes = await client.query(
        'SELECT photograph_url, roll_number, father_name FROM students WHERE id = $1 FOR UPDATE',
        [id],
      );
      if (existingRes.rowCount === 0) {
        await client.query('ROLLBACK');
        res.status(404).json({ error: 'Student record not found.' });
        return;
      }

      const fatherNameToSave = hasFatherInput
        ? nextFatherInput
        : String(existingRes.rows[0].father_name || '');

      const rollNumberToSave = hasRollInput
        ? nextRollInput
        : String(existingRes.rows[0].roll_number);

      if (hasRollInput) {
        const duplicate = await client.query(
          'SELECT 1 FROM students WHERE LOWER(roll_number) = LOWER($1) AND id <> $2 LIMIT 1',
          [rollNumberToSave, id],
        );
        if (duplicate.rowCount && duplicate.rowCount > 0) {
          await client.query('ROLLBACK');
          res.status(409).json({
            error: 'Another student is already registered with this Roll No.',
          });
          return;
        }
      }

      let nextPhotoUrl = String(existingRes.rows[0].photograph_url);
      let oldPhotoId: string | null = null;
      if (replacementPhoto) {
        const newPhotoId = `pho_${crypto.randomBytes(12).toString('hex')}`;
        await client.query(
          'INSERT INTO media_assets (id, mime_type, data) VALUES ($1, $2, $3)',
          [newPhotoId, replacementPhoto.mimeType, replacementPhoto.buffer],
        );
        oldPhotoId = extractMediaId(nextPhotoUrl);
        nextPhotoUrl = `/api/media/${newPhotoId}`;
      }

      const updated = await client.query(
        `UPDATE students
         SET full_name = $1, father_name = $2, course = $3, contact_number = $4, roll_number = $5, photograph_url = $6, status = $7, updated_at = NOW()
         WHERE id = $8
         RETURNING ${STUDENT_SELECT_COLS}`,
        [fullName, fatherNameToSave, course, contactNumber, rollNumberToSave, nextPhotoUrl, status, id],
      );

      if (oldPhotoId) {
        await client.query('DELETE FROM media_assets WHERE id = $1', [oldPhotoId]);
      }

      await client.query('COMMIT');
      res.json({ student: mapStudentRow(updated.rows[0] as StudentRow) });
    } catch (error) {
      await client.query('ROLLBACK');
      if (isUniqueViolation(error)) {
        res.status(409).json({
          error: 'Another student is already registered with this Roll No.',
        });
        return;
      }
      console.error('Update student error:', error);
      res.status(500).json({ error: 'Unable to update student record.' });
    } finally {
      client.release();
    }
  });

  app.patch('/api/admin/students/:id/status', requireAdmin, async (req, res) => {
    const id = req.params.id;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Invalid student ID.' });
      return;
    }
    const status = req.body?.status === 'disabled' ? 'disabled' : 'active';
    try {
      const updated = await pool.query(
        `UPDATE students
         SET status = $1, updated_at = NOW()
         WHERE id = $2
         RETURNING ${STUDENT_SELECT_COLS}`,
        [status, id],
      );
      if (updated.rowCount === 0) {
        res.status(404).json({ error: 'Student record not found.' });
        return;
      }
      res.json({ student: mapStudentRow(updated.rows[0] as StudentRow) });
    } catch (error) {
      console.error('Toggle status error:', error);
      res.status(500).json({ error: 'Unable to update student status.' });
    }
  });

  app.delete('/api/admin/students/:id', requireAdmin, async (req, res) => {
    const id = req.params.id;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Invalid student ID.' });
      return;
    }
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      // Capture any private payment screenshots before cascading deletion removes payment rows
      const shotRes = await client.query(
        `SELECT payment_screenshot_media_id FROM bfctc_payments WHERE student_id = $1 AND payment_screenshot_media_id <> ''`,
        [id],
      );
      const screenshotIds = shotRes.rows.map((r) => String(r.payment_screenshot_media_id));

      const existing = await client.query(
        'DELETE FROM students WHERE id = $1 RETURNING photograph_url, id_card_url',
        [id],
      );
      if (existing.rowCount === 0) {
        await client.query('ROLLBACK');
        res.status(404).json({ error: 'Student record not found.' });
        return;
      }
      const row = existing.rows[0] as { photograph_url: string; id_card_url: string };
      for (const url of [row.photograph_url, row.id_card_url]) {
        const mediaId = extractMediaId(url);
        if (mediaId) {
          await client.query('DELETE FROM media_assets WHERE id = $1', [mediaId]);
        }
      }
      for (const scrId of screenshotIds) {
        await client.query('DELETE FROM media_assets WHERE id = $1', [scrId]);
      }
      await client.query('COMMIT');
      res.json({ ok: true });
    } catch (error) {
      await client.query('ROLLBACK');
      console.error('Delete student error:', error);
      res.status(500).json({ error: 'Unable to delete student record.' });
    } finally {
      client.release();
    }
  });

  // Unknown API route returns JSON 404
  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  return app;
}
