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

const INSTITUTE_ADMIN_EMAIL = 'devilkashyup@gmail.com';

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
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );

          CREATE TABLE IF NOT EXISTS students (
            id TEXT PRIMARY KEY,
            full_name TEXT NOT NULL,
            father_name TEXT NOT NULL DEFAULT '',
            photograph_url TEXT NOT NULL,
            course TEXT NOT NULL,
            contact_number TEXT NOT NULL,
            roll_number TEXT NOT NULL UNIQUE,
            status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disabled')),
            id_card_url TEXT NOT NULL DEFAULT '',
            card_upload_token_hash TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );

          ALTER TABLE students
            ADD COLUMN IF NOT EXISTS father_name TEXT NOT NULL DEFAULT '';

          CREATE TABLE IF NOT EXISTS admin_credentials (
            id TEXT PRIMARY KEY,
            email TEXT NOT NULL UNIQUE,
            password_hash TEXT NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );

          CREATE INDEX IF NOT EXISTS idx_students_created_at ON students (created_at DESC);
          CREATE INDEX IF NOT EXISTS idx_students_status ON students (status);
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
  role: 'admin';
  exp: number;
}

function signSessionToken(email: string): string {
  const payload: SessionPayload = {
    email,
    role: 'admin',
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
    if (!payload || payload.role !== 'admin' || typeof payload.exp !== 'number') return null;
    if (Date.now() > payload.exp) return null;
    return payload;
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

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const admin = getAuthenticatedAdmin(req);
  if (!admin) {
    res.status(401).json({ error: 'Administrator sign-in required.' });
    return;
  }
  (req as Request & { admin?: SessionPayload }).admin = admin;
  next();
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
  full_name: string;
  father_name: string;
  photograph_url: string;
  course: string;
  contact_number: string;
  roll_number: string;
  status: string;
  id_card_url: string;
  created_at: Date;
  updated_at: Date;
}

function mapStudentRow(row: StudentRow) {
  return {
    id: row.id,
    fullName: row.full_name,
    fatherName: row.father_name || '',
    photographURL: row.photograph_url,
    course: row.course,
    contactNumber: row.contact_number,
    rollNumber: row.roll_number,
    status: row.status === 'disabled' ? 'disabled' : 'active',
    idCardURL: row.id_card_url || '',
    createdAt: row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at),
    updatedAt: row.updated_at instanceof Date ? row.updated_at.toISOString() : String(row.updated_at),
  };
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

  // Serve stored images safely from PostgreSQL
  app.get('/api/media/:id', async (req, res) => {
    const id = req.params.id;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Invalid media ID.' });
      return;
    }
    try {
      const result = await pool.query(
        'SELECT mime_type, data FROM media_assets WHERE id = $1',
        [id],
      );
      if (result.rowCount === 0) {
        res.status(404).end();
        return;
      }
      const row = result.rows[0] as { mime_type: string; data: Buffer };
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
      const admin = getAuthenticatedAdmin(req);
      res.json({
        configured,
        source: dbClaimed ? 'db' : envPasscode ? 'env' : 'unclaimed',
        authenticated: Boolean(admin),
        admin: admin ? { email: admin.email, role: admin.role } : null,
      });
    } catch (error) {
      console.error('Auth status error:', error);
      res.status(500).json({ error: 'Unable to check authentication status.' });
    }
  });

  // One-time atomic first-run admin setup
  app.post('/api/auth/setup', async (req, res) => {
    if (process.env.ADMIN_PASSCODE?.trim()) {
      res.status(409).json({
        error: 'Admin passcode is already managed via server environment configuration.',
      });
      return;
    }

    const emailRaw =
      typeof req.body?.email === 'string'
        ? req.body.email.trim().toLowerCase()
        : INSTITUTE_ADMIN_EMAIL;
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!emailRaw || !emailRaw.includes('@')) {
      res.status(400).json({ error: 'Enter a valid administrator email address.' });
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
        res.status(409).json({ error: 'Administrator account has already been configured.' });
        return;
      }

      const passwordHash = hashPassword(password);
      await client.query(
        `INSERT INTO admin_credentials (id, email, password_hash)
         VALUES ($1, $2, $3)`,
        ['primary_admin', emailRaw, passwordHash],
      );
      await client.query('COMMIT');

      const token = signSessionToken(emailRaw);
      res.status(201).json({
        token,
        admin: { email: emailRaw, role: 'admin' },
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
          'SELECT email, password_hash FROM admin_credentials WHERE LOWER(email) = $1 LIMIT 1',
          [emailInput],
        );
        if (!result.rowCount || result.rowCount === 0) {
          res.status(401).json({ error: 'Invalid administrator credentials.' });
          return;
        }
        const stored = result.rows[0] as { email: string; password_hash: string };
        if (!verifyPassword(password, stored.password_hash)) {
          res.status(401).json({ error: 'Invalid administrator credentials.' });
          return;
        }
        const token = signSessionToken(stored.email);
        res.json({ token, admin: { email: stored.email, role: 'admin' } });
        return;
      }

      const envPasscode = process.env.ADMIN_PASSCODE?.trim();
      if (envPasscode) {
        if (
          emailInput !== INSTITUTE_ADMIN_EMAIL.toLowerCase() ||
          !safeEqualText(password, envPasscode)
        ) {
          res.status(401).json({ error: 'Invalid administrator credentials.' });
          return;
        }
        const token = signSessionToken(INSTITUTE_ADMIN_EMAIL);
        res.json({ token, admin: { email: INSTITUTE_ADMIN_EMAIL, role: 'admin' } });
        return;
      }

      res.status(403).json({
        error: 'No administrator password has been configured yet. Complete first-run setup.',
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
    const photoId = `pho_${crypto.randomBytes(12).toString('hex')}`;
    const cardUploadToken = crypto.randomBytes(24).toString('base64url');
    const cardUploadTokenHash = sha256Hex(cardUploadToken);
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
        `INSERT INTO media_assets (id, mime_type, data) VALUES ($1, $2, $3)`,
        [photoId, parsedPhoto.image.mimeType, parsedPhoto.image.buffer],
      );

      const inserted = await client.query(
        `INSERT INTO students (
           id, full_name, father_name, photograph_url, course, contact_number, roll_number, status, id_card_url, card_upload_token_hash
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'active', '', $8)
         RETURNING id, full_name, father_name, photograph_url, course, contact_number, roll_number, status, id_card_url, created_at, updated_at`,
        [studentId, fullName, fatherName, photographURL, course, contactNumber, rollNumber, cardUploadTokenHash],
      );

      await client.query('COMMIT');

      res.status(201).json({
        student: mapStudentRow(inserted.rows[0] as StudentRow),
        cardUploadToken,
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

  // Upload generated ID card PNG
  app.post('/api/students/:id/card-png', async (req, res) => {
    const studentId = req.params.id;
    if (!isSafeId(studentId)) {
      res.status(400).json({ error: 'Invalid student ID.' });
      return;
    }

    const admin = getAuthenticatedAdmin(req);
    const uploadToken = typeof req.body?.cardUploadToken === 'string' ? req.body.cardUploadToken : '';

    const parsedPng = parseDataUrlImage(req.body?.pngDataUrl);
    if (parsedPng.error || !parsedPng.image || parsedPng.image.mimeType !== 'image/png') {
      res.status(400).json({ error: parsedPng.error || 'A valid PNG ID card image is required.' });
      return;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const existingRes = await client.query(
        'SELECT id, id_card_url, card_upload_token_hash FROM students WHERE id = $1 FOR UPDATE',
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
        card_upload_token_hash: string;
      };

      if (!admin) {
        if (!uploadToken || !safeEqualText(sha256Hex(uploadToken), row.card_upload_token_hash)) {
          await client.query('ROLLBACK');
          res.status(403).json({ error: 'Not authorized to attach an ID card to this record.' });
          return;
        }
        if (row.id_card_url) {
          await client.query('ROLLBACK');
          res.status(409).json({ error: 'An ID card PNG has already been attached.' });
          return;
        }
      }

      const newCardId = `crd_${crypto.randomBytes(12).toString('hex')}`;
      const newCardUrl = `/api/media/${newCardId}`;
      const oldCardId = extractMediaId(row.id_card_url);

      await client.query(
        'INSERT INTO media_assets (id, mime_type, data) VALUES ($1, $2, $3)',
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

  // --- Admin Student Management Routes ---

  app.get('/api/admin/students', requireAdmin, async (_req, res) => {
    try {
      const result = await pool.query(
        `SELECT id, full_name, father_name, photograph_url, course, contact_number, roll_number, status, id_card_url, created_at, updated_at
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

  app.get('/api/admin/students/:id', requireAdmin, async (req, res) => {
    const id = req.params.id;
    if (!isSafeId(id)) {
      res.status(400).json({ error: 'Invalid student ID.' });
      return;
    }
    try {
      const result = await pool.query(
        `SELECT id, full_name, father_name, photograph_url, course, contact_number, roll_number, status, id_card_url, created_at, updated_at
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
         RETURNING id, full_name, father_name, photograph_url, course, contact_number, roll_number, status, id_card_url, created_at, updated_at`,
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
         RETURNING id, full_name, father_name, photograph_url, course, contact_number, roll_number, status, id_card_url, created_at, updated_at`,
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
