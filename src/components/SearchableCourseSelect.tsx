import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown, Search, X } from 'lucide-react';
import { COURSES, type CourseName } from '../constants/institute';
import { filterCourses } from '../utils/validation';

interface SearchableCourseSelectProps {
  value: string;
  onChange: (course: CourseName) => void;
  error?: string | null;
  id?: string;
}

export function SearchableCourseSelect({
  value,
  onChange,
  error,
  id,
}: SearchableCourseSelectProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const listboxId = `${inputId}-listbox`;
  const containerRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightedIndex, setHighlightedIndex] = useState(0);

  const matches = filterCourses(query);

  useEffect(() => {
    setHighlightedIndex(0);
  }, [query]);

  useEffect(() => {
    if (open) {
      const timer = setTimeout(() => searchRef.current?.focus(), 10);
      return () => clearTimeout(timer);
    }
    setQuery('');
  }, [open]);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener('mousedown', handleOutside);
      return () => document.removeEventListener('mousedown', handleOutside);
    }
  }, [open]);

  function handleSelect(course: CourseName) {
    onChange(course);
    setOpen(false);
  }

  function handleKeyDown(event: React.KeyboardEvent) {
    if (!open) {
      if (event.key === 'Enter' || event.key === ' ' || event.key === 'ArrowDown') {
        event.preventDefault();
        setOpen(true);
      }
      return;
    }

    if (event.key === 'Escape') {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === 'ArrowDown') {
      event.preventDefault();
      setHighlightedIndex((prev) => (matches.length ? (prev + 1) % matches.length : 0));
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setHighlightedIndex((prev) =>
        matches.length ? (prev - 1 + matches.length) % matches.length : 0,
      );
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (matches[highlightedIndex]) {
        handleSelect(matches[highlightedIndex]);
      }
    }
  }

  return (
    <div ref={containerRef} className="relative w-full" onKeyDown={handleKeyDown}>
      <button
        type="button"
        id={inputId}
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={listboxId}
        aria-invalid={Boolean(error)}
        onClick={() => setOpen((prev) => !prev)}
        className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-lg border bg-white px-3.5 py-2.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2] ${
          error
            ? 'border-red-400 text-slate-900'
            : open
              ? 'border-[#0b1f4d] text-slate-900'
              : 'border-slate-300 text-slate-900 hover:border-slate-400'
        }`}
      >
        <span className={value ? 'font-medium text-slate-900 truncate' : 'text-slate-400'}>
          {value || `Search and select from ${COURSES.length} courses`}
        </span>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>

      {open && (
        <div className="absolute z-40 mt-1.5 w-full overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
          <div className="flex items-center gap-2 border-b border-slate-200 px-3 py-2 bg-slate-50">
            <Search className="h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
            <input
              ref={searchRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Type to search courses..."
              aria-label="Search courses"
              className="w-full bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear course search"
                className="p-0.5 text-slate-400 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <ul
            id={listboxId}
            role="listbox"
            aria-label="Institute courses"
            className="max-h-64 overflow-y-auto py-1"
          >
            {matches.length === 0 ? (
              <li className="px-3.5 py-3 text-sm text-slate-500">
                No matching course found for &ldquo;{query}&rdquo;.
              </li>
            ) : (
              matches.map((course, idx) => {
                const selected = course === value;
                const active = idx === highlightedIndex;
                return (
                  <li
                    key={course}
                    role="option"
                    aria-selected={selected}
                    onMouseEnter={() => setHighlightedIndex(idx)}
                    onClick={() => handleSelect(course)}
                    className={`flex cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 text-sm transition-colors ${
                      selected
                        ? 'bg-[#e0f2fe]/70 font-semibold text-[#0b1f4d]'
                        : active
                          ? 'bg-slate-100 text-slate-900'
                          : 'text-slate-700'
                    }`}
                  >
                    <span className="min-w-0 truncate">{course}</span>
                    {selected && (
                      <Check className="h-4 w-4 shrink-0 text-[#0891b2]" aria-hidden="true" />
                    )}
                  </li>
                );
              })
            )}
          </ul>
          <div className="border-t border-slate-100 bg-slate-50 px-3 py-1.5 text-[11px] text-slate-500 tabular-nums">
            Showing {matches.length} of {COURSES.length} approved courses
          </div>
        </div>
      )}
    </div>
  );
}
