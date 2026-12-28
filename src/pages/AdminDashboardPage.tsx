import {
  ArrowRight,
  CheckCircle2,
  Clock,
  CreditCard,
  IndianRupee,
  ShieldCheck,
  ShieldOff,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import type { AppRoute, PaymentStats, StudentRecord } from '../types/student';
import { formatInr } from '../utils/payment';
import { computeDashboardStats } from '../utils/validation';

interface AdminDashboardPageProps {
  students: StudentRecord[];
  paymentStats?: PaymentStats | null;
  loading: boolean;
  error: string | null;
  onNavigate: (route: AppRoute) => void;
}

export function AdminDashboardPage({
  students,
  paymentStats,
  loading,
  error,
  onNavigate,
}: AdminDashboardPageProps) {
  const stats = computeDashboardStats(students);
  const maxCourseCount = Math.max(1, ...stats.courseStats.map((c) => c.count));

  const fallbackFreeAdmin = students.filter(
    (s) => s.paymentStatus === 'FREE_ADMIN' || s.createdByAdmin,
  ).length;
  const fallbackPending = students.filter(
    (s) =>
      s.paymentStatus === 'VERIFICATION_PENDING' || s.paymentStatus === 'PROOF_SUBMITTED',
  ).length;
  const fallbackVerified = students.filter((s) => s.paymentStatus === 'VERIFIED').length;

  const kpis = [
    {
      label: 'Total Registered Students',
      value: stats.totalStudents,
      icon: Users,
      accent: 'text-[#0b1f4d]',
    },
    {
      label: 'Total Generated ID Cards',
      value: stats.totalGeneratedCards,
      icon: CreditCard,
      accent: 'text-[#0891b2]',
    },
    {
      label: 'Active Student IDs',
      value: stats.activeIds,
      icon: ShieldCheck,
      accent: 'text-emerald-700',
    },
    {
      label: 'Disabled Student IDs',
      value: stats.disabledIds,
      icon: ShieldOff,
      accent: 'text-amber-700',
    },
  ];

  const payKpis = [
    {
      label: 'Pending Verification',
      value: paymentStats ? paymentStats.pendingVerification : fallbackPending,
      icon: Clock,
      accent: 'text-amber-700',
    },
    {
      label: 'Verified Payments',
      value: paymentStats ? paymentStats.verifiedCount : fallbackVerified,
      icon: CheckCircle2,
      accent: 'text-emerald-700',
    },
    {
      label: 'Verified Collection',
      value: formatInr(paymentStats ? paymentStats.totalVerifiedCollection : fallbackVerified * 100),
      icon: IndianRupee,
      accent: 'text-[#0b1f4d]',
    },
    {
      label: 'Free Admin IDs',
      value: Math.max(paymentStats?.freeAdminCount ?? 0, fallbackFreeAdmin),
      icon: Wallet,
      accent: 'text-[#0891b2]',
    },
  ];

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#0b1f4d]">
            Dashboard Overview
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Live student registrations, UPI payment verification, ID card issuance, and course
            distribution.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start shrink-0 lg:flex-nowrap lg:self-auto">
          <button
            type="button"
            onClick={() => onNavigate({ page: 'admin-create-free' })}
            className="inline-flex items-center gap-2 rounded-lg border border-[#0b1f4d] bg-white px-3.5 py-2 text-sm font-semibold text-[#0b1f4d] hover:bg-slate-50 whitespace-nowrap"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            Create Student ID – Free
          </button>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'admin-payments' })}
            className="inline-flex items-center gap-2 rounded-lg bg-[#0b1f4d] px-3.5 py-2 text-sm font-semibold text-white hover:bg-[#112d6e] whitespace-nowrap"
          >
            Payment Verification
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {/* Bento KPI Grid */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((item) => {
          const Icon = item.icon;
          return (
            <div
              key={item.label}
              className="rounded-xl border border-slate-200 bg-white p-5"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-medium text-slate-500">{item.label}</p>
                <Icon className={`h-4 w-4 shrink-0 ${item.accent}`} aria-hidden="true" />
              </div>
              {loading ? (
                <div className="mt-3 h-8 w-16 animate-pulse rounded bg-slate-100" />
              ) : (
                <p
                  className={`mt-2 font-mono text-3xl font-semibold tracking-tight tabular-nums ${item.accent}`}
                >
                  {item.value}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {/* Payment & Revenue Summary */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-3">
          <div>
            <h2 className="font-display text-lg font-bold text-[#0b1f4d]">
              Payment &amp; Collection Summary
            </h2>
            <p className="text-xs text-slate-500">
              Verified collection includes only manually approved ₹100 UPI student payments
              (excludes Free Admin IDs and unverified submissions).
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'admin-payments' })}
            className="text-xs font-semibold text-[#0891b2] hover:underline"
          >
            Open Payment Verification →
          </button>
        </div>

        <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {payKpis.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.label}
                className="rounded-lg border border-slate-200/80 bg-slate-50/60 p-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-medium text-slate-600">{item.label}</p>
                  <Icon className={`h-4 w-4 shrink-0 ${item.accent}`} aria-hidden="true" />
                </div>
                <p
                  className={`mt-1.5 font-mono text-2xl font-semibold tracking-tight tabular-nums ${item.accent}`}
                >
                  {loading ? '—' : item.value}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Course-Wise Distribution */}
      <section className="rounded-xl border border-slate-200 bg-white p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 pb-4">
          <h2 className="font-display text-lg font-bold text-[#0b1f4d]">
            Course-Wise Student Count
          </h2>
          <span className="text-xs text-slate-500 font-mono tabular-nums">
            {stats.courseStats.length} Approved Courses
          </span>
        </div>

        <div className="mt-5 grid gap-x-8 gap-y-4 md:grid-cols-2">
          {stats.courseStats.map((entry) => {
            const pct = stats.totalStudents > 0 ? (entry.count / maxCourseCount) * 100 : 0;
            return (
              <div key={entry.course} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="font-medium text-slate-800 truncate">{entry.course}</span>
                  <span className="font-mono text-xs font-semibold text-[#0b1f4d] tabular-nums shrink-0">
                    {loading ? '—' : entry.count}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-[#0891b2] transition-all duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
