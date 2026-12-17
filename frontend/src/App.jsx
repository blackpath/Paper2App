import { useState } from "react";
import UploadReview from "./pages/UploadReview.jsx";

const TABS = [
  { id: "scan", label: "Scan & Review" },
  { id: "customers", label: "Customers" },
  { id: "action", label: "Action Centre" },
  { id: "dashboard", label: "Dashboard" },
];

function PlaceholderTab({ title, description }) {
  return (
    <div className="mx-auto max-w-3xl rounded-xl border border-slate-200 bg-white p-8 text-center shadow-sm">
      <h2 className="text-lg font-semibold text-slate-800">{title}</h2>
      <p className="mt-2 text-sm text-slate-500">{description}</p>
      <span className="mt-4 inline-block rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-600">
        Coming in Phase 7
      </span>
    </div>
  );
}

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
        {activeTab === "customers" && (
          <PlaceholderTab
            title="Customers"
            description="Searchable customer ledger, running balances, and transaction history."
          />
        )}
        {activeTab === "action" && (
          <PlaceholderTab
            title="Action Centre"
            description="Outstanding dues, convenience UPI QR codes, and WhatsApp click-to-chat reminders."
          />
        )}
        {activeTab === "dashboard" && (
          <PlaceholderTab
            title="Dashboard"
            description="Total receivable, customers with dues, and documents awaiting review."
          />
        )}
      </main>
    </div>
  );
}
