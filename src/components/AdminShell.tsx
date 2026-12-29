import type { ReactNode } from 'react';
import {
  CreditCard,
  LayoutDashboard,
  LogOut,
  RefreshCw,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { INSTITUTE } from '../constants/institute';
import type { AppRoute } from '../types/student';

interface AdminShellProps {
  route: AppRoute;
  adminEmail: string | null;
  isPrimaryAdmin?: boolean;
  loading: boolean;
  pendingPaymentCount?: number;
  onRefresh: () => void;
  onNavigate: (route: AppRoute) => void;
  onSignOut: () => void;
  children: ReactNode;
}

export function AdminShell({
  route,
  adminEmail,
  isPrimaryAdmin = false,
  loading,
  pendingPaymentCount = 0,
  onRefresh,
  onNavigate,
  onSignOut,
  children,
}: AdminShellProps) {
  const links: {
    label: string;
    icon: typeof LayoutDashboard;
    active: boolean;
    target: AppRoute;
    badge?: number;
  }[] = [
    {
      label: 'Dashboard',
      icon: LayoutDashboard,
      active: route.page === 'admin-dashboard',
      target: { page: 'admin-dashboard' },
    },
    {
      label: 'Payment Verification',
      icon: Wallet,
      active: route.page === 'admin-payments',
      target: { page: 'admin-payments' },
      badge: pendingPaymentCount,
    },
    {
      label: 'Create ID – Free',
      icon: UserPlus,
      active: route.page === 'admin-create-free',
      target: { page: 'admin-create-free' },
    },
    {
      label: 'Students',
      icon: Users,
      active: route.page === 'admin-students' || route.page === 'admin-student-detail',
      target: { page: 'admin-students' },
    },
    {
      label: 'ID Cards',
      icon: CreditCard,
      active: route.page === 'admin-cards',
      target: { page: 'admin-cards' },
    },
  ];

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col lg:flex-row">
      {/* Sidebar (Desktop) / Compact Bar (Mobile) */}
      <aside className="no-print border-b border-slate-200 bg-white lg:w-60 lg:shrink-0 lg:border-b-0 lg:border-r">
        <div className="p-4 lg:p-5">
          <div className="hidden lg:flex items-center gap-2.5 mb-6 pb-4 border-b border-slate-100">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-md border border-slate-200 bg-white p-0.5">
              <img
                src={INSTITUTE.logoPath}
                alt={`${INSTITUTE.acronym} logo`}
                className="h-full w-full object-contain"
                referrerPolicy="no-referrer"
              />
            </span>
            <div className="min-w-0">
              <p className="font-display text-xs font-bold tracking-[0.08em] text-[#0891b2] uppercase">
                Admin Workspace
              </p>
              <p className="mt-0.5 text-sm font-semibold text-[#0b1f4d] truncate">
                {INSTITUTE.acronym} Portal
              </p>
              {adminEmail && (
                <>
                  <p className="mt-0.5 text-xs text-slate-500 truncate">{adminEmail}</p>
                  <p className="mt-1 text-[10px] font-semibold uppercase tracking-wide text-[#0891b2]">
                    {isPrimaryAdmin ? 'Main Administrator' : 'Administrator'}
                  </p>
                </>
              )}
            </div>
          </div>

          <nav aria-label="Admin navigation" className="flex flex-wrap gap-1.5 lg:flex-col lg:space-y-1">
            {links.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.label}
                  type="button"
                  onClick={() => onNavigate(item.target)}
                  className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors whitespace-nowrap ${
                    item.active
                      ? 'bg-[#0b1f4d] text-white'
                      : 'text-slate-700 hover:bg-slate-100 hover:text-[#0b1f4d]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                  {item.badge && item.badge > 0 ? (
                    <span
                      className={`ml-auto inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                        item.active
                          ? 'bg-[#f5c842] text-[#0b1f4d]'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}

            <div className="ml-auto flex items-center gap-1.5 lg:ml-0 lg:mt-6 lg:flex-col lg:items-stretch lg:border-t lg:border-slate-100 lg:pt-4">
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                className="flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
              >
                <RefreshCw
                  className={`h-4 w-4 shrink-0 ${loading ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                Refresh
              </button>
              <button
                type="button"
                onClick={onSignOut}
                className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-50 whitespace-nowrap"
              >
                <LogOut className="h-4 w-4 shrink-0" aria-hidden="true" />
                Sign Out
              </button>
            </div>
          </nav>
        </div>
      </aside>

      {/* Main Content */}
      <div className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">{children}</div>
    </div>
  );
}
