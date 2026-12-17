import { useState } from "react";
import { createPayment } from "../api/client.js";
import {
  formatPaise,
  paiseToRupeesInput,
  parseRupeesToPaise,
} from "../utils/money.js";

export default function PaymentModal({ customer, onClose, onSuccess }) {
  const [amountInput, setAmountInput] = useState(
    paiseToRupeesInput(customer.outstanding_balance_paise)
  );
  const [paymentMethod, setPaymentMethod] = useState("cash");
  const [upiConfirmed, setUpiConfirmed] = useState(false);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);

    const amountPaise = parseRupeesToPaise(amountInput);
    if (amountPaise === null) {
      setError({
        code: "VALIDATION_ERROR",
        message: "Enter a valid positive amount in rupees (up to 2 decimal places).",
      });
      return;
    }

    if (amountPaise > customer.outstanding_balance_paise) {
      setError({
        code: "PAYMENT_EXCEEDS_BALANCE",
        message: `Amount (${formatPaise(amountPaise)}) exceeds outstanding balance (${formatPaise(
          customer.outstanding_balance_paise
        )}).`,
      });
      return;
    }

    if (paymentMethod === "upi" && !upiConfirmed) {
      setError({
        code: "VALIDATION_ERROR",
        message: "Please confirm receipt in your UPI app before recording a UPI payment.",
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await createPayment({
        customer_id: customer.id,
        amount_paise: amountPaise,
        payment_method: paymentMethod,
        note: note.trim() || null,
      });
      onSuccess(res);
    } catch (err) {
      setError({
        code: err.code || "PAYMENT_FAILED",
        message: err.message || "Could not record payment.",
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-semibold text-slate-900">
              Record Payment
            </h3>
            <p className="text-sm text-slate-500">
              {customer.name} · Due:{" "}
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

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900"
          >
            <span className="font-bold">{error.code}:</span> {error.message}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-4 space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Amount Received (₹)
            </label>
            <div className="relative mt-1">
              <span className="pointer-events-none absolute left-3 top-2 text-sm text-slate-400">
                ₹
              </span>
              <input
                type="text"
                value={amountInput}
                onChange={(e) => setAmountInput(e.target.value)}
                placeholder="e.g. 200"
                className="w-full rounded-lg border border-slate-300 py-2 pl-7 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Payment Method
            </label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            >
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="other">Other</option>
            </select>
          </div>

          {paymentMethod === "upi" && (
            <label className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950">
              <input
                type="checkbox"
                checked={upiConfirmed}
                onChange={(e) => setUpiConfirmed(e.target.checked)}
                className="mt-0.5"
              />
              <span>
                I have confirmed receipt in my UPI app. (A QR code never records
                a payment by itself.)
              </span>
            </label>
          )}

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Note (optional)
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Partial payment"
              className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting ? "Recording..." : "Record Payment"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
