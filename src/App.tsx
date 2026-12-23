import { useCallback, useEffect, useState } from 'react';
import { AdminShell } from './components/AdminShell';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Footer } from './components/Footer';
import { Navbar } from './components/Navbar';
import type { CourseName } from './constants/institute';
import { AuthProvider, useAuth } from './context/AuthContext';
import { parseFriendlyError } from './lib/api';
import { AdminCardsPage } from './pages/AdminCardsPage';
import { AdminDashboardPage } from './pages/AdminDashboardPage';
import { AdminLoginPage } from './pages/AdminLoginPage';
import { AdminStudentDetailPage } from './pages/AdminStudentDetailPage';
import { AdminStudentsPage } from './pages/AdminStudentsPage';
import { HomePage } from './pages/HomePage';
import { IdCardPreviewPage } from './pages/IdCardPreviewPage';
import { RegistrationPage } from './pages/RegistrationPage';
import { RegistrationSuccessPage } from './pages/RegistrationSuccessPage';
import { listAllStudents } from './services/studentService';
import type { AppRoute, StudentRecord } from './types/student';

function parseHashRoute(hash: string): AppRoute {
  const cleaned = hash.replace(/^#/, '').split('?')[0] || '/';
  const parts = cleaned.split('/').filter(Boolean);

  if (parts.length === 0) return { page: 'home' };
  if (parts[0] === 'register') return { page: 'register' };
  if (parts[0] === 'success') return { page: 'success' };
  if (parts[0] === 'preview') {
    return { page: 'preview', studentId: parts[1] ? decodeURIComponent(parts[1]) : undefined };
  }
  if (parts[0] === 'admin') {
    if (parts[1] === 'login') return { page: 'admin-login' };
    if (parts[1] === 'students' && parts[2]) {
      return { page: 'admin-student-detail', studentId: decodeURIComponent(parts[2]) };
    }
    if (parts[1] === 'students') return { page: 'admin-students' };
    if (parts[1] === 'cards') return { page: 'admin-cards' };
    return { page: 'admin-dashboard' };
  }
  return { page: 'home' };
}

function routeToHash(route: AppRoute): string {
  switch (route.page) {
    case 'home':
      return '#/';
    case 'register':
      return '#/register';
    case 'success':
      return '#/success';
    case 'preview':
      return route.studentId ? `#/preview/${encodeURIComponent(route.studentId)}` : '#/preview';
    case 'admin-login':
      return '#/admin/login';
    case 'admin-dashboard':
      return '#/admin';
    case 'admin-students':
      return '#/admin/students';
    case 'admin-student-detail':
      return `#/admin/students/${encodeURIComponent(route.studentId)}`;
    case 'admin-cards':
      return '#/admin/cards';
  }
}

function PortalApp() {
  const { user, authReady, isAdmin, adminChecking, signOutAdmin } = useAuth();

  const [route, setRoute] = useState<AppRoute>(() =>
    typeof window !== 'undefined' ? parseHashRoute(window.location.hash) : { page: 'home' },
  );
  const [preselectedCourse, setPreselectedCourse] = useState<CourseName | ''>('');
  const [recentStudent, setRecentStudent] = useState<StudentRecord | null>(null);

  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [studentsLoading, setStudentsLoading] = useState(false);
  const [studentsError, setStudentsError] = useState<string | null>(null);

  useEffect(() => {
    function onHashChange() {
      setRoute(parseHashRoute(window.location.hash));
    }
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  const navigate = useCallback((next: AppRoute) => {
    if (next.page === 'success' && next.student) {
      setRecentStudent(next.student);
    }
    const targetHash = routeToHash(next);
    if (window.location.hash !== targetHash) {
      window.location.hash = targetHash;
    }
    setRoute(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const loadStudents = useCallback(async () => {
    if (!isAdmin) return;
    setStudentsLoading(true);
    setStudentsError(null);
    try {
      const list = await listAllStudents();
      setStudents(list);
    } catch (error) {
      setStudentsError(parseFriendlyError(error));
    } finally {
      setStudentsLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    if (authReady && isAdmin) {
      void loadStudents();
    } else if (authReady && !isAdmin) {
      setStudents([]);
    }
  }, [authReady, isAdmin, loadStudents]);

  const handleStudentUpdated = useCallback((updated: StudentRecord) => {
    setStudents((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    setRecentStudent((prev) => (prev && prev.id === updated.id ? updated : prev));
  }, []);

  const handleStudentDeleted = useCallback((studentId: string) => {
    setStudents((prev) => prev.filter((s) => s.id !== studentId));
    setRecentStudent((prev) => (prev && prev.id === studentId ? null : prev));
  }, []);

  const isAdminRoute =
    route.page === 'admin-dashboard' ||
    route.page === 'admin-students' ||
    route.page === 'admin-student-detail' ||
    route.page === 'admin-cards';

  function renderMainContent() {
    if (route.page === 'home') {
      return (
        <HomePage
          onNavigate={navigate}
          onSelectCourseToRegister={(course) => {
            setPreselectedCourse(course);
            navigate({ page: 'register' });
          }}
        />
      );
    }

    if (route.page === 'register') {
      return (
        <RegistrationPage
          initialCourse={preselectedCourse}
          onSuccess={(student) => {
            setPreselectedCourse('');
            setRecentStudent(student);
            if (isAdmin) {
              setStudents((prev) => [student, ...prev]);
            }
            navigate({ page: 'success', student });
          }}
        />
      );
    }

    if (route.page === 'success') {
      const target = route.student ?? recentStudent;
      if (!target) {
        return (
          <RegistrationPage
            initialCourse={preselectedCourse}
            onSuccess={(student) => {
              setRecentStudent(student);
              navigate({ page: 'success', student });
            }}
          />
        );
      }
      return (
        <RegistrationSuccessPage
          student={target}
          isAdmin={isAdmin}
          onNavigate={navigate}
          onUpdateStudent={handleStudentUpdated}
        />
      );
    }

    if (route.page === 'preview') {
      if (!authReady || adminChecking) {
        return (
          <div className="flex flex-1 items-center justify-center py-24 text-sm text-slate-500">
            Verifying administrator session...
          </div>
        );
      }
      if (!user || !isAdmin) {
        return (
          <AdminLoginPage onSignedIn={() => navigate({ page: 'admin-cards' })} />
        );
      }
      const fromList = route.studentId
        ? students.find((s) => s.id === route.studentId)
        : undefined;
      const target = fromList ?? recentStudent;
      if (!target) {
        return (
          <div className="mx-auto max-w-md px-4 py-16 text-center">
            <h1 className="font-display text-xl font-bold text-[#0b1f4d]">
              No ID Card Selected
            </h1>
            <p className="mt-2 text-sm text-slate-600">
              Open a student card from the admin dashboard to preview, download, or print it here.
            </p>
            <button
              type="button"
              onClick={() => navigate({ page: 'admin-cards' })}
              className="mt-5 rounded-lg bg-[#0b1f4d] px-5 py-2.5 text-sm font-semibold text-white hover:bg-[#112d6e]"
            >
              Go to Admin ID Cards
            </button>
          </div>
        );
      }
      return (
        <IdCardPreviewPage
          student={target}
          onBack={() => navigate({ page: 'admin-cards' })}
        />
      );
    }

    if (route.page === 'admin-login') {
      return (
        <AdminLoginPage onSignedIn={() => navigate({ page: 'admin-dashboard' })} />
      );
    }

    if (isAdminRoute) {
      if (!authReady || adminChecking) {
        return (
          <div className="flex flex-1 items-center justify-center py-24 text-sm text-slate-500">
            Verifying administrator session...
          </div>
        );
      }
      if (!user || !isAdmin) {
        return (
          <AdminLoginPage onSignedIn={() => navigate({ page: 'admin-dashboard' })} />
        );
      }

      const activeDetailStudent =
        route.page === 'admin-student-detail'
          ? students.find((s) => s.id === route.studentId) ?? null
          : null;

      return (
        <AdminShell
          route={route}
          adminEmail={user.email}
          loading={studentsLoading}
          onRefresh={() => void loadStudents()}
          onNavigate={navigate}
          onSignOut={async () => {
            await signOutAdmin();
            navigate({ page: 'home' });
          }}
        >
          {route.page === 'admin-dashboard' && (
            <AdminDashboardPage
              students={students}
              loading={studentsLoading}
              error={studentsError}
              onNavigate={navigate}
            />
          )}
          {route.page === 'admin-students' && (
            <AdminStudentsPage
              students={students}
              loading={studentsLoading}
              onNavigate={navigate}
              onStudentUpdated={handleStudentUpdated}
              onStudentDeleted={handleStudentDeleted}
            />
          )}
          {route.page === 'admin-student-detail' &&
            (activeDetailStudent ? (
              <AdminStudentDetailPage
                student={activeDetailStudent}
                onNavigate={navigate}
                onStudentUpdated={handleStudentUpdated}
                onStudentDeleted={handleStudentDeleted}
              />
            ) : (
              <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-600">
                {studentsLoading ? 'Loading student record...' : 'Student record not found.'}
              </div>
            ))}
          {route.page === 'admin-cards' && (
            <AdminCardsPage
              students={students}
              loading={studentsLoading}
              onNavigate={navigate}
              onStudentUpdated={handleStudentUpdated}
              onStudentDeleted={handleStudentDeleted}
            />
          )}
        </AdminShell>
      );
    }

    return null;
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <Navbar route={route} isAdmin={isAdmin} onNavigate={navigate} />
      <main className="flex flex-1 flex-col">{renderMainContent()}</main>
      <Footer onNavigate={navigate} />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <PortalApp />
      </AuthProvider>
    </ErrorBoundary>
  );
}
