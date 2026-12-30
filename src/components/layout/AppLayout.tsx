import { Outlet } from "react-router";
import AppHeader from "./AppHeader";
import AppNavigation from "./AppNavigation";
import { useHouseholds } from "../../context/HouseholdContext/useHouseholds";

function AppLayout() {
  const { error } = useHouseholds();
  return (
    <div className="min-h-screen min-w-0 bg-slate-50">
      <AppNavigation />

      <div className="min-w-0 lg:pl-60">
        <AppHeader />

        <main className="min-w-0">
          {error && <div role="alert" className="mx-6 mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">HomeOps API: {error}</div>}
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export default AppLayout;
