import { useEffect, useState } from "react";
import { getCustomerDetail, getCustomers } from "../api/client.js";
import { formatBalanceWithCredit, formatPaise } from "../utils/money.js";

export default function Dashboard({ onNavigate }) {
  const [customers, setCustomers] = useState([]);
  const [totalCollectedPaise, setTotalCollectedPaise] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    async function loadDashboard() {
      setLoading(true);
      setError(null);
      try {
        const list = (await getCustomers()) || [];
        const sorted = [...list].sort(
          (a, b) => b.outstanding_balance_paise - a.outstanding_balance_paise
        );
        setCustomers(sorted);

        const details = await Promise.all(
          sorted.map((c) => getCustomerDetail(c.id))
        );
        let collected = 0;
        for (const detail of details) {
          for (const p of detail.payments || []) {
            if (p.status === "active") {
              collected += p.amount_paise;
            }
          }
        }
        setTotalCollectedPaise(collected);
      } catch (err) {
        setError({
          code: err.code || "DASHBOARD_ERROR",
          message: err.message || "Could not load dashboard metrics.",
        });
      } finally {
        setLoading(false);
      }
    }

    loadDashboard();
  }, []);

  const totalPendingPaise = customers.reduce(
    (sum, c) =>
      c.outstanding_balance_paise > 0 ? sum + c.outstanding_balance_paise : sum,
    0
  );
  const customersWithDuesCount = customers.filter(
    (c) => c.outstanding_balance_paise > 0
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Dashboard</h2>
          <p className="text-sm text-slate-500">
            Live integer-paise summary across confirmed credit accounts.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigate("scan")}
            className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Scan &amp; Review
          </button>
          <button
            type="button"
            onClick={() => onNavigate("action")}
            className="min-h-[44px] rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            Go to Action Centre
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          <span className="font-semibold">{error.code}:</span> {error.message}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium text-slate-500">
            Total Pending Balance
          </p>
          <p className="mt-2 text-2xl font-bold text-amber-700">
            {loading ? "—" : formatPaise(totalPendingPaise)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium text-slate-500">
            Customers With Dues
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {loading ? "—" : customersWithDuesCount}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Total Customers</p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {loading ? "—" : customers.length}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium text-slate-500">
            Total Collected From Payments
          </p>
          <p className="mt-2 text-2xl font-bold text-emerald-700">
            {loading ? "—" : formatPaise(totalCollectedPaise)}
          </p>
        </div>
      </div>

      {/* Top Balances List */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 className="text-sm font-semibold text-slate-900">
            Customer Balances (Highest Pending First)
          </h3>
          <button
            type="button"
            onClick={() => onNavigate("action")}
            className="min-h-[36px] text-xs font-medium text-indigo-600 hover:text-indigo-800"
          >
            Collect dues →
          </button>
        </div>

        {loading ? (
          <p className="py-4 text-sm text-slate-500">Loading balances...</p>
        ) : customers.length === 0 ? (
          <div className="py-6 text-center">
            <p className="text-sm text-slate-500">
              No customer accounts yet. Start by scanning or loading the sample
              khata.
            </p>
            <button
              type="button"
              onClick={() => onNavigate("scan")}
              className="mt-3 min-h-[44px] rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              Go to Scan &amp; Review
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {customers.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between gap-2 py-3 text-sm"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-slate-900">{c.name}</p>
                  <p className="text-xs text-slate-500">
                    {c.phone || "No phone"}
                  </p>
                </div>
                <span
                  className={`shrink-0 font-bold ${
                    c.outstanding_balance_paise > 0
                      ? "text-amber-700"
                      : c.outstanding_balance_paise < 0
                      ? "text-indigo-700"
                      : "text-emerald-700"
                  }`}
                >
                  {formatBalanceWithCredit(c.outstanding_balance_paise)}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
