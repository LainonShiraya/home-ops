import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { SignIn, SignUp, useAuth } from "@clerk/react";
import { lazy, Suspense, type ReactNode } from "react";

import AppLayout from "./components/layout/AppLayout";
import AuthLayout from "./components/layout/AuthLayout";
import FullPageLoader from "./components/layout/FullPageLoader";
import PwaNotices from "./components/layout/PwaNotices";
import { PwaProvider } from "./context/PwaProvider";

import { TaskUIProvider } from "./context/TaskUIContext/TaskUIProvider";
import { HouseholdProvider } from "./context/HouseholdContext/HouseholdProvider";
import NotificationProvider from "./context/NotificationContext/NotificationProvider";
import { TaskProvider } from "./context/TaskContext/TaskProvider";

const CalendarPage = lazy(() => import("./pages/CalendarPage"));
const DashboardPage = lazy(() => import("./pages/DashboardPage"));
const ExpensesPage = lazy(() => import("./pages/ExpensesPage"));
const HouseholdPage = lazy(() => import("./pages/HouseholdPage"));
const SettingsPage = lazy(() => import("./pages/SettingsPage"));

function PageFallback({ children }: { children: ReactNode }) {
  return <Suspense fallback={<FullPageLoader message="Ładowanie widoku..." />}>{children}</Suspense>;
}

function AuthenticatedWorkspace() {
  const location = useLocation();
  return <HouseholdProvider><NotificationProvider><TaskProvider><TaskUIProvider>
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="/tasks" element={<PageFallback><DashboardPage /></PageFallback>} />
        <Route path="/calendar" element={<PageFallback><CalendarPage /></PageFallback>} />
        <Route path="/expenses" element={<PageFallback><ExpensesPage /></PageFallback>} />
        <Route path="/household" element={<PageFallback><HouseholdPage /></PageFallback>} />
        <Route path="/settings" element={<PageFallback><SettingsPage /></PageFallback>} />
        <Route path="/onboarding" element={<PageFallback><HouseholdPage /></PageFallback>} />
        <Route path="/invitations/accept" element={<PageFallback><HouseholdPage /></PageFallback>} />
      </Route>
      <Route path="*" element={<Navigate to="/tasks" replace state={{ from: location }} />} />
    </Routes>
  </TaskUIProvider></TaskProvider></NotificationProvider></HouseholdProvider>;
}

function Protected({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn } = useAuth();
  const location = useLocation();
  if (!isLoaded) return <FullPageLoader message="Sprawdzanie sesji..." />;
  if (!isSignedIn) return <Navigate to={`/sign-in?redirect_url=${encodeURIComponent(location.pathname + location.search)}`} replace />;
  return children;
}

function App() {
  const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY as string | undefined;
  return (
    <PwaProvider>
      <PwaNotices />
      {!publishableKey ? <main className="p-8 font-sans"><h1 className="text-xl font-bold">HomeOps configuration required</h1><p className="mt-2">Set VITE_CLERK_PUBLISHABLE_KEY in the frontend environment.</p></main> :
        <BrowserRouter>
          <Routes>
            <Route path="/sign-in/*" element={<AuthLayout><SignIn routing="hash" signUpUrl="/sign-up" /></AuthLayout>} />
            <Route path="/sign-up/*" element={<AuthLayout><SignUp routing="hash" signInUrl="/sign-in" /></AuthLayout>} />
            <Route path="/*" element={<Protected><AuthenticatedWorkspace /></Protected>} />
          </Routes>
        </BrowserRouter>}
    </PwaProvider>
  );
}

export default App;
