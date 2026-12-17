import { useEffect, useState } from "react";
import { getWhatsappReminder, updateCustomer } from "../api/client.js";
import { formatPaise } from "../utils/money.js";
import Modal from "./Modal.jsx";
import { useToast } from "./Toast.jsx";

export default function WhatsappModal({ customer, onClose, onPhoneUpdated }) {
  const { addToast } = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [phoneInput, setPhoneInput] = useState(customer.phone || "");
  const [savingPhone, setSavingPhone] = useState(false);

  async function fetchReminder() {
    setLoading(true);
    setError(null);
    try {
      const res = await getWhatsappReminder(customer.id);
      setData(res);
    } catch (err) {
      setData(null);
      setError({
        code: err.code || "REMINDER_ERROR",
        message: err.message || "Could not prepare WhatsApp reminder.",
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchReminder();
  }, [customer.id]);

  async function handleSavePhone(e) {
    e.preventDefault();
    setSavingPhone(true);
    setError(null);
    try {
      const updated = await updateCustomer(customer.id, {
        phone: phoneInput.trim(),
      });
      addToast("Customer phone saved.", "success");
      if (onPhoneUpdated) onPhoneUpdated(updated);
      await fetchReminder();
    } catch (err) {
      setError({
        code: err.code || "INVALID_PHONE",
        message: err.message || "Enter a valid 10-digit Indian mobile number.",
      });
    } finally {
      setSavingPhone(false);
    }
  }

  return (
    <Modal
      title="WhatsApp Reminder Preview"
      subtitle={`${customer.name} · ${formatPaise(customer.outstanding_balance_paise)}`}
      onClose={onClose}
    >
      {loading && (
        <p className="text-sm text-slate-500">Preparing reminder message...</p>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-900"
        >
          <span className="font-bold">{error.code}:</span> {error.message}
        </div>
      )}

      {!loading && error?.code === "INVALID_PHONE" && (
        <form onSubmit={handleSavePhone} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Enter 10-digit Indian Mobile Number
            </label>
            <input
              type="tel"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="e.g. 9876543210"
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingPhone}
              className="min-h-[44px] rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {savingPhone ? "Saving..." : "Save & Generate Reminder"}
            </button>
          </div>
        </form>
      )}

      {data && (
        <div className="space-y-3">
          <div className="rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-sm text-slate-800">
            {data.message}
          </div>
          <p className="text-xs text-slate-500">
            Click-to-chat only — opening WhatsApp lets you review and tap Send
            yourself. Nothing is sent automatically.
          </p>
          <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Close
            </button>
            <a
              href={data.whatsapp_url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[44px] items-center justify-center rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              Open in WhatsApp
            </a>
          </div>
        </div>
      )}

      {!loading && error && error.code !== "INVALID_PHONE" && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            Close
          </button>
        </div>
      )}
    </Modal>
  );
}
