import { useState } from "react";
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

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-sm font-bold text-white">
              P2A
            </div>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-900">
                Paper2App
              </h1>
              <p className="text-xs text-slate-500">
                Your business runs on paper. We make it intelligent.
              </p>
            </div>
          </div>

          <nav className="flex flex-wrap gap-1">
            {TABS.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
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
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {activeTab === "scan" && <UploadReview />}
        {activeTab === "customers" && <Customers />}
        {activeTab === "action" && <ActionCentre />}
        {activeTab === "dashboard" && (
          <Dashboard onNavigate={(tabId) => setActiveTab(tabId)} />
        )}
      </main>
    </div>
  );
}
