import { useState } from "react";
import { createCustomer, updateCustomer } from "../api/client.js";
import { paiseToRupeesInput, parseRupeesToPaise } from "../utils/money.js";
import Modal from "./Modal.jsx";
import { useToast } from "./Toast.jsx";

export default function CustomerFormModal({ customer = null, onClose, onSaved }) {
  const { addToast } = useToast();
  const isEdit = Boolean(customer);

  const [name, setName] = useState(customer?.name || "");
  const [phone, setPhone] = useState(customer?.phone || "");
  const [openingInput, setOpeningInput] = useState(
    customer ? paiseToRupeesInput(customer.opening_balance_paise) : ""
  );
  const [notes, setNotes] = useState(customer?.notes || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError({ code: "VALIDATION_ERROR", message: "Customer name is required." });
      return;
    }

    let openingPaise = 0;
    if (
      openingInput.trim() &&
      openingInput.trim() !== "0" &&
      openingInput.trim() !== "0.00"
    ) {
      const parsed = parseRupeesToPaise(openingInput);
      if (parsed === null) {
        setError({
          code: "VALIDATION_ERROR",
          message: "Opening balance must be 0 or a valid positive rupee amount.",
        });
        return;
      }
      openingPaise = parsed;
    }

    setSaving(true);
    try {
      let saved;
      if (isEdit) {
        saved = await updateCustomer(customer.id, {
          name: name.trim(),
          phone: phone.trim(),
          opening_balance_paise: openingPaise,
          notes: notes.trim(),
        });
        addToast("Customer updated.", "success");
      } else {
        saved = await createCustomer({
          name: name.trim(),
          phone: phone.trim() || null,
          opening_balance_paise: openingPaise,
          notes: notes.trim() || null,
        });
        addToast("Customer created.", "success");
      }
      onSaved(saved);
    } catch (err) {
      setError({
        code: err.code || "SAVE_FAILED",
        message: err.message || "Could not save customer.",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title={isEdit ? "Edit Customer" : "Add Customer"}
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
            Customer Name *
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Priya Apt 302"
            className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700">
            Phone (10-digit Indian mobile, optional)
          </label>
          <input
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="e.g. 9876543210"
            className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700">
            Opening Balance (₹)
          </label>
          <div className="relative mt-1">
            <span className="pointer-events-none absolute left-3 top-3 text-sm text-slate-400">
              ₹
            </span>
            <input
              type="text"
              value={openingInput}
              onChange={(e) => setOpeningInput(e.target.value)}
              placeholder="0"
              className="min-h-[44px] w-full rounded-lg border border-slate-300 py-2 pl-7 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
          {isEdit && (
            <p className="mt-1 text-[11px] text-slate-500">
              Editable only while the customer has no active transactions or
              payments.
            </p>
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-slate-700">
            Notes (optional)
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Address, landmark, or account notes"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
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
            {saving ? "Saving..." : isEdit ? "Save Changes" : "Create Customer"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
