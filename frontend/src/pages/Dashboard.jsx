import { useEffect, useState } from "react";
import { getDashboard } from "../api/client.js";
import { formatBalanceWithCredit, formatPaise } from "../utils/money.js";

function bpToPercentLabel(bp) {
  const whole = Math.floor(bp / 100);
  const dec = bp % 100;
  return dec === 0 ? `${whole}%` : `${whole}.${String(dec).padStart(2, "0")}%`;
}

function bpToWidthPercent(bp) {
  const clamped = Math.max(0, Math.min(10000, bp || 0));
  return `${Math.floor(clamped / 100)}.${String(clamped % 100).padStart(2, "0")}%`;
}

export default function Dashboard({ onNavigate }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    getDashboard()
      .then((res) => setData(res))
      .catch((err) => {
        setError({
          code: err.code || "DASHBOARD_ERROR",
          message: err.message || "Could not load dashboard metrics.",
        });
      })
      .finally(() => setLoading(false));
  }, []);

  const balances = data?.top_balances || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-slate-900">
            Dashboard
          </h2>
          <p className="text-sm text-slate-500">
            Live integer-paise summary across active customer accounts.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => onNavigate("scan")}
            className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            Scan &amp; Review
          </button>
          <button
            type="button"
            onClick={() => onNavigate("action")}
            className="min-h-[44px] rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500"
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
            {loading ? "—" : formatPaise(data?.pending_paise ?? 0)}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium text-slate-500">
            Customers With Dues
          </p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {loading ? "—" : data?.customers_with_dues ?? 0}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium text-slate-500">Total Customers</p>
          <p className="mt-2 text-2xl font-bold text-slate-900">
            {loading ? "—" : data?.total_customers ?? 0}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <p className="text-xs font-medium text-slate-500">
            Total Collected From Payments
          </p>
          <p className="mt-2 text-2xl font-bold text-emerald-700">
            {loading ? "—" : formatPaise(data?.total_collected_paise ?? 0)}
          </p>
        </div>
      </div>

      {/* Credit vs Collected vs Pending Breakdown */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Credit vs Collected vs Pending
            </h3>
            <p className="text-xs text-slate-500">
              Proportional breakdown computed on the server in integer basis
              points.
            </p>
          </div>
          {data && data.advance_credit_paise > 0 && (
            <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">
              Advance Credit: {formatPaise(data.advance_credit_paise)}
            </span>
          )}
        </div>

        {loading ? (
          <div className="space-y-3 py-4">
            <div className="h-4 animate-pulse rounded bg-slate-100" />
            <div className="h-4 animate-pulse rounded bg-slate-100" />
          </div>
        ) : !data || data.total_credit_paise === 0 ? (
          <div className="py-6 text-center">
            <p className="text-sm text-slate-500">
              No credit entries recorded yet. Scan a khata page or add a
              customer to see the breakdown.
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-4">
            <div>
              <div className="mb-1 flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700">
                  Total Credit Issued
                </span>
                <span className="font-semibold text-slate-900">
                  {formatPaise(data.total_credit_paise)} (
                  {bpToPercentLabel(data.credit_bp)})
                </span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-slate-700"
                  style={{ width: bpToWidthPercent(data.credit_bp) }}
                />
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs">
                <span className="font-medium text-emerald-800">Collected</span>
                <span className="font-semibold text-emerald-700">
                  {formatPaise(data.total_collected_paise)} (
                  {bpToPercentLabel(data.collected_bp)})
                </span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-emerald-500"
                  style={{ width: bpToWidthPercent(data.collected_bp) }}
                />
              </div>
            </div>

            <div>
              <div className="mb-1 flex items-center justify-between text-xs">
                <span className="font-medium text-amber-900">Pending Dues</span>
                <span className="font-semibold text-amber-700">
                  {formatPaise(data.pending_paise)} (
                  {bpToPercentLabel(data.pending_bp)})
                </span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-amber-500"
                  style={{ width: bpToWidthPercent(data.pending_bp) }}
                />
              </div>
            </div>
          </div>
        )}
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
        ) : balances.length === 0 ? (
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
            {balances.map((c) => (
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
