import { forwardRef, useEffect, useState } from 'react';
import { GraduationCap, Hash, Phone, User } from 'lucide-react';
import { ID_CARD_SPEC, INSTITUTE } from '../constants/institute';
import type { StudentRecord } from '../types/student';

interface StudentIdCardProps {
  student: Pick<
    StudentRecord,
    'fullName' | 'photographURL' | 'course' | 'contactNumber' | 'rollNumber'
  >;
  scale?: number;
  className?: string;
}

/**
 * SINGLE CENTRALIZED BFCTC STUDENT ID BADGE COMPONENT (CR80 Portrait: 54mm x 86mm, SINGLE-SIDED ONLY).
 * Refined school identity badge hierarchy (total height 487px = 485px inner + 2px border):
 * - Top Header (120px): Deep royal navy gradient, uploaded logo inside gold-outlined shield, bold white
 *   title, gold subtitle, crisp tagline, and golden-yellow diagonal chevron wings.
 * - Photo & ID / Roll No. (122px): Centered circular student portrait with double navy/gold ring and
 *   center-aligned ID / Roll No. directly beneath the photograph.
 * - Identity Ribbon (68px): Navy gradient STUDENT ribbon with golden-yellow angled end tabs and large
 *   bold uppercase FULL NAME underneath.
 * - Student Info Panel (92px): Framed, softly tinted full-width info panel with left gold accent bar
 *   and aligned navy-icon rows (Course, Roll No., Contact). No QR code, no barcode, no signatures.
 * - Bottom Footer (83px): Gold separator line + deep navy footer gradient with complete readable address
 *   followed by the contact number (9992369151). No repeated institute name.
 */
export const StudentIdCard = forwardRef<HTMLDivElement, StudentIdCardProps>(
  function StudentIdCard({ student, scale = 1, className = '' }, ref) {
    const [photoFailed, setPhotoFailed] = useState(false);

    useEffect(() => {
      setPhotoFailed(false);
    }, [student.photographURL]);

    const outerStyle =
      scale !== 1
        ? {
            width: `${Math.round(ID_CARD_SPEC.previewWidthPx * scale)}px`,
            height: `${Math.round(ID_CARD_SPEC.previewHeightPx * scale)}px`,
          }
        : undefined;

    const displayRoll = student.rollNumber || 'BFCTC-2026-0001';

    return (
      <div
        className={`relative shrink-0 ${className}`}
        style={outerStyle}
        data-testid="student-id-card-frame"
      >
        <div
          ref={ref}
          data-testid="student-id-card"
          style={{
            width: `${ID_CARD_SPEC.previewWidthPx}px`,
            height: `${ID_CARD_SPEC.previewHeightPx}px`,
            transform: scale !== 1 ? `scale(${scale})` : undefined,
            transformOrigin: 'top left',
            fontFamily: '"DM Sans", system-ui, sans-serif',
          }}
          className="relative flex flex-col overflow-hidden rounded-[8px] border border-[#082B63]/25 bg-white text-slate-900 select-none"
        >
          {/* SECTION 1: TOP HEADER (120px) */}
          <div className="relative h-[120px] w-full shrink-0 overflow-hidden">
            <svg
              viewBox="0 0 306 120"
              preserveAspectRatio="none"
              className="absolute inset-0 h-full w-full"
              aria-hidden="true"
            >
              <defs>
                <linearGradient id="bfctc-navy-header" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#062250" />
                  <stop offset="55%" stopColor="#082B63" />
                  <stop offset="100%" stopColor="#0E3E85" />
                </linearGradient>
                <linearGradient id="bfctc-gold-wing" x1="0%" y1="0%" x2="100%" y2="0%">
                  <stop offset="0%" stopColor="#E3A00D" />
                  <stop offset="50%" stopColor="#F8C135" />
                  <stop offset="100%" stopColor="#E3A00D" />
                </linearGradient>
              </defs>
              <rect x="0" y="0" width="306" height="120" fill="#ffffff" />
              {/* Subtle royal-blue shadow echo under gold wing */}
              <polygon points="0,83 153,118 306,83 306,88 153,120 0,88" fill="#124A91" opacity="0.2" />
              {/* Golden-yellow diagonal chevron wings */}
              <polygon points="0,71 153,113 306,71 306,83 153,119 0,83" fill="url(#bfctc-gold-wing)" />
              {/* Deep royal navy gradient header */}
              <polygon points="0,0 306,0 306,72 153,111 0,72" fill="url(#bfctc-navy-header)" />
              {/* Delicate geometric sheen lines inside header */}
              <line x1="215" y1="0" x2="306" y2="56" stroke="#ffffff" strokeWidth="1.2" opacity="0.06" />
              <line x1="242" y1="0" x2="306" y2="40" stroke="#F5B51B" strokeWidth="1" opacity="0.1" />
              <line x1="0" y1="42" x2="90" y2="0" stroke="#ffffff" strokeWidth="1" opacity="0.05" />
            </svg>

            <div className="relative z-10 flex items-center gap-2.5 px-3 pt-3">
              {/* Uploaded Institute Logo inside gold-outlined shield */}
              <div className="relative flex h-[54px] w-[48px] shrink-0 items-center justify-center drop-shadow-[0_2px_4px_rgba(0,0,0,0.28)]">
                <svg
                  viewBox="0 0 48 54"
                  className="absolute inset-0 h-full w-full"
                  aria-hidden="true"
                >
                  <path
                    d="M24 1.5 L46 7 L46 31 C46 42.5 34.5 49.5 24 53 C13.5 49.5 2 42.5 2 31 L2 7 Z"
                    fill="#082B63"
                    stroke="#F5B51B"
                    strokeWidth="2.4"
                  />
                  <path
                    d="M24 4.8 L42.8 9.6 L42.8 30.8 C42.8 40.3 33.1 46.2 24 49.4 C14.9 46.2 5.2 40.3 5.2 30.8 L5.2 9.6 Z"
                    fill="#ffffff"
                    stroke="#F5B51B"
                    strokeWidth="1"
                  />
                </svg>
                <img
                  src={INSTITUTE.logoPath}
                  alt="Bright Future Computer Training Centre logo"
                  className="absolute top-[10px] left-[8px] z-10 h-[32px] w-[32px] rounded-[3px] object-contain"
                  crossOrigin="anonymous"
                  referrerPolicy="no-referrer"
                />
              </div>

              <div className="min-w-0 flex-1 text-center">
                <div
                  className="text-[19.5px] font-extrabold leading-none tracking-[0.03em] text-white whitespace-nowrap drop-shadow-[0_1px_1px_rgba(0,0,0,0.2)]"
                  style={{ fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif' }}
                >
                  {INSTITUTE.shortName}
                </div>
                <div
                  className="mt-1.5 text-[8.6px] font-bold leading-none tracking-[0.08em] text-[#F8C135] whitespace-nowrap"
                  style={{ fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif' }}
                >
                  {INSTITUTE.subName}
                </div>
                <div className="mx-auto mt-1.5 mb-1 h-px w-[95%] bg-gradient-to-r from-transparent via-[#F5B51B]/80 to-transparent" />
                <div className="text-[6.8px] font-medium leading-none tracking-[0.055em] text-white/95 whitespace-nowrap">
                  {INSTITUTE.tagline}
                </div>
              </div>
            </div>
          </div>

          {/* SECTION 2: PHOTO AND CENTERED ID / ROLL NUMBER (118px) */}
          <div className="relative flex h-[118px] w-full shrink-0 flex-col items-center justify-start bg-white px-4">
            {/* Subtle watermark arc in white mid-section */}
            <svg
              viewBox="0 0 306 118"
              className="pointer-events-none absolute inset-0 h-full w-full"
              aria-hidden="true"
            >
              <circle cx="153" cy="24" r="68" fill="none" stroke="#082B63" strokeWidth="1" opacity="0.04" />
              <circle cx="153" cy="24" r="82" fill="none" stroke="#F5B51B" strokeWidth="1" opacity="0.07" />
            </svg>

            {/* Centered circular student photo with refined double navy/gold ring */}
            <div className="-mt-[26px] relative z-20 rounded-full bg-white p-[3px] shadow-[0_6px_16px_rgba(8,43,99,0.2)] ring-[2px] ring-[#082B63]">
              <div className="rounded-full p-[2px] ring-[1.5px] ring-[#F5B51B]">
                <div className="h-[88px] w-[88px] overflow-hidden rounded-full bg-slate-100">
                  {student.photographURL && !photoFailed ? (
                    <img
                      src={student.photographURL}
                      alt={`${student.fullName || 'Student'} photograph`}
                      className="h-full w-full object-cover object-top"
                      crossOrigin="anonymous"
                      referrerPolicy="no-referrer"
                      onError={() => setPhotoFailed(true)}
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center bg-slate-100 text-slate-400">
                      <User className="h-10 w-10" strokeWidth={1.5} />
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Centered ID / Roll Number directly below the photograph */}
            <div className="relative z-10 mt-2 flex flex-col items-center justify-center text-center">
              <div className="flex items-center gap-2">
                <span className="h-px w-5 bg-[#F5B51B]" aria-hidden="true" />
                <span className="text-[8px] font-bold leading-none tracking-[0.14em] text-[#124A91] uppercase">
                  ID / Roll No.
                </span>
                <span className="h-px w-5 bg-[#F5B51B]" aria-hidden="true" />
              </div>
              <span
                className="mt-1 text-[12.5px] font-bold leading-none tracking-[0.03em] text-[#082B63] tabular-nums whitespace-nowrap"
                style={{ fontFamily: '"IBM Plex Mono", ui-monospace, monospace' }}
              >
                {displayRoll}
              </span>
            </div>
          </div>

          {/* SECTION 3: STUDENT IDENTITY RIBBON & FULL NAME (68px) */}
          <div className="flex h-[68px] w-full shrink-0 flex-col items-center justify-center bg-white px-4">
            <div className="relative flex h-[25px] w-[204px] items-center justify-center drop-shadow-[0_2px_4px_rgba(8,43,99,0.2)]">
              <svg
                viewBox="0 0 204 25"
                preserveAspectRatio="none"
                className="absolute inset-0 h-full w-full"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="bfctc-ribbon-grad" x1="0%" y1="0%" x2="0%" y2="100%">
                    <stop offset="0%" stopColor="#124A91" />
                    <stop offset="100%" stopColor="#082B63" />
                  </linearGradient>
                </defs>
                <polygon points="8,4 27,4 18,21 0,21" fill="#F5B51B" />
                <polygon points="177,4 196,4 204,21 186,21" fill="#F5B51B" />
                <polygon points="18,0 186,0 192,12.5 186,25 18,25 12,12.5" fill="url(#bfctc-ribbon-grad)" />
              </svg>
              <span
                className="relative z-10 text-[11.5px] font-bold tracking-[0.2em] text-white"
                style={{ fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif' }}
              >
                STUDENT
              </span>
            </div>

            <div
              className="mt-2 w-full text-center text-[20px] font-extrabold leading-[1.08] tracking-[0.02em] text-[#082B63] uppercase break-words"
              style={{ fontFamily: '"Plus Jakarta Sans", system-ui, sans-serif' }}
            >
              {student.fullName || 'STUDENT NAME'}
            </div>
          </div>

          {/* SECTION 4: STRUCTURED STUDENT INFORMATION PANEL (96px) */}
          <div className="flex h-[96px] w-full shrink-0 flex-col justify-center bg-white px-4">
            <div className="flex flex-col justify-center space-y-1.5 rounded-[6px] border border-[#082B63]/12 border-l-[3.5px] border-l-[#F5B51B] bg-slate-50/90 px-3 py-2 shadow-[inset_0_1px_0_rgba(255,255,255,0.8)]">
              {/* Course */}
              <div className="grid grid-cols-[19px_50px_1fr] items-start gap-1.5 text-[10.2px] leading-[1.18]">
                <span className="mt-[0.5px] flex h-[17px] w-[17px] items-center justify-center rounded-[3px] bg-[#082B63] text-[#F8C135]">
                  <GraduationCap className="h-[10.5px] w-[10.5px]" strokeWidth={2.2} aria-hidden="true" />
                </span>
                <span className="pt-[1px] font-semibold text-slate-600">Course:</span>
                <span className="pt-[1px] font-bold text-[#082B63] leading-[1.18] break-words">
                  {student.course || '—'}
                </span>
              </div>

              {/* Roll No. */}
              <div className="grid grid-cols-[19px_50px_1fr] items-center gap-1.5 text-[10.2px] leading-tight">
                <span className="flex h-[17px] w-[17px] items-center justify-center rounded-[3px] bg-[#082B63] text-[#F8C135]">
                  <Hash className="h-[10px] w-[10px]" strokeWidth={2.2} aria-hidden="true" />
                </span>
                <span className="font-semibold text-slate-600">Roll No.:</span>
                <span
                  className="font-bold text-[#124A91] tabular-nums whitespace-nowrap text-[10.2px]"
                  style={{ fontFamily: '"IBM Plex Mono", ui-monospace, monospace' }}
                >
                  {displayRoll}
                </span>
              </div>

              {/* Contact */}
              <div className="grid grid-cols-[19px_50px_1fr] items-center gap-1.5 text-[10.2px] leading-tight">
                <span className="flex h-[17px] w-[17px] items-center justify-center rounded-[3px] bg-[#082B63] text-[#F8C135]">
                  <Phone className="h-[9.5px] w-[9.5px]" strokeWidth={2.2} aria-hidden="true" />
                </span>
                <span className="font-semibold text-slate-600">Contact:</span>
                <span
                  className="font-bold text-[#082B63] tabular-nums text-[10.6px]"
                  style={{ fontFamily: '"IBM Plex Mono", ui-monospace, monospace' }}
                >
                  {student.contactNumber || '—'}
                </span>
              </div>
            </div>
          </div>

          {/* SECTION 5: BOTTOM FOOTER (83px; 120+122+68+92+83+2 border = 487px exact) */}
          <div className="flex h-[83px] w-full shrink-0 flex-col bg-gradient-to-b from-[#082B63] to-[#051C42]">
            <div className="h-[3.5px] w-full shrink-0 bg-gradient-to-r from-[#E3A00D] via-[#F8C135] to-[#E3A00D]" />
            <div className="flex flex-1 flex-col items-center justify-center px-3.5 py-2 text-center text-white">
              <div className="text-[8.8px] font-medium leading-[1.34] text-white/95">
                {INSTITUTE.address}
              </div>
              <div className="mt-2 flex items-center gap-1.5">
                <span className="h-px w-4 bg-[#F5B51B]/60" aria-hidden="true" />
                <span
                  className="text-[11px] font-bold leading-none tracking-[0.03em] text-[#F8C135] tabular-nums"
                  style={{ fontFamily: '"IBM Plex Mono", ui-monospace, monospace' }}
                >
                  Contact: {INSTITUTE.contactNumber}
                </span>
                <span className="h-px w-4 bg-[#F5B51B]/60" aria-hidden="true" />
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  },
);
