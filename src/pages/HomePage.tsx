import { ArrowRight, CheckCircle2, FileDown, ShieldCheck } from 'lucide-react';
import { COURSES, ID_CARD_SPEC, INSTITUTE, type CourseName } from '../constants/institute';
import type { AppRoute } from '../types/student';

interface HomePageProps {
  onNavigate: (route: AppRoute) => void;
  onSelectCourseToRegister: (course: CourseName) => void;
}

export function HomePage({ onNavigate, onSelectCourseToRegister }: HomePageProps) {
  return (
    <div className="bg-slate-50">
      {/* Hero Section */}
      <section className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-6xl px-4 py-14 sm:px-6 sm:py-20 lg:px-8">
          <div className="grid items-stretch gap-10 lg:grid-cols-[1.08fr_0.92fr] lg:gap-12">
            <div className="flex flex-col justify-center">
              <p className="text-xs font-semibold tracking-[0.12em] text-[#0891b2] uppercase">
                {INSTITUTE.fullName}
              </p>
              <h1
                className="mt-3 font-display text-4xl font-extrabold leading-[1.08] tracking-tight text-[#0b1f4d] sm:text-5xl"
                style={{ textWrap: 'balance' }}
              >
                Student Registration &amp; Official ID Card Portal
              </h1>
              <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-600">
                Submit your six required enrollment details including Father&apos;s Name and
                Roll No. to complete student registration. Official single-sided CR80
                identity cards are downloaded and issued by the institute administrator.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={() => onNavigate({ page: 'register' })}
                  className="inline-flex min-h-[46px] items-center gap-2 rounded-lg bg-[#0b1f4d] px-6 py-3 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#112d6e] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2] focus-visible:ring-offset-2 whitespace-nowrap"
                >
                  Register for Student ID
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <div className="relative min-h-[260px] overflow-hidden rounded-xl border border-slate-200 bg-slate-100 shadow-sm lg:min-h-[380px]">
              <img
                src={INSTITUTE.heroImagePath}
                alt="Bright Future Computer Training Centre modern computer laboratory"
                className="h-full w-full object-cover object-center"
                referrerPolicy="no-referrer"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#06132f]/95 via-[#06132f]/65 to-transparent p-5 pt-12 text-white">
                <div className="flex items-center gap-3">
                  <div className="h-11 w-11 shrink-0 overflow-hidden rounded-md bg-white p-1">
                    <img
                      src={INSTITUTE.logoPath}
                      alt={`${INSTITUTE.acronym} logo`}
                      className="h-full w-full object-contain"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="font-display text-sm font-bold tracking-wide text-white truncate">
                      {INSTITUTE.fullName}
                    </p>
                    <p className="text-xs text-cyan-200 font-mono tabular-nums">
                      N.I.T., Faridabad · Contact: {INSTITUTE.contactNumber}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Clean Full-Width Capability Row */}
          <div className="mt-12 grid gap-6 border-t border-slate-200 pt-8 sm:grid-cols-3">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-[#0891b2]" aria-hidden="true" />
              <div>
                <h2 className="font-display text-sm font-bold text-[#0b1f4d]">
                  Custom Roll Number Entry
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Enter your student Roll No. directly during registration with duplicate protection.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-[#0891b2]" aria-hidden="true" />
              <div>
                <h2 className="font-display text-sm font-bold text-[#0b1f4d]">
                  CR80 Single-Sided Standard
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Exact <span className="font-mono text-xs tabular-nums">{ID_CARD_SPEC.widthMm}mm × {ID_CARD_SPEC.heightMm}mm</span> portrait layout exported as PNG, PDF, and print.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3">
              <FileDown className="mt-0.5 h-5 w-5 shrink-0 text-[#0891b2]" aria-hidden="true" />
              <div>
                <h2 className="font-display text-sm font-bold text-[#0b1f4d]">
                  Admin-Only ID Downloads
                </h2>
                <p className="mt-1 text-sm text-slate-600">
                  Students register online while PNG, single-page CR80 PDF, and print exports stay locked to the administrator panel.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Complete 13-Course Catalog */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:px-8">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="font-display text-2xl font-bold tracking-tight text-[#0b1f4d] sm:text-3xl">
              Approved Institute Courses
            </h2>
            <p className="mt-1.5 text-sm text-slate-600">
              Select any of our {COURSES.length} official programs to start your student ID registration.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'register' })}
            className="text-sm font-semibold text-[#0891b2] hover:text-[#0b1f4d] transition-colors self-start sm:self-auto whitespace-nowrap"
          >
            Open registration form &rarr;
          </button>
        </div>

        <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {COURSES.map((course, idx) => (
            <button
              key={course}
              type="button"
              onClick={() => onSelectCourseToRegister(course)}
              className="group flex items-center justify-between gap-4 rounded-xl border border-slate-200 bg-white px-5 py-4 text-left transition-colors hover:border-[#0891b2] hover:bg-[#f0f9ff]/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
            >
              <div className="min-w-0">
                <span className="font-mono text-xs font-medium text-slate-400 tabular-nums">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <p className="mt-0.5 font-display text-sm font-semibold text-[#0b1f4d] group-hover:text-[#1a3f92]">
                  {course}
                </p>
              </div>
              <ArrowRight
                className="h-4 w-4 shrink-0 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-[#0891b2]"
                aria-hidden="true"
              />
            </button>
          ))}
        </div>
      </section>

      {/* Bottom Registration Band */}
      <section className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-4 py-12 sm:px-6 md:flex-row md:items-center lg:px-8">
          <div>
            <h2 className="font-display text-xl font-bold text-[#0b1f4d] sm:text-2xl">
              Ready to generate your BFCTC Student ID?
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Takes under two minutes. Have a clear passport-style photograph ready in JPG, PNG, or WEBP format.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'register' })}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-[#0b1f4d] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#112d6e] whitespace-nowrap shrink-0"
          >
            Start Registration
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </section>
    </div>
  );
}
