import { useEffect, useState } from "react";
import { getWhatsappReminder } from "../api/client.js";
import { formatPaise } from "../utils/money.js";

export default function WhatsappModal({ customer, onClose }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    getWhatsappReminder(customer.id)
      .then((res) => setData(res))
      .catch((err) => {
        setError({
          code: err.code || "REMINDER_ERROR",
          message: err.message || "Could not prepare WhatsApp reminder.",
        });
      })
      .finally(() => setLoading(false));
  }, [customer.id]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">
              WhatsApp Reminder Preview
            </h3>
            <p className="text-sm text-slate-500">
              {customer.name} ·{" "}
              {formatPaise(customer.outstanding_balance_paise)}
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

        {loading && (
          <p className="mt-4 text-sm text-slate-500">
            Preparing reminder message...
          </p>
        )}

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-900"
          >
            <span className="font-bold">{error.code}:</span> {error.message}
          </div>
        )}

        {data && (
          <div className="mt-4 space-y-3">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-sm text-slate-800">
              {data.message}
            </div>
            <p className="text-xs text-slate-500">
              Click-to-chat only — opening WhatsApp lets you review and tap
              Send yourself. Nothing is sent automatically.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
              <a
                href={data.whatsapp_url}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
              >
                Open in WhatsApp
              </a>
            </div>
          </div>
        )}

        {!loading && error && (
          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
            >
              Close
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
