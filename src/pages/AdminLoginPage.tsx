import { useState } from 'react';
import { AlertCircle, Loader2, ShieldCheck } from 'lucide-react';
import { INSTITUTE } from '../constants/institute';
import { useAuth } from '../context/AuthContext';

interface AdminLoginPageProps {
  onSignedIn: () => void;
}

export function AdminLoginPage({ onSignedIn }: AdminLoginPageProps) {
  const { user, isAdmin, authError, adminChecking, signInWithGoogle, signOutAdmin, clearAuthError } =
    useAuth();
  const [busy, setBusy] = useState(false);

  async function handleLogin() {
    clearAuthError();
    setBusy(true);
    try {
      const ok = await signInWithGoogle();
      if (ok) onSignedIn();
    } finally {
      setBusy(false);
    }
  }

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
          Administrator Sign In
        </h1>
        <p className="mt-2 text-center text-sm text-slate-600">
          Sign in with an authorized Google account to manage registered students, ID cards, and verification statuses.
        </p>

        {authError && (
          <div
            role="alert"
            className="mt-5 flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-800"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" aria-hidden="true" />
            <p>{authError}</p>
          </div>
        )}

        {user && !isAdmin && !adminChecking ? (
          <div className="mt-6 space-y-3 text-center">
            <p className="text-xs text-slate-600">
              Currently signed in as <strong className="font-mono">{user.email}</strong> (no admin access).
            </p>
            <button
              type="button"
              onClick={signOutAdmin}
              className="w-full rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              Sign out &amp; switch account
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={handleLogin}
            disabled={busy || adminChecking}
            className="mt-6 flex min-h-[46px] w-full items-center justify-center gap-2.5 rounded-lg bg-[#0b1f4d] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#112d6e] disabled:opacity-60"
          >
            {busy || adminChecking ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <ShieldCheck className="h-4 w-4" aria-hidden="true" />
            )}
            Sign in with Google
          </button>
        )}

        <p className="mt-5 text-center text-xs text-slate-500">
          Access is verified server-side via Firestore security rules and email verification.
        </p>
      </div>
    </div>
  );
}
