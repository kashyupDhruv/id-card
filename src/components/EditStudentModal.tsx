import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2, Upload, X } from 'lucide-react';
import { SearchableCourseSelect } from './SearchableCourseSelect';
import { parseFriendlyError } from '../lib/api';
import { updateStudent } from '../services/studentService';
import type { StudentRecord, StudentStatus } from '../types/student';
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

interface EditStudentModalProps {
  student: StudentRecord;
  onClose: () => void;
  onSaved: (updated: StudentRecord) => void;
}

export function EditStudentModal({ student, onClose, onSaved }: EditStudentModalProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [fullName, setFullName] = useState(student.fullName);
  const [fatherName, setFatherName] = useState(student.fatherName || '');
  const [rollNumber, setRollNumber] = useState(student.rollNumber);
  const [course, setCourse] = useState<string>(student.course);
  const [contactNumber, setContactNumber] = useState(student.contactNumber);
  const [status, setStatus] = useState<StudentStatus>(student.status);
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState(student.photographURL);

  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    return () => {
      if (photoPreviewUrl && photoPreviewUrl.startsWith('blob:')) {
        URL.revokeObjectURL(photoPreviewUrl);
      }
    };
  }, [photoPreviewUrl]);

  function handleFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0] ?? null;
    if (!file) return;
    const err = validatePhotoFile(file);
    if (err) {
      setError(err);
      return;
    }
    if (photoPreviewUrl && photoPreviewUrl.startsWith('blob:')) {
      URL.revokeObjectURL(photoPreviewUrl);
    }
    setPhotoFile(file);
    setPhotoPreviewUrl(URL.createObjectURL(file));
    setError(null);
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);

    const err =
      validateStudentName(fullName) ||
      validateFatherName(fatherName) ||
      validateRollNumber(rollNumber) ||
      validateCourse(course) ||
      validateContactNumber(contactNumber);
    if (err) {
      setError(err);
      return;
    }

    setSaving(true);
    try {
      const updated = await updateStudent(student, {
        fullName: sanitizeFullName(fullName),
        fatherName: sanitizeFullName(fatherName),
        rollNumber: sanitizeRollNumber(rollNumber),
        course,
        contactNumber: sanitizeContactNumber(contactNumber),
        status,
        photoFile,
      });
      onSaved(updated);
    } catch (e) {
      setError(parseFriendlyError(e));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="edit-student-heading"
    >
      <div className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2
              id="edit-student-heading"
              className="font-display text-lg font-bold text-[#0b1f4d]"
            >
              Edit Student Details
            </h2>
            <p className="font-mono text-xs text-slate-500 tabular-nums">
              {student.rollNumber}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit dialog"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-5 p-6">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-800"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <p>{error}</p>
            </div>
          )}

          <div>
            <label
              htmlFor="edit-full-name"
              className="block text-sm font-semibold text-[#0b1f4d]"
            >
              Full Name
            </label>
            <input
              id="edit-full-name"
              type="text"
              required
              maxLength={100}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="mt-1.5 block min-h-[42px] w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
            />
          </div>

          <div>
            <label
              htmlFor="edit-father-name"
              className="block text-sm font-semibold text-[#0b1f4d]"
            >
              Father&apos;s Name
            </label>
            <input
              id="edit-father-name"
              type="text"
              required
              maxLength={100}
              value={fatherName}
              onChange={(e) => setFatherName(e.target.value)}
              className="mt-1.5 block min-h-[42px] w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
            />
          </div>

          <div>
            <label
              htmlFor="edit-roll-number"
              className="block text-sm font-semibold text-[#0b1f4d]"
            >
              Roll No.
            </label>
            <input
              id="edit-roll-number"
              type="text"
              required
              maxLength={30}
              value={rollNumber}
              onChange={(e) => setRollNumber(e.target.value)}
              className="mt-1.5 block min-h-[42px] w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono tabular-nums text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
            />
          </div>

          <div>
            <label
              htmlFor="edit-course"
              className="block text-sm font-semibold text-[#0b1f4d]"
            >
              Course
            </label>
            <div className="mt-1.5">
              <SearchableCourseSelect
                id="edit-course"
                value={course}
                onChange={(selected) => setCourse(selected)}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="edit-contact"
              className="block text-sm font-semibold text-[#0b1f4d]"
            >
              Contact Number
            </label>
            <input
              id="edit-contact"
              type="tel"
              required
              maxLength={20}
              value={contactNumber}
              onChange={(e) => setContactNumber(e.target.value)}
              className="mt-1.5 block min-h-[42px] w-full rounded-lg border border-slate-300 px-3.5 py-2 text-sm font-mono tabular-nums text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
            />
          </div>

          <div>
            <label
              htmlFor="edit-status"
              className="block text-sm font-semibold text-[#0b1f4d]"
            >
              ID Status
            </label>
            <select
              id="edit-status"
              value={status}
              onChange={(e) => setStatus(e.target.value as StudentStatus)}
              className="mt-1.5 block min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
            >
              <option value="active">Active</option>
              <option value="disabled">Disabled</option>
            </select>
          </div>

          <div>
            <span className="block text-sm font-semibold text-[#0b1f4d]">
              Replace Photograph
            </span>
            <div className="mt-2 flex items-center gap-4">
              <div className="h-20 w-16 shrink-0 overflow-hidden rounded-md border border-slate-200 bg-slate-100">
                {photoPreviewUrl && (
                  <img
                    src={photoPreviewUrl}
                    alt={`${fullName} current photo`}
                    className="h-full w-full object-cover object-top"
                    referrerPolicy="no-referrer"
                  />
                )}
              </div>
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".jpg,.jpeg,.png,.webp,image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="sr-only"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-slate-300 bg-slate-50 px-3.5 py-2 text-sm font-medium text-[#0b1f4d] hover:bg-slate-100"
                >
                  <Upload className="h-4 w-4" aria-hidden="true" />
                  Choose New Photo
                </button>
                {photoFile && (
                  <p className="mt-1 text-xs text-slate-600 truncate max-w-[220px]">
                    {photoFile.name}
                  </p>
                )}
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-[#0b1f4d] px-5 py-2 text-sm font-semibold text-white hover:bg-[#112d6e] disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
              Save Changes
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
