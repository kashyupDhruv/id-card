import { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileDown,
  Loader2,
  Printer,
  RefreshCw,
  ShieldCheck,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import { SearchableCourseSelect } from '../components/SearchableCourseSelect';
import { StudentIdCard } from '../components/StudentIdCard';
import { ID_CARD_SPEC, INSTITUTE, type CourseName } from '../constants/institute';
import { parseFriendlyError } from '../lib/api';
import { createFreeAdminStudent, uploadIdCardPng } from '../services/studentService';
import type { AppRoute, StudentRecord } from '../types/student';
import {
  captureIdCardPngDataUrl,
  dataUrlToBlob,
  downloadIdCardPdfFromElement,
  downloadIdCardPngFromElement,
} from '../utils/idCardExport';
import {
  sanitizeContactNumber,
  sanitizeFullName,
  sanitizeRollNumber,
  validateContactNumber,
  validateCourse,
  validateFatherName,
  validatePhotoFile,
  validateRollNumber,
  validateStudentName,
} from '../utils/validation';

interface AdminCreateFreeIdPageProps {
  onStudentCreated: (student: StudentRecord) => void;
  onStudentUpdated: (student: StudentRecord) => void;
  onNavigate: (route: AppRoute) => void;
}

export function AdminCreateFreeIdPage({
  onStudentCreated,
  onStudentUpdated,
  onNavigate,
}: AdminCreateFreeIdPageProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const createdCardRef = useRef<HTMLDivElement>(null);

  const [fullName, setFullName] = useState('');
  const [fatherName, setFatherName] = useState('');
  const [course, setCourse] = useState('');
  const [contactNumber, setContactNumber] = useState('');
  const [rollNumber, setRollNumber] = useState('');
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState('');

  const [errors, setErrors] = useState<{
    fullName?: string | null;
    fatherName?: string | null;
    course?: string | null;
    contactNumber?: string | null;
    rollNumber?: string | null;
    photoFile?: string | null;
  }>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [createdStudent, setCreatedStudent] = useState<StudentRecord | null>(null);
  const [actionBusy, setActionBusy] = useState<'png' | 'pdf' | 'regen' | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    };
  }, [photoPreviewUrl]);

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    if (!file) return;
    const err = validatePhotoFile(file);
    if (err) {
      setErrors((prev) => ({ ...prev, photoFile: err }));
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    setPhotoFile(file);
    setPhotoPreviewUrl(URL.createObjectURL(file));
    setErrors((prev) => ({ ...prev, photoFile: null }));
    setSubmitError(null);
  }

  function handleRemovePhoto() {
    if (photoPreviewUrl) URL.revokeObjectURL(photoPreviewUrl);
    setPhotoFile(null);
    setPhotoPreviewUrl('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  }

  function resetForm() {
    setFullName('');
    setFatherName('');
    setCourse('');
    setContactNumber('');
    setRollNumber('');
    handleRemovePhoto();
    setErrors({});
    setSubmitError(null);
    setActionNotice(null);
    setCreatedStudent(null);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitError(null);

    const nextErrors = {
      fullName: validateStudentName(fullName),
      fatherName: validateFatherName(fatherName),
      photoFile: validatePhotoFile(photoFile),
      course: validateCourse(course),
      contactNumber: validateContactNumber(contactNumber),
      rollNumber: validateRollNumber(rollNumber),
    };
    setErrors(nextErrors);

    if (
      nextErrors.fullName ||
      nextErrors.fatherName ||
      nextErrors.photoFile ||
      nextErrors.course ||
      nextErrors.contactNumber ||
      nextErrors.rollNumber
    ) {
      return;
    }

    setSubmitting(true);
    try {
      const student = await createFreeAdminStudent({
        fullName: sanitizeFullName(fullName),
        fatherName: sanitizeFullName(fatherName),
        course,
        contactNumber: sanitizeContactNumber(contactNumber),
        rollNumber: sanitizeRollNumber(rollNumber),
        photoFile,
      });
      setCreatedStudent(student);
      onStudentCreated(student);
      setActionNotice(null);
    } catch (error) {
      setSubmitError(parseFriendlyError(error));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDownloadPng() {
    if (!createdCardRef.current || !createdStudent) return;
    setActionBusy('png');
    setActionNotice(null);
    try {
      await downloadIdCardPngFromElement(createdCardRef.current, createdStudent.rollNumber);
    } catch (e) {
      setActionNotice(parseFriendlyError(e));
    } finally {
      setActionBusy(null);
    }
  }

  async function handleDownloadPdf() {
    if (!createdCardRef.current || !createdStudent) return;
    setActionBusy('pdf');
    setActionNotice(null);
    try {
      await downloadIdCardPdfFromElement(createdCardRef.current, createdStudent.rollNumber);
    } catch (e) {
      setActionNotice(parseFriendlyError(e));
    } finally {
      setActionBusy(null);
    }
  }

  async function handleArchiveCard() {
    if (!createdCardRef.current || !createdStudent) return;
    setActionBusy('regen');
    setActionNotice(null);
    try {
      const dataUrl = await captureIdCardPngDataUrl(createdCardRef.current);
      const url = await uploadIdCardPng(
        createdStudent.id,
        createdStudent.rollNumber,
        dataUrlToBlob(dataUrl),
      );
      const updated = { ...createdStudent, idCardURL: url, updatedAt: new Date() };
      setCreatedStudent(updated);
      onStudentUpdated(updated);
      setActionNotice('Card image archived to database.');
    } catch (e) {
      setActionNotice(parseFriendlyError(e));
    } finally {
      setActionBusy(null);
    }
  }

  if (createdStudent) {
    return (
      <div className="space-y-6">
        <div className="no-print flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold text-[#0b1f4d]">
              Free Admin ID Card Ready
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              Created directly with <strong className="text-[#0891b2]">FREE_ADMIN</strong> status
              (₹0 fee, no UTR required, excluded from revenue collection).
            </p>
          </div>
          <button
            type="button"
            onClick={resetForm}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#0b1f4d] px-4 py-2 text-sm font-semibold text-white hover:bg-[#112d6e] self-start"
          >
            <UserPlus className="h-4 w-4" />
            Create Another Free ID
          </button>
        </div>

        <div className="grid items-start gap-8 lg:grid-cols-[auto_1fr]">
          <div className="print-only-card-container flex justify-center">
            <div className="overflow-hidden rounded-lg border border-slate-200 shadow-lg">
              <StudentIdCard ref={createdCardRef} student={createdStudent} />
            </div>
          </div>

          <div className="no-print space-y-5 rounded-xl border border-slate-200 bg-white p-6">
            <div className="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              <div>
                <p className="font-bold">Student ID Created (Payment Bypassed)</p>
                <p className="mt-0.5 text-xs">
                  Application ID: <span className="font-mono font-semibold">{createdStudent.applicationId}</span> ·
                  Payment Status: <span className="font-mono font-semibold">FREE_ADMIN</span> · Fee: ₹0
                </p>
              </div>
            </div>

            <dl className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs text-slate-500">Full Name</dt>
                <dd className="font-semibold text-[#0b1f4d]">{createdStudent.fullName}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Father&apos;s Name</dt>
                <dd className="font-medium text-slate-900">{createdStudent.fatherName}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Roll No.</dt>
                <dd className="font-mono font-semibold text-[#0891b2]">{createdStudent.rollNumber}</dd>
              </div>
              <div>
                <dt className="text-xs text-slate-500">Contact</dt>
                <dd className="font-mono text-slate-900">{createdStudent.contactNumber}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-xs text-slate-500">Course</dt>
                <dd className="font-medium text-slate-900">{createdStudent.course}</dd>
              </div>
            </dl>

            <div className="flex flex-wrap gap-2.5 border-t border-slate-200 pt-5">
              <button
                type="button"
                onClick={() => void handleDownloadPng()}
                disabled={actionBusy !== null}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-[#0b1f4d] px-4 py-2 text-sm font-semibold text-white hover:bg-[#112d6e] disabled:opacity-60"
              >
                {actionBusy === 'png' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Download className="h-4 w-4" />
                )}
                Download PNG
              </button>
              <button
                type="button"
                onClick={() => void handleDownloadPdf()}
                disabled={actionBusy !== null}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[#0b1f4d] bg-white px-4 py-2 text-sm font-semibold text-[#0b1f4d] hover:bg-slate-50 disabled:opacity-60"
              >
                {actionBusy === 'pdf' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <FileDown className="h-4 w-4" />
                )}
                Download PDF
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50"
              >
                <Printer className="h-4 w-4" />
                Print CR80
              </button>
              <button
                type="button"
                onClick={() => void handleArchiveCard()}
                disabled={actionBusy !== null}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-[#0891b2] bg-white px-4 py-2 text-sm font-semibold text-[#0891b2] hover:bg-[#f0f9ff] disabled:opacity-60"
              >
                {actionBusy === 'regen' ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                Save Card to DB
              </button>
              <button
                type="button"
                onClick={() =>
                  onNavigate({ page: 'admin-student-detail', studentId: createdStudent.id })
                }
                className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100"
              >
                Open / Edit Record
              </button>
            </div>

            {actionNotice && <p className="text-xs text-slate-600">{actionNotice}</p>}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="inline-flex items-center gap-1.5 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-semibold text-[#0b1f4d]">
          <ShieldCheck className="h-3.5 w-3.5 text-[#0891b2]" />
          Admin Free Issuance · ₹0 Fee
        </div>
        <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-[#0b1f4d]">
          Create Student ID – Free
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          Directly create and generate an official CR80 student ID card without UPI payment, QR
          code, UTR, or screenshot verification.
        </p>
      </div>

      <div className="grid items-start gap-8 lg:grid-cols-[1.15fr_0.85fr]">
        <form
          onSubmit={handleSubmit}
          noValidate
          className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
        >
          {submitError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <p>{submitError}</p>
            </div>
          )}

          <div>
            <label htmlFor="free-full-name" className="block text-sm font-semibold text-[#0b1f4d]">
              1. Student Full Name <span className="text-red-600">*</span>
            </label>
            <input
              id="free-full-name"
              type="text"
              required
              maxLength={100}
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                if (errors.fullName) setErrors((p) => ({ ...p, fullName: null }));
              }}
              placeholder="Enter student full name"
              className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
            />
            {errors.fullName && <p className="mt-1 text-xs text-red-600">{errors.fullName}</p>}
          </div>

          <div>
            <label htmlFor="free-father-name" className="block text-sm font-semibold text-[#0b1f4d]">
              2. Father&apos;s Name <span className="text-red-600">*</span>
            </label>
            <input
              id="free-father-name"
              type="text"
              required
              maxLength={100}
              value={fatherName}
              onChange={(e) => {
                setFatherName(e.target.value);
                if (errors.fatherName) setErrors((p) => ({ ...p, fatherName: null }));
              }}
              placeholder="Enter father's name"
              className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
            />
            {errors.fatherName && <p className="mt-1 text-xs text-red-600">{errors.fatherName}</p>}
          </div>

          <div>
            <label htmlFor="free-photo" className="block text-sm font-semibold text-[#0b1f4d]">
              3. Student Photograph <span className="text-red-600">*</span>
            </label>
            <div className="mt-2 flex items-center gap-4">
              <div className="relative h-24 w-20 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                {photoPreviewUrl ? (
                  <>
                    <img
                      src={photoPreviewUrl}
                      alt="Student photograph preview"
                      className="h-full w-full object-cover object-top"
                    />
                    <button
                      type="button"
                      onClick={handleRemovePhoto}
                      aria-label="Remove photo"
                      className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-slate-900/75 text-white"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </>
                ) : (
                  <div className="flex h-full items-center justify-center text-[11px] text-slate-400">
                    No photo
                  </div>
                )}
              </div>
              <div>
                <input
                  ref={fileInputRef}
                  id="free-photo"
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="sr-only"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-dashed border-slate-300 bg-slate-50 px-4 py-2 text-sm font-medium text-[#0b1f4d] hover:border-[#0891b2]"
                >
                  <Upload className="h-4 w-4" />
                  {photoFile ? 'Replace Photograph' : 'Upload Photograph'}
                </button>
                <p className="mt-1 text-xs text-slate-500">JPG, JPEG, PNG, WEBP · Max 5 MB</p>
              </div>
            </div>
            {errors.photoFile && <p className="mt-1 text-xs text-red-600">{errors.photoFile}</p>}
          </div>

          <div>
            <label htmlFor="free-course" className="block text-sm font-semibold text-[#0b1f4d]">
              4. Course Selection <span className="text-red-600">*</span>
            </label>
            <div className="mt-1.5">
              <SearchableCourseSelect
                id="free-course"
                value={course}
                onChange={(selected) => {
                  setCourse(selected);
                  if (errors.course) setErrors((p) => ({ ...p, course: null }));
                }}
                error={errors.course}
              />
            </div>
            {errors.course && <p className="mt-1 text-xs text-red-600">{errors.course}</p>}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="free-contact" className="block text-sm font-semibold text-[#0b1f4d]">
                5. Contact Number <span className="text-red-600">*</span>
              </label>
              <input
                id="free-contact"
                type="tel"
                required
                maxLength={20}
                value={contactNumber}
                onChange={(e) => {
                  setContactNumber(e.target.value);
                  if (errors.contactNumber) setErrors((p) => ({ ...p, contactNumber: null }));
                }}
                placeholder="XXXXXXXXXX"
                className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-slate-300 px-3.5 py-2 font-mono text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
              />
              {errors.contactNumber && (
                <p className="mt-1 text-xs text-red-600">{errors.contactNumber}</p>
              )}
            </div>

            <div>
              <label htmlFor="free-roll" className="block text-sm font-semibold text-[#0b1f4d]">
                6. Roll No. <span className="text-red-600">*</span>
              </label>
              <input
                id="free-roll"
                type="text"
                required
                maxLength={30}
                value={rollNumber}
                onChange={(e) => {
                  setRollNumber(e.target.value);
                  if (errors.rollNumber) setErrors((p) => ({ ...p, rollNumber: null }));
                }}
                placeholder="XXXX"
                className="mt-1.5 block min-h-[44px] w-full rounded-lg border border-slate-300 px-3.5 py-2 font-mono text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
              />
              {errors.rollNumber && (
                <p className="mt-1 text-xs text-red-600">{errors.rollNumber}</p>
              )}
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#0b1f4d] px-6 py-3 text-sm font-semibold text-white hover:bg-[#112d6e] disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Creating Free ID Card...
              </>
            ) : (
              <>
                <UserPlus className="h-4 w-4" />
                Create &amp; Generate Free ID Card
              </>
            )}
          </button>
        </form>

        <aside className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-baseline justify-between gap-2 border-b border-slate-200 pb-3">
            <h2 className="font-display text-sm font-bold text-[#0b1f4d]">Live Card Preview</h2>
            <span className="font-mono text-[11px] text-slate-500">
              {ID_CARD_SPEC.widthMm}mm × {ID_CARD_SPEC.heightMm}mm
            </span>
          </div>
          <div className="mt-5 flex justify-center overflow-x-auto">
            <div className="overflow-hidden rounded-[8px] shadow-lg">
              <StudentIdCard
                student={{
                  fullName: fullName.trim() || 'XXXX',
                  fatherName: fatherName.trim() || 'XXXX',
                  photographURL: photoPreviewUrl || INSTITUTE.samplePreviewPhotoPath,
                  course: (course || 'XXXX') as CourseName,
                  contactNumber: contactNumber.trim() || 'XXXXXXXXXX',
                  rollNumber: sanitizeRollNumber(rollNumber) || 'XXXX',
                }}
              />
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
