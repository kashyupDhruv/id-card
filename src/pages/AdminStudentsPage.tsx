import { useMemo, useState } from 'react';
import {
  ArrowUpDown,
  Ban,
  CheckCircle2,
  CreditCard,
  Download,
  Eye,
  FolderArchive,
  Lock,
  Pencil,
  Search,
  Trash2,
  User,
} from 'lucide-react';
import { BulkExportModal } from '../components/BulkExportModal';
import { EditStudentModal } from '../components/EditStudentModal';
import { COURSES } from '../constants/institute';
import { parseFriendlyError } from '../lib/api';
import { deleteStudentRecord, toggleStudentStatus } from '../services/studentService';
import type { AppRoute, StudentRecord } from '../types/student';
import { exportStudentsToXlsx } from '../utils/excelExport';
import { getPaymentStatusMeta, isIdCardUnlocked } from '../utils/payment';
import {
  filterAndSortStudents,
  type SortDirection,
  type SortField,
} from '../utils/validation';

interface AdminStudentsPageProps {
  students: StudentRecord[];
  loading: boolean;
  onNavigate: (route: AppRoute) => void;
  onStudentUpdated: (updated: StudentRecord) => void;
  onStudentDeleted: (studentId: string) => void;
}

const PAGE_SIZE = 10;

export function AdminStudentsPage({
  students,
  loading,
  onNavigate,
  onStudentUpdated,
  onStudentDeleted,
}: AdminStudentsPageProps) {
  const [search, setSearch] = useState('');
  const [courseFilter, setCourseFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [sortBy, setSortBy] = useState<SortField>('createdAt');
  const [sortDir, setSortDir] = useState<SortDirection>('desc');
  const [page, setPage] = useState(1);

  const [editing, setEditing] = useState<StudentRecord | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<StudentRecord | null>(null);
  const [showBulkExport, setShowBulkExport] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const filtered = useMemo(
    () =>
      filterAndSortStudents(students, {
        search,
        course: courseFilter,
        status: statusFilter,
        sortBy,
        sortDir,
      }),
    [students, search, courseFilter, statusFilter, sortBy, sortDir],
  );

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  function toggleSort(field: SortField) {
    if (sortBy === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortDir(field === 'createdAt' ? 'desc' : 'asc');
    }
    setPage(1);
  }

  async function handleToggleStatus(student: StudentRecord) {
    setActionError(null);
    setActionBusyId(student.id);
    try {
      const next = student.status === 'active' ? 'disabled' : 'active';
      const updated = await toggleStudentStatus(student, next);
      onStudentUpdated(updated);
    } catch (error) {
      setActionError(parseFriendlyError(error));
    } finally {
      setActionBusyId(null);
    }
  }

  async function handleDeleteConfirmed() {
    if (!confirmDelete) return;
    setActionError(null);
    setActionBusyId(confirmDelete.id);
    try {
      await deleteStudentRecord(confirmDelete);
      onStudentDeleted(confirmDelete.id);
      setConfirmDelete(null);
    } catch (error) {
      setActionError(parseFriendlyError(error));
    } finally {
      setActionBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0b1f4d]">
            Student Management
          </h1>
          <p className="mt-1 text-sm text-slate-600 tabular-nums">
            {filtered.length} matching records out of {students.length} total registered students.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setShowBulkExport(true)}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg bg-[#0b1f4d] px-4 py-2 text-sm font-semibold text-white hover:bg-[#112d6e] whitespace-nowrap"
          >
            <FolderArchive className="h-4 w-4" aria-hidden="true" />
            Download All ID Cards (ZIP)
          </button>
          <button
            type="button"
            onClick={() => exportStudentsToXlsx(filtered)}
            disabled={filtered.length === 0}
            className="inline-flex min-h-[40px] items-center gap-2 rounded-lg border border-[#0b1f4d] bg-white px-4 py-2 text-sm font-semibold text-[#0b1f4d] hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            Export XLSX
          </button>
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {actionError}
        </div>
      )}

      {/* Search & Filters */}
      <div className="grid gap-3 rounded-xl border border-slate-200 bg-white p-4 md:grid-cols-[1.4fr_1fr_0.7fr]">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search by name, roll number, course, or contact..."
            aria-label="Search students"
            className="block min-h-[40px] w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
          />
        </div>

        <select
          value={courseFilter}
          onChange={(e) => {
            setCourseFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by course"
          className="block min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
        >
          <option value="all">All 13 Courses</option>
          {COURSES.map((course) => (
            <option key={course} value={course}>
              {course}
            </option>
          ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          aria-label="Filter by status"
          className="block min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
        >
          <option value="all">All Statuses</option>
          <option value="active">Active</option>
          <option value="disabled">Disabled</option>
        </select>
      </div>

      {/* Responsive Data Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Photo</th>
                <th className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleSort('fullName')}
                    className="inline-flex items-center gap-1 hover:text-[#0b1f4d]"
                  >
                    Full Name <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleSort('rollNumber')}
                    className="inline-flex items-center gap-1 hover:text-[#0b1f4d]"
                  >
                    Roll Number <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleSort('course')}
                    className="inline-flex items-center gap-1 hover:text-[#0b1f4d]"
                  >
                    Course <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-4 py-3">Contact</th>
                <th className="px-4 py-3">Payment</th>
                <th className="px-4 py-3">
                  <button
                    type="button"
                    onClick={() => toggleSort('status')}
                    className="inline-flex items-center gap-1 hover:text-[#0b1f4d]"
                  >
                    Status <ArrowUpDown className="h-3 w-3" />
                  </button>
                </th>
                <th className="px-4 py-3">ID Card</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <tr key={i}>
                    <td colSpan={9} className="px-4 py-4">
                      <div className="h-6 animate-pulse rounded bg-slate-100" />
                    </td>
                  </tr>
                ))
              ) : paged.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-sm text-slate-500">
                    {students.length === 0
                      ? 'No students have registered yet.'
                      : 'No student records match your current search and filters.'}
                  </td>
                </tr>
              ) : (
                paged.map((student) => {
                  const busy = actionBusyId === student.id;
                  const unlocked = isIdCardUnlocked(student.paymentStatus);
                  const paymentMeta = getPaymentStatusMeta(student.paymentStatus);
                  return (
                    <tr key={student.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="px-4 py-2.5">
                        <div className="h-10 w-8 overflow-hidden rounded border border-slate-200 bg-slate-100">
                          {student.photographURL ? (
                            <img
                              src={student.photographURL}
                              alt={student.fullName}
                              className="h-full w-full object-cover object-top"
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-slate-400">
                              <User className="h-4 w-4" />
                            </div>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-2.5 font-semibold text-[#0b1f4d]">
                        {student.fullName}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs font-medium text-[#0891b2] tabular-nums">
                        {student.rollNumber}
                      </td>
                      <td className="px-4 py-2.5 max-w-[200px] truncate text-slate-700">
                        {student.course}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-xs text-slate-700 tabular-nums">
                        {student.contactNumber}
                      </td>
                      <td className="px-4 py-2.5 whitespace-nowrap">
                        <span
                          className={`inline-flex items-center rounded px-2 py-0.5 text-[11px] font-semibold ${paymentMeta.badgeClass}`}
                        >
                          {paymentMeta.label}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-xs font-semibold">
                        <span
                          className={
                            student.status === 'active'
                              ? 'text-emerald-700'
                              : 'text-amber-700'
                          }
                        >
                          {student.status === 'active' ? 'Active' : 'Disabled'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-600">
                        {!unlocked ? 'Locked' : student.idCardURL ? 'Archived' : 'Ready'}
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              onNavigate({
                                page: 'admin-student-detail',
                                studentId: student.id,
                              })
                            }
                            aria-label={`View ${student.fullName}`}
                            title="View Details"
                            className="rounded p-1.5 text-slate-600 hover:bg-slate-100 hover:text-[#0b1f4d]"
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditing(student)}
                            aria-label={`Edit ${student.fullName}`}
                            title="Edit Student"
                            className="rounded p-1.5 text-slate-600 hover:bg-slate-100 hover:text-[#0b1f4d]"
                          >
                            <Pencil className="h-4 w-4" />
                          </button>
                          {unlocked ? (
                            <button
                              type="button"
                              onClick={() =>
                                onNavigate({
                                  page: 'preview',
                                  studentId: student.id,
                                })
                              }
                              aria-label={`Preview ID card for ${student.fullName}`}
                              title="Preview ID Card"
                              className="rounded p-1.5 text-slate-600 hover:bg-slate-100 hover:text-[#0891b2]"
                            >
                              <CreditCard className="h-4 w-4" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onNavigate({ page: 'admin-payments' })}
                              aria-label={`Verify payment to unlock ID card for ${student.fullName}`}
                              title="Locked — Verify Payment First"
                              className="rounded p-1.5 text-amber-600 hover:bg-amber-50"
                            >
                              <Lock className="h-4 w-4" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleToggleStatus(student)}
                            disabled={busy}
                            aria-label={
                              student.status === 'active'
                                ? `Deactivate ${student.fullName}`
                                : `Activate ${student.fullName}`
                            }
                            title={student.status === 'active' ? 'Deactivate ID' : 'Activate ID'}
                            className={`rounded p-1.5 disabled:opacity-50 ${
                              student.status === 'active'
                                ? 'text-amber-600 hover:bg-amber-50'
                                : 'text-emerald-600 hover:bg-emerald-50'
                            }`}
                          >
                            {student.status === 'active' ? (
                              <Ban className="h-4 w-4" />
                            ) : (
                              <CheckCircle2 className="h-4 w-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(student)}
                            disabled={busy}
                            aria-label={`Delete ${student.fullName}`}
                            title="Delete Student"
                            className="rounded p-1.5 text-red-600 hover:bg-red-50 disabled:opacity-50"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
            <span className="tabular-nums">
              Page {safePage} of {totalPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                disabled={safePage <= 1}
                className="rounded border border-slate-300 px-3 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                Previous
              </button>
              <button
                type="button"
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                disabled={safePage >= totalPages}
                className="rounded border border-slate-300 px-3 py-1 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {editing && (
        <EditStudentModal
          student={editing}
          onClose={() => setEditing(null)}
          onSaved={(updated) => {
            onStudentUpdated(updated);
            setEditing(null);
          }}
        />
      )}

      {confirmDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-delete-title"
        >
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
            <h2
              id="confirm-delete-title"
              className="font-display text-lg font-bold text-[#0b1f4d]"
            >
              Delete Student Record?
            </h2>
            <p className="mt-2 text-sm text-slate-600">
              This will permanently remove <strong>{confirmDelete.fullName}</strong> (
              <span className="font-mono text-xs">{confirmDelete.rollNumber}</span>) and revoke
              their QR verification link.
            </p>
            <div className="mt-5 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setConfirmDelete(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteConfirmed}
                disabled={actionBusyId === confirmDelete.id}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                Delete Student
              </button>
            </div>
          </div>
        </div>
      )}
      {showBulkExport && (
        <BulkExportModal onClose={() => setShowBulkExport(false)} />
      )}
    </div>
  );
}
