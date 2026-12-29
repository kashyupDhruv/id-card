import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2, Upload, X } from 'lucide-react';
import { SearchableCourseSelect } from '../components/SearchableCourseSelect';
import { StudentIdCard } from '../components/StudentIdCard';
import { ID_CARD_SPEC, INSTITUTE, type CourseName } from '../constants/institute';
import { parseFriendlyError } from '../lib/api';
import { registerStudent, type RegisterStudentResult } from '../services/studentService';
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

interface RegistrationPageProps {
  initialCourse?: CourseName | '';
  onSuccess: (result: RegisterStudentResult) => void;
  onCheckPaymentStatus?: () => void;
}

export function RegistrationPage({
  initialCourse = '',
  onSuccess,
  onCheckPaymentStatus,
}: RegistrationPageProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [fullName, setFullName] = useState('');
  const [fatherName, setFatherName] = useState('');
  const [course, setCourse] = useState<string>(initialCourse);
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

  useEffect(() => {
    if (initialCourse) setCourse(initialCourse);
  }, [initialCourse]);

  useEffect(() => {
    return () => {
      if (photoPreviewUrl) {
        URL.revokeObjectURL(photoPreviewUrl);
      }
    };
  }, [photoPreviewUrl]);

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    if (!file) return;

    const validationError = validatePhotoFile(file);
    if (validationError) {
      setErrors((prev) => ({ ...prev, photoFile: validationError }));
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
      const created = await registerStudent({
        fullName: sanitizeFullName(fullName),
        fatherName: sanitizeFullName(fatherName),
        course,
        contactNumber: sanitizeContactNumber(contactNumber),
        rollNumber: sanitizeRollNumber(rollNumber),
        photoFile,
      });
      onSuccess(created);
    } catch (error) {
      setSubmitError(parseFriendlyError(error));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 sm:py-14 lg:px-8">
      <div className="max-w-2xl">
        <h1 className="font-display text-3xl font-bold tracking-tight text-[#0b1f4d]">
          Student Registration
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          Complete the six required fields below to submit your application. On the next step,
          pay the fixed <strong className="text-[#0b1f4d]">₹100</strong> registration fee via
          direct UPI and submit your payment proof for manual verification.
        </p>
        {onCheckPaymentStatus && (
          <button
            type="button"
            onClick={onCheckPaymentStatus}
            className="mt-2 inline-flex items-center text-xs font-semibold text-[#0891b2] underline-offset-2 hover:underline"
          >
            Already registered? Check Registration &amp; Payment Status
          </button>
        )}
      </div>

      <div className="mt-8 grid items-start gap-8 lg:grid-cols-[1.15fr_0.85fr]">
        {/* Strictly ONLY the 6 required fields */}
        <form
          onSubmit={handleSubmit}
          noValidate
          className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8 space-y-6"
        >
          {submitError && (
            <div
              role="alert"
              className="flex items-start gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
              <p>{submitError}</p>
            </div>
          )}

          {/* Field 1: Student Full Name */}
          <div>
            <label
              htmlFor="student-full-name"
              className="block text-sm font-semibold text-[#0b1f4d]"
            >
              1. Student Full Name <span className="text-red-600">*</span>
            </label>
            <input
              id="student-full-name"
              name="fullName"
              type="text"
              required
              autoComplete="name"
              maxLength={100}
              value={fullName}
              onChange={(e) => {
                setFullName(e.target.value);
                if (errors.fullName) setErrors((prev) => ({ ...prev, fullName: null }));
              }}
              placeholder="Enter student full name"
              aria-invalid={Boolean(errors.fullName)}
              className={`mt-2 block min-h-[44px] w-full rounded-lg border px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2] ${
                errors.fullName ? 'border-red-400' : 'border-slate-300 hover:border-slate-400'
              }`}
            />
            {errors.fullName && (
              <p className="mt-1.5 text-xs font-medium text-red-600">{errors.fullName}</p>
            )}
          </div>

          {/* Field 2: Father's Name */}
          <div>
            <label
              htmlFor="student-father-name"
              className="block text-sm font-semibold text-[#0b1f4d]"
            >
              2. Father&apos;s Name <span className="text-red-600">*</span>
            </label>
            <input
              id="student-father-name"
              name="fatherName"
              type="text"
              required
              maxLength={100}
              value={fatherName}
              onChange={(e) => {
                setFatherName(e.target.value);
                if (errors.fatherName) setErrors((prev) => ({ ...prev, fatherName: null }));
              }}
              placeholder="Enter father's name"
              aria-invalid={Boolean(errors.fatherName)}
              className={`mt-2 block min-h-[44px] w-full rounded-lg border px-3.5 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2] ${
                errors.fatherName ? 'border-red-400' : 'border-slate-300 hover:border-slate-400'
              }`}
            />
            {errors.fatherName && (
              <p className="mt-1.5 text-xs font-medium text-red-600">{errors.fatherName}</p>
            )}
          </div>

          {/* Field 3: Student Photograph */}
          <div>
            <label
              htmlFor="student-photograph"
              className="block text-sm font-semibold text-[#0b1f4d]"
            >
              3. Student Photograph <span className="text-red-600">*</span>
            </label>
            <div className="mt-2 flex flex-row items-center gap-4">
              <div className="relative h-28 w-24 shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-slate-100">
                {photoPreviewUrl ? (
                  <>
                    <img
                      src={photoPreviewUrl}
                      alt="Selected student photograph preview"
                      className="h-full w-full object-cover object-top"
                    />
                    <button
                      type="button"
                      onClick={handleRemovePhoto}
                      aria-label="Remove selected photograph"
                      className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-slate-900/75 text-white hover:bg-slate-900"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </>
                ) : (
                  <div className="flex h-full w-full items-center justify-center text-xs text-slate-400">
                    No photo
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <input
                  ref={fileInputRef}
                  id="student-photograph"
                  name="photograph"
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="sr-only"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-dashed px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2] ${
                    errors.photoFile
                      ? 'border-red-400 bg-red-50/40 text-red-700'
                      : 'border-slate-300 bg-slate-50 text-[#0b1f4d] hover:border-[#0891b2] hover:bg-[#f0f9ff]/50'
                  }`}
                >
                  <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {photoFile ? 'Replace Photograph' : 'Upload Photograph'}
                </button>
                <p className="mt-1.5 text-xs text-slate-500">
                  Accepted: JPG, JPEG, PNG, WEBP · Max size: 5 MB.
                </p>
                {photoFile && (
                  <p className="mt-1 text-xs font-medium text-slate-700 truncate">
                    {photoFile.name} ({Math.round(photoFile.size / 1024)} KB)
                  </p>
                )}
              </div>
            </div>
            {errors.photoFile && (
              <p className="mt-1.5 text-xs font-medium text-red-600">{errors.photoFile}</p>
            )}
          </div>

          {/* Field 4: Course Selection */}
          <div>
            <label
              htmlFor="student-course"
              className="block text-sm font-semibold text-[#0b1f4d]"
            >
              4. Course Selection <span className="text-red-600">*</span>
            </label>
            <div className="mt-2">
              <SearchableCourseSelect
                id="student-course"
                value={course}
                onChange={(selected) => {
                  setCourse(selected);
                  if (errors.course) setErrors((prev) => ({ ...prev, course: null }));
                }}
                error={errors.course}
              />
            </div>
            {errors.course && (
              <p className="mt-1.5 text-xs font-medium text-red-600">{errors.course}</p>
            )}
          </div>

          {/* Field 5: Student Contact Number */}
          <div>
            <label
              htmlFor="student-contact"
              className="block text-sm font-semibold text-[#0b1f4d]"
            >
              5. Student Contact Number <span className="text-red-600">*</span>
            </label>
            <input
              id="student-contact"
              name="contactNumber"
              type="tel"
              required
              autoComplete="tel"
              maxLength={20}
              value={contactNumber}
              onChange={(e) => {
                setContactNumber(e.target.value);
                if (errors.contactNumber) {
                  setErrors((prev) => ({ ...prev, contactNumber: null }));
                }
              }}
              placeholder="XXXXXXXXXX"
              aria-invalid={Boolean(errors.contactNumber)}
              className={`mt-2 block min-h-[44px] w-full rounded-lg border px-3.5 py-2.5 text-sm font-mono tabular-nums text-slate-900 placeholder:text-slate-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2] ${
                errors.contactNumber ? 'border-red-400' : 'border-slate-300 hover:border-slate-400'
              }`}
            />
            {errors.contactNumber && (
              <p className="mt-1.5 text-xs font-medium text-red-600">{errors.contactNumber}</p>
            )}
          </div>

          {/* Field 6: Student Roll No. */}
          <div>
            <label
              htmlFor="student-roll-number"
              className="block text-sm font-semibold text-[#0b1f4d]"
            >
              6. Roll No. <span className="text-red-600">*</span>
            </label>
            <input
              id="student-roll-number"
              name="rollNumber"
              type="text"
              required
              maxLength={30}
              value={rollNumber}
              onChange={(e) => {
                setRollNumber(e.target.value);
                if (errors.rollNumber) {
                  setErrors((prev) => ({ ...prev, rollNumber: null }));
                }
                if (submitError) setSubmitError(null);
              }}
              placeholder="XXXX"
              aria-invalid={Boolean(errors.rollNumber)}
              className={`mt-2 block min-h-[44px] w-full rounded-lg border px-3.5 py-2.5 text-sm font-mono tabular-nums text-slate-900 placeholder:text-slate-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2] ${
                errors.rollNumber ? 'border-red-400' : 'border-slate-300 hover:border-slate-400'
              }`}
            />
            {errors.rollNumber ? (
              <p className="mt-1.5 text-xs font-medium text-red-600">{errors.rollNumber}</p>
            ) : (
              <p className="mt-1.5 text-xs text-slate-500">
                Enter your assigned student Roll No. (letters, numbers, -, _, or /).
              </p>
            )}
          </div>

          <div className="pt-2">
            <button
              type="submit"
              disabled={submitting}
              className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-lg bg-[#0b1f4d] px-6 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#112d6e] disabled:cursor-not-allowed disabled:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2] focus-visible:ring-offset-2"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  Saving Registration...
                </>
              ) : (
                'Continue to ₹100 UPI Payment'
              )}
            </button>
          </div>
        </form>

        {/* Live Single-Sided Card Preview */}
        <aside className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
          <div className="flex items-baseline justify-between gap-2 border-b border-slate-200 pb-3">
            <h2 className="font-display text-sm font-bold text-[#0b1f4d]">
              Live ID Card Preview
            </h2>
            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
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

          <p className="mt-4 text-center text-xs text-slate-500">
            {photoPreviewUrl ||
            fullName.trim() ||
            fatherName.trim() ||
            course ||
            contactNumber.trim() ||
            rollNumber.trim()
              ? 'Single-sided portrait format showing your entered details and Roll No.'
              : 'Sample preview shown. Your uploaded photo, details, and Roll No. replace this preview.'}
          </p>
        </aside>
      </div>
    </div>
  );
}
