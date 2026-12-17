import { useState } from "react";
import SettingsModal from "./components/SettingsModal.jsx";
import { ToastProvider } from "./components/Toast.jsx";
import ActionCentre from "./pages/ActionCentre.jsx";
import Customers from "./pages/Customers.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import UploadReview from "./pages/UploadReview.jsx";

const TABS = [
  { id: "scan", label: "Scan & Review" },
  { id: "customers", label: "Customers" },
  { id: "action", label: "Action Centre" },
  { id: "dashboard", label: "Dashboard" },
];

export default function App() {
  const [activeTab, setActiveTab] = useState("scan");
  const [settingsOpen, setSettingsOpen] = useState(false);

  return (
    <ToastProvider>
      <div className="min-h-screen bg-slate-50 pb-20 text-slate-900 md:pb-8">
        <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
          <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">
                P2A
              </div>
              <div>
                <h1 className="text-base font-bold tracking-tight text-slate-900">
                  Paper2App
                </h1>
                <p className="hidden text-xs text-slate-500 sm:block">
                  Your business runs on paper. We make it intelligent.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <nav className="hidden gap-1 md:flex">
                {TABS.map((tab) => {
                  const isActive = activeTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`min-h-[40px] rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                        isActive
                          ? "bg-indigo-600 text-white shadow-sm"
                          : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </nav>

              <button
                type="button"
                onClick={() => setSettingsOpen(true)}
                aria-label="Shop Settings"
                title="Shop Settings"
                className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                <span aria-hidden="true">⚙</span>
                <span className="ml-1.5 hidden lg:inline">Settings</span>
              </button>
            </div>
          </div>
        </header>

        <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
          {activeTab === "scan" && <UploadReview />}
          {activeTab === "customers" && (
            <Customers onOpenSettings={() => setSettingsOpen(true)} />
          )}
          {activeTab === "action" && (
            <ActionCentre onOpenSettings={() => setSettingsOpen(true)} />
          )}
          {activeTab === "dashboard" && (
            <Dashboard onNavigate={(tabId) => setActiveTab(tabId)} />
          )}
        </main>

        {/* Mobile Sticky Bottom Navigation */}
        <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden">
          <div className="grid grid-cols-4">
            {TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex min-h-[52px] items-center justify-center px-1 text-center text-xs font-medium ${
                    isActive
                      ? "bg-indigo-50 text-indigo-700"
                      : "text-slate-600"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </nav>

        {settingsOpen && (
          <SettingsModal onClose={() => setSettingsOpen(false)} />
        )}
      </div>
    </ToastProvider>
  );
}
