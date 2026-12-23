import { useEffect, useState } from 'react';
import { AlertCircle, Loader2, Lock, ShieldCheck } from 'lucide-react';
import { INSTITUTE } from '../constants/institute';
import { useAuth } from '../context/AuthContext';

interface AdminLoginPageProps {
  onSignedIn: () => void;
}

export function AdminLoginPage({ onSignedIn }: AdminLoginPageProps) {
  const {
    authConfigured,
    defaultAdminEmail,
    authError,
    adminChecking,
    signInAdmin,
    setupFirstAdmin,
    clearAuthError,
  } = useAuth();

  const [email, setEmail] = useState(defaultAdminEmail || INSTITUTE.adminBootstrapEmail);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (defaultAdminEmail) {
      setEmail(defaultAdminEmail);
    }
  }, [defaultAdminEmail]);

  const isSetupMode = !authConfigured;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    clearAuthError();
    setLocalError(null);

    if (isSetupMode) {
      if (password.length < 8) {
        setLocalError('Password must be at least 8 characters.');
        return;
      }
      if (password !== confirmPassword) {
        setLocalError('Passwords do not match.');
        return;
      }
      setBusy(true);
      try {
        const ok = await setupFirstAdmin(email.trim(), password);
        if (ok) onSignedIn();
      } finally {
        setBusy(false);
      }
      return;
    }

    if (!password) {
      setLocalError('Enter your administrator password.');
      return;
    }
    setBusy(true);
    try {
      const ok = await signInAdmin(email.trim(), password);
      if (ok) onSignedIn();
    } finally {
      setBusy(false);
    }
  }

  const displayedError = localError || authError;

  return (
    <div className="mx-auto flex max-w-md flex-1 flex-col justify-center px-4 py-16">
      <div className="rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center overflow-hidden rounded-lg border border-slate-200 bg-white p-1.5">
          <img
            src={INSTITUTE.logoPath}
            alt={`${INSTITUTE.acronym} logo`}
            className="h-full w-full object-contain"
            referrerPolicy="no-referrer"
          />
        </div>

        <h1 className="text-center font-display text-2xl font-bold text-[#0b1f4d]">
          {isSetupMode ? 'Set Up Admin Access' : 'Administrator Sign In'}
        </h1>
        <p className="mt-2 text-center text-sm text-slate-600">
          {isSetupMode
            ? 'Create the administrator password for this portal. It is hashed and stored securely in your Neon PostgreSQL database, and setup locks automatically afterward.'
            : 'Sign in with your administrator credentials to manage registered students and ID cards.'}
        </p>

        {displayedError && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <p>{displayedError}</p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label htmlFor="admin-email" className="block text-sm font-medium text-[#0b1f4d]">
              Administrator Email
            </label>
            <input
              id="admin-email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
            />
          </div>

          <div>
            <label htmlFor="admin-password" className="block text-sm font-medium text-[#0b1f4d]">
              {isSetupMode ? 'Create Password (min 8 characters)' : 'Password'}
            </label>
            <input
              id="admin-password"
              type="password"
              autoComplete={isSetupMode ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
            />
          </div>

          {isSetupMode && (
            <div>
              <label htmlFor="admin-password-confirm" className="block text-sm font-medium text-[#0b1f4d]">
                Confirm Password
              </label>
              <input
                id="admin-password-confirm"
                type="password"
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                className="mt-1.5 block w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0891b2]"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={busy || adminChecking}
            className="flex min-h-[46px] w-full items-center justify-center gap-2.5 rounded-lg bg-[#0b1f4d] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#112d6e] disabled:opacity-60"
          >
            {busy || adminChecking ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : isSetupMode ? (
              <Lock className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            )}
            {isSetupMode ? 'Claim Admin Account' : 'Sign In'}
          </button>
        </form>

        <p className="mt-5 text-center text-xs text-slate-500">
          Sessions are verified server-side against your Neon PostgreSQL backend.
        </p>
      </div>
    </div>
  );
}
