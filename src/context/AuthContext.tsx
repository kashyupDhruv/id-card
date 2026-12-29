import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  apiRequest,
  clearAdminSessionToken,
  parseFriendlyError,
  setAdminSessionToken,
} from '../lib/api';
import type { AdminUser } from '../types/student';

interface AuthStatusResponse {
  configured: boolean;
  source: 'env' | 'db' | 'unclaimed';
  authenticated: boolean;
  admin: AdminUser | null;
  defaultAdminEmail?: string;
}

interface AuthContextValue {
  user: AdminUser | null;
  authReady: boolean;
  isAdmin: boolean;
  adminChecking: boolean;
  authConfigured: boolean;
  authSource: 'env' | 'db' | 'unclaimed';
  defaultAdminEmail: string;
  authError: string | null;
  signInAdmin: (email: string, password: string) => Promise<boolean>;
  setupFirstAdmin: (email: string, password: string) => Promise<boolean>;
  signOutAdmin: () => Promise<void>;
  refreshAuthStatus: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AdminUser | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [adminChecking, setAdminChecking] = useState(false);
  const [authConfigured, setAuthConfigured] = useState(true);
  const [authSource, setAuthSource] = useState<'env' | 'db' | 'unclaimed'>('env');
  const [defaultAdminEmail, setDefaultAdminEmail] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  const refreshAuthStatus = useCallback(async () => {
    setAdminChecking(true);
    try {
      const status = await apiRequest<AuthStatusResponse>('/api/auth/status');
      setAuthConfigured(status.configured);
      setAuthSource(status.source);
      setDefaultAdminEmail(status.defaultAdminEmail || '');
      setUser(status.authenticated ? status.admin : null);
    } catch (error) {
      console.error('Auth status check failed:', error);
      setUser(null);
    } finally {
      setAdminChecking(false);
      setAuthReady(true);
    }
  }, []);

  useEffect(() => {
    void refreshAuthStatus();
  }, [refreshAuthStatus]);

  const signInAdmin = useCallback(async (email: string, password: string): Promise<boolean> => {
    setAuthError(null);
    setAdminChecking(true);
    try {
      const res = await apiRequest<{ token: string; admin: AdminUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setAdminSessionToken(res.token);
      setUser(res.admin);
      return true;
    } catch (error) {
      setAuthError(parseFriendlyError(error));
      return false;
    } finally {
      setAdminChecking(false);
    }
  }, []);

  const setupFirstAdmin = useCallback(async (email: string, password: string): Promise<boolean> => {
    setAuthError(null);
    setAdminChecking(true);
    try {
      const res = await apiRequest<{ token: string; admin: AdminUser }>('/api/auth/setup', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      setAdminSessionToken(res.token);
      setUser(res.admin);
      setAuthConfigured(true);
      setAuthSource('db');
      return true;
    } catch (error) {
      setAuthError(parseFriendlyError(error));
      return false;
    } finally {
      setAdminChecking(false);
    }
  }, []);

  const signOutAdmin = useCallback(async () => {
    clearAdminSessionToken();
    setUser(null);
    setAuthError(null);
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        isAdmin: Boolean(user && user.role === 'SUPER_ADMIN'),
        adminChecking,
        authConfigured,
        authSource,
        defaultAdminEmail,
        authError,
        signInAdmin,
        setupFirstAdmin,
        signOutAdmin,
        refreshAuthStatus,
        clearAuthError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider.');
  }
  return ctx;
}
