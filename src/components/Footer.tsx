import { INSTITUTE } from '../constants/institute';
import type { AppRoute } from '../types/student';

interface FooterProps {
  onNavigate: (route: AppRoute) => void;
}

export function Footer({ onNavigate }: FooterProps) {
  return (
    <footer className="no-print border-t border-slate-200 bg-[#0b1f4d] text-slate-200">
      <div className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="grid gap-8 md:grid-cols-[1.5fr_1fr]">
          <div>
            <div className="flex items-center gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-white p-0.5">
                <img
                  src={INSTITUTE.logoPath}
                  alt={`${INSTITUTE.acronym} logo`}
                  className="h-full w-full object-contain"
                  referrerPolicy="no-referrer"
                />
              </span>
              <div className="font-display text-base font-bold tracking-wide text-white">
                {INSTITUTE.fullName}
              </div>
            </div>
            <p className="mt-2 max-w-lg text-sm leading-relaxed text-slate-300">
              {INSTITUTE.address}
            </p>
            <p className="mt-2 text-sm text-cyan-200 font-mono tabular-nums">
              Contact: {INSTITUTE.contactNumber}
            </p>
          </div>

          <div className="flex flex-col md:items-end justify-between gap-4">
            <nav aria-label="Footer navigation" className="flex flex-wrap gap-6 text-sm text-slate-300">
              <button
                type="button"
                onClick={() => onNavigate({ page: 'home' })}
                className="hover:text-white transition-colors"
              >
                Home
              </button>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'register' })}
                className="hover:text-white transition-colors"
              >
                Student Registration
              </button>
              <button
                type="button"
                onClick={() => onNavigate({ page: 'admin-login' })}
                className="hover:text-white transition-colors"
              >
                Admin Login
              </button>
            </nav>
            <p className="text-xs text-slate-400">
              © {new Date().getFullYear()} {INSTITUTE.fullName}. All rights reserved.
            </p>
          </div>
        </div>
      </div>
    </footer>
  );
}
