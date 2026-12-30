import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { SignIn, SignUp, useAuth } from "@clerk/react";
import { type ReactNode } from "react";

import CalendarPage from "./pages/CalendarPage";
import DashboardPage from "./pages/DashboardPage";
import ExpensesPage from "./pages/ExpensesPage";
import AppLayout from "./components/layout/AppLayout";
import AuthLayout from "./components/layout/AuthLayout";
import FullPageLoader from "./components/layout/FullPageLoader";
import HouseholdPage from "./pages/HouseholdPage";
import SettingsPage from "./pages/SettingsPage";
import PwaNotices from "./components/layout/PwaNotices";
import { PwaProvider } from "./context/PwaProvider";

import { TaskUIProvider } from "./context/TaskUIContext/TaskUIProvider";
import { HouseholdProvider } from "./context/HouseholdContext/HouseholdProvider";
import NotificationProvider from "./context/NotificationContext/NotificationProvider";
import { TaskProvider } from "./context/TaskContext/TaskProvider";

function AuthenticatedWorkspace() {
  const location = useLocation();
  return <HouseholdProvider><NotificationProvider><TaskProvider><TaskUIProvider>
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="/tasks" element={<DashboardPage />} />
        <Route path="/calendar" element={<CalendarPage />} />
        <Route path="/expenses" element={<ExpensesPage />} />
        <Route path="/household" element={<HouseholdPage />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/onboarding" element={<HouseholdPage />} />
        <Route path="/invitations/accept" element={<HouseholdPage />} />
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
