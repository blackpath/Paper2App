import { useEffect, useState } from "react";
import { getUpiQr } from "../api/client.js";
import {
  formatPaise,
  paiseToRupeesInput,
  parseRupeesToPaise,
} from "../utils/money.js";

const DEFAULT_DISCLAIMER =
  "Convenience QR only. Confirm receipt in your UPI app before recording a payment.";

export default function UpiQrModal({ customer, onClose }) {
  const [amountInput, setAmountInput] = useState(
    paiseToRupeesInput(customer.outstanding_balance_paise)
  );
  const [qrData, setQrData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [copied, setCopied] = useState(false);

  async function fetchQr(customPaise = null) {
    setError(null);
    setLoading(true);
    try {
      const res = await getUpiQr(customer.id, customPaise);
      setQrData(res);
    } catch (err) {
      setQrData(null);
      setError({
        code: err.code || "QR_ERROR",
        message: err.message || "Could not generate UPI QR.",
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchQr(null);
  }, [customer.id]);

  function handleRefresh(e) {
    e.preventDefault();
    const parsed = parseRupeesToPaise(amountInput);
    if (parsed === null) {
      setError({
        code: "VALIDATION_ERROR",
        message: "Enter a valid positive amount in rupees.",
      });
      return;
    }
    fetchQr(parsed);
  }

  async function handleCopyLink() {
    if (!qrData?.upi_link) return;
    try {
      await navigator.clipboard.writeText(qrData.upi_link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard may be unavailable in non-HTTPS contexts
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">
              Convenience UPI QR
            </h3>
            <p className="text-sm text-slate-500">
              {customer.name} · Outstanding:{" "}
              <span className="font-semibold text-slate-900">
                {formatPaise(customer.outstanding_balance_paise)}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-2 py-1 text-sm text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            ✕
          </button>
        </div>

        <form onSubmit={handleRefresh} className="mt-4 flex gap-2">
          <div className="relative flex-1">
            <span className="pointer-events-none absolute left-3 top-2 text-sm text-slate-400">
              ₹
            </span>
            <input
              type="text"
              value={amountInput}
              onChange={(e) => setAmountInput(e.target.value)}
              placeholder="Amount"
              className="w-full rounded-lg border border-slate-300 py-1.5 pl-7 pr-3 text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-sm font-medium text-slate-800 hover:bg-slate-100 disabled:opacity-50"
          >
            {loading ? "Generating..." : "Refresh QR"}
          </button>
        </form>

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900"
          >
            <span className="font-bold">{error.code}:</span> {error.message}
          </div>
        )}

        {qrData && (
          <div className="mt-4 space-y-4">
            <div className="flex flex-col items-center rounded-xl border border-slate-200 bg-slate-50 p-4">
              <img
                src={qrData.qr_data_url}
                alt={`UPI QR for ${customer.name}`}
                className="h-52 w-52 rounded-lg bg-white p-2 shadow-sm"
              />
              <p className="mt-3 text-base font-bold text-slate-900">
                {formatPaise(qrData.amount_paise)}
              </p>
              <p className="text-xs text-slate-500">{qrData.shop_name}</p>
            </div>

            <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
              <code className="flex-1 truncate text-xs text-slate-700">
                {qrData.upi_link}
              </code>
              <button
                type="button"
                onClick={handleCopyLink}
                className="shrink-0 rounded bg-white px-2.5 py-1 text-xs font-medium text-slate-700 shadow-sm ring-1 ring-slate-300 hover:bg-slate-100"
              >
                {copied ? "Copied" : "Copy UPI Link"}
              </button>
            </div>

            <div className="rounded-lg border-2 border-amber-300 bg-amber-50 px-3 py-2.5 text-xs font-medium text-amber-950">
              {qrData.disclaimer || DEFAULT_DISCLAIMER}
            </div>
          </div>
        )}

        <div className="mt-4 flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
