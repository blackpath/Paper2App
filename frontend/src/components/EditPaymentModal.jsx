import { useState } from "react";
import { editPayment } from "../api/client.js";
import { paiseToRupeesInput, parseRupeesToPaise } from "../utils/money.js";
import Modal from "./Modal.jsx";
import { useToast } from "./Toast.jsx";

export default function EditPaymentModal({ payment, onClose, onSaved }) {
  const { addToast } = useToast();
  const [amountInput, setAmountInput] = useState(
    paiseToRupeesInput(payment.amount_paise)
  );
  const [method, setMethod] = useState(payment.payment_method || "cash");
  const [paymentDate, setPaymentDate] = useState(payment.payment_date || "");
  const [note, setNote] = useState(payment.note || "");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);

    const amountPaise = parseRupeesToPaise(amountInput);
    if (amountPaise === null) {
      setError({
        code: "VALIDATION_ERROR",
        message: "Enter a valid positive rupee amount.",
      });
      return;
    }

    if (reason.trim().length < 3) {
      setError({
        code: "VALIDATION_ERROR",
        message: "Reason for editing payment must be at least 3 characters.",
      });
      return;
    }

    setSaving(true);
    try {
      const res = await editPayment(payment.id, {
        amount_paise: amountPaise,
        payment_method: method,
        payment_date: paymentDate.trim() || null,
        note: note.trim() || null,
        reason: reason.trim(),
      });
      addToast("Payment updated via void-and-replace.", "success");
      onSaved(res);
    } catch (err) {
      setError({
        code: err.code || "EDIT_FAILED",
        message: err.message || "Could not edit payment.",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={`Edit Payment #${payment.id}`}
      subtitle="Voids the previous payment record and creates a corrected active one."
      onClose={onClose}
    >
      {error && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900"
        >
          <span className="font-bold">{error.code}:</span> {error.message}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="block text-xs font-medium text-slate-700">
            Amount (₹)
          </label>
          <input
            type="text"
            value={amountInput}
            onChange={(e) => setAmountInput(e.target.value)}
            className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Method
            </label>
            <select
              value={method}
              onChange={(e) => setMethod(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="other">Other</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Date
            </label>
            <input
              type="date"
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700">
            Note (optional)
          </label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700">
            Reason for Correction * (min 3 chars)
          </label>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Entered wrong amount"
            className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[44px] rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save Correction"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
