import { useState } from "react";
import { editTransaction } from "../api/client.js";
import {
  formatPaise,
  paiseToRupeesInput,
  parseRupeesToPaise,
} from "../utils/money.js";
import Modal from "./Modal.jsx";
import { useToast } from "./Toast.jsx";

export default function EditTransactionModal({ transaction, onClose, onSaved }) {
  const { addToast } = useToast();
  const [txDate, setTxDate] = useState(transaction.transaction_date || "");
  const [items, setItems] = useState(
    (transaction.items || []).map((it) => ({
      description: it.description || "",
      amountInput: paiseToRupeesInput(it.amount_paise),
    }))
  );
  const [auditNote, setAuditNote] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const previewTotalPaise = items.reduce((sum, it) => {
    const p = parseRupeesToPaise(it.amountInput);
    return p !== null ? sum + p : sum;
  }, 0);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);

    if (reason.trim().length < 3) {
      setError({
        code: "VALIDATION_ERROR",
        message: "Reason for edit must be at least 3 characters.",
      });
      return;
    }

    if (items.length === 0) {
      setError({
        code: "VALIDATION_ERROR",
        message: "Transaction must have at least one item.",
      });
      return;
    }

    const parsedItems = [];
    for (const it of items) {
      const paise = parseRupeesToPaise(it.amountInput);
      if (paise === null) {
        setError({
          code: "VALIDATION_ERROR",
          message: "All items must have valid positive rupee amounts.",
        });
        return;
      }
      parsedItems.push({
        description: it.description.trim() || null,
        amount_paise: paise,
      });
    }

    setSaving(true);
    try {
      const res = await editTransaction(transaction.id, {
        items: parsedItems,
        transaction_date: txDate.trim(),
        audit_note: auditNote.trim() || null,
        reason: reason.trim(),
      });
      addToast("Transaction corrected via void-and-replace.", "success");
      onSaved(res);
    } catch (err) {
      setError({
        code: err.code || "EDIT_FAILED",
        message: err.message || "Could not edit transaction.",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={`Edit Confirmed Transaction #${transaction.id}`}
      subtitle="Uses void-and-replace: voids old entry and inserts a corrected active row."
      maxWidth="max-w-lg"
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

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-slate-700">
            Transaction Date
          </label>
          <input
            type="date"
            value={txDate}
            onChange={(e) => setTxDate(e.target.value)}
            className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium text-slate-700">Items</label>
            <button
              type="button"
              onClick={() =>
                setItems((prev) => [...prev, { description: "", amountInput: "" }])
              }
              className="min-h-[36px] px-2 text-xs font-medium text-indigo-600 hover:text-indigo-800"
            >
              + Add item
            </button>
          </div>
          <div className="mt-2 space-y-2">
            {items.map((it, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="text"
                  placeholder="Description"
                  value={it.description}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, description: e.target.value } : row
                      )
                    )
                  }
                  className="min-h-[44px] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
                />
                <input
                  type="text"
                  placeholder="0"
                  value={it.amountInput}
                  onChange={(e) =>
                    setItems((prev) =>
                      prev.map((row, i) =>
                        i === idx ? { ...row, amountInput: e.target.value } : row
                      )
                    )
                  }
                  className="min-h-[44px] w-28 rounded-lg border border-slate-300 px-3 py-1.5 text-right text-sm"
                />
                {items.length > 1 && (
                  <button
                    type="button"
                    aria-label="Remove item"
                    onClick={() =>
                      setItems((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 text-xs text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                  >
                    ✕
                  </button>
                )}
              </div>
            ))}
          </div>
          <p className="mt-2 text-right text-xs font-semibold text-slate-700">
            New Total: {formatPaise(previewTotalPaise)}
          </p>
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700">
            Reason for Correction * (min 3 chars)
          </label>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Fixed misread item amount"
            className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700">
            Optional Audit Note
          </label>
          <input
            type="text"
            value={auditNote}
            onChange={(e) => setAuditNote(e.target.value)}
            placeholder="Additional context"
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
