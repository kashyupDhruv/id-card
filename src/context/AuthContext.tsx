import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import { checkIsAdminUser } from '../services/studentService';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  isAdmin: boolean;
  adminChecking: boolean;
  authError: string | null;
  signInWithGoogle: () => Promise<boolean>;
  signOutAdmin: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [adminChecking, setAdminChecking] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      if (nextUser) {
        setAdminChecking(true);
        const allowed = await checkIsAdminUser(
          nextUser.uid,
          nextUser.email,
          nextUser.emailVerified,
        );
        setIsAdmin(allowed);
        setAdminChecking(false);
      } else {
        setIsAdmin(false);
        setAdminChecking(false);
      }
      setAuthReady(true);
    });
    return unsubscribe;
  }, []);

  const signInWithGoogle = useCallback(async (): Promise<boolean> => {
    setAuthError(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      const allowed = await checkIsAdminUser(
        cred.user.uid,
        cred.user.email,
        cred.user.emailVerified,
      );
      setIsAdmin(allowed);
      if (!allowed) {
        setAuthError(
          'This Google account is not authorized as a BFCTC administrator. Please sign in with the authorized admin email.',
        );
        return false;
      }
      return true;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Unable to complete sign-in.';
      if (message.includes('popup-closed-by-user')) {
        setAuthError('Sign-in window was closed before completion.');
      } else if (message.includes('popup-blocked')) {
        setAuthError('Pop-up was blocked by your browser. Please allow pop-ups and try again.');
      } else {
        setAuthError(message);
      }
      return false;
    }
  }, []);

  const signOutAdmin = useCallback(async () => {
    await signOut(auth);
    setIsAdmin(false);
    setAuthError(null);
  }, []);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        isAdmin,
        adminChecking,
        authError,
        signInWithGoogle,
        signOutAdmin,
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
