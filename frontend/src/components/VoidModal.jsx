import { useState } from "react";
import { voidPayment, voidTransaction } from "../api/client.js";
import Modal from "./Modal.jsx";
import { useToast } from "./Toast.jsx";

export default function VoidModal({ kind, recordId, label, onClose, onVoided }) {
  const { addToast } = useToast();
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);

    if (reason.trim().length < 3) {
      setError({
        code: "VALIDATION_ERROR",
        message: "Reason must be at least 3 characters.",
      });
      return;
    }

    setSubmitting(true);
    try {
      const fn = kind === "transaction" ? voidTransaction : voidPayment;
      const res = await fn(recordId, { reason: reason.trim() });
      addToast(
        `${kind === "transaction" ? "Transaction" : "Payment"} voided.`,
        "success"
      );
      onVoided(res);
    } catch (err) {
      setError({
        code: err.code || "VOID_FAILED",
        message: err.message || "Could not void record.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal
      title={`Void ${kind === "transaction" ? "Transaction" : "Payment"}`}
      onClose={onClose}
    >
      <p className="text-sm text-slate-600">
        Voiding <strong>{label}</strong> keeps an audit record but excludes it
        from the customer&apos;s outstanding balance.
      </p>

      {error && (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900"
        >
          <span className="font-bold">{error.code}:</span> {error.message}
        </div>
      )}

      <form onSubmit={handleSubmit} className="mt-4 space-y-4">
        <div>
          <label className="block text-xs font-medium text-slate-700">
            Reason for Voiding * (min 3 chars)
          </label>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Duplicate entry or cancelled sale"
            className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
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
            disabled={submitting}
            className="min-h-[44px] rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
          >
            {submitting ? "Voiding..." : "Confirm Void"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
