import { useState } from 'react';
import { Menu, X } from 'lucide-react';
import { INSTITUTE } from '../constants/institute';
import type { AppRoute } from '../types/student';

interface NavbarProps {
  route: AppRoute;
  isAdmin: boolean;
  onNavigate: (route: AppRoute) => void;
}

export function Navbar({ route, isAdmin, onNavigate }: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const go = (target: AppRoute) => {
    setMobileOpen(false);
    onNavigate(target);
  };

  const navItems: { label: string; active: boolean; target: AppRoute }[] = [
    { label: 'Home', active: route.page === 'home', target: { page: 'home' } },
    { label: 'Register', active: route.page === 'register', target: { page: 'register' } },
    ...(isAdmin
      ? [
          {
            label: 'Dashboard',
            active:
              route.page === 'admin-dashboard' ||
              route.page === 'admin-students' ||
              route.page === 'admin-student-detail' ||
              route.page === 'admin-cards',
            target: { page: 'admin-dashboard' as const },
          },
        ]
      : []),
  ];

  return (
    <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-sm">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => go({ page: 'home' })}
          className="flex items-center gap-2.5 font-display text-lg font-bold tracking-tight text-[#0b1f4d] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2] rounded"
        >
          <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-md border border-slate-200 bg-white p-0.5">
            <img
              src={INSTITUTE.logoPath}
              alt={`${INSTITUTE.acronym} logo`}
              className="h-full w-full object-contain"
              referrerPolicy="no-referrer"
            />
          </span>
          <span>{INSTITUTE.shortName}</span>
        </button>

        {/* Zone 2: Clean single-line text nav links */}
        <nav
          aria-label="Primary navigation"
          className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600"
        >
          {navItems.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => go(item.target)}
              className={`whitespace-nowrap shrink-0 border-b-2 py-1 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2] rounded-sm ${
                item.active
                  ? 'border-[#0891b2] text-[#0b1f4d] font-semibold'
                  : 'border-transparent hover:text-[#0b1f4d]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        {/* Zone 3: 1 Primary Action */}
        <div className="hidden md:flex items-center shrink-0">
          <button
            type="button"
            onClick={() => go({ page: 'register' })}
            className="whitespace-nowrap shrink-0 rounded-lg bg-[#0b1f4d] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[#112d6e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2] focus-visible:ring-offset-2"
          >
            Register Student
          </button>
        </div>

        {/* Mobile menu button */}
        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-label={mobileOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={mobileOpen}
          className="flex md:hidden h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-[#0b1f4d]"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="md:hidden border-t border-slate-200 bg-white px-4 py-3 space-y-1">
          {navItems.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => go(item.target)}
              className={`block w-full rounded-lg px-3 py-2.5 text-left text-sm font-medium ${
                item.active
                  ? 'bg-[#e0f2fe]/60 text-[#0b1f4d] font-semibold'
                  : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              {item.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => go({ page: 'register' })}
            className="mt-2 block w-full rounded-lg bg-[#0b1f4d] px-4 py-2.5 text-center text-sm font-semibold text-white"
          >
            Register Student
          </button>
        </div>
      )}
    </header>
  );
}
