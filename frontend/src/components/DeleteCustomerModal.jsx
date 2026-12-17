import { useEffect, useState } from "react";
import { deleteCustomer, getCustomerDeletePreview } from "../api/client.js";
import { formatBalanceWithCredit } from "../utils/money.js";
import Modal from "./Modal.jsx";
import { useToast } from "./Toast.jsx";

export default function DeleteCustomerModal({ customer, onClose, onDeleted }) {
  const { addToast } = useToast();
  const [preview, setPreview] = useState(null);
  const [loadingPreview, setLoadingPreview] = useState(true);
  const [needsForce, setNeedsForce] = useState(false);
  const [permanentMode, setPermanentMode] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    setLoadingPreview(true);
    getCustomerDeletePreview(customer.id)
      .then((res) => {
        setPreview(res);
        if ((res.transactions || 0) > 0 || (res.payments || 0) > 0) {
          setNeedsForce(true);
        }
      })
      .catch(() => {})
      .finally(() => setLoadingPreview(false));
  }, [customer.id]);

  async function handleArchiveOrDelete() {
    setDeleting(true);
    setError(null);
    try {
      const res = await deleteCustomer(customer.id, { force: needsForce });
      if (res?.archived) {
        addToast(
          `Customer '${customer.name}' archived (ledger history kept).`,
          "success"
        );
      } else {
        addToast(`Customer '${customer.name}' deleted.`, "success");
      }
      onDeleted(customer.id);
    } catch (err) {
      if (err.code === "CUSTOMER_HAS_HISTORY" && !needsForce) {
        setNeedsForce(true);
      } else {
        setError({
          code: err.code || "DELETE_FAILED",
          message: err.message || "Could not delete customer.",
        });
      }
    } finally {
      setDeleting(false);
    }
  }

  async function handlePermanentDelete(e) {
    e.preventDefault();
    if (confirmText !== "DELETE") return;
    setDeleting(true);
    setError(null);
    try {
      await deleteCustomer(customer.id, {
        permanent: true,
        confirm: "DELETE",
      });
      addToast(`Customer '${customer.name}' permanently deleted.`, "success");
      onDeleted(customer.id);
    } catch (err) {
      setError({
        code: err.code || "DELETE_FAILED",
        message: err.message || "Could not permanently delete customer.",
      });
    } finally {
      setDeleting(false);
    }
  }

  const outstandingPaise =
    preview?.outstanding_paise ?? customer.outstanding_balance_paise;
  const balanceText = formatBalanceWithCredit(outstandingPaise);

  return (
    <Modal
      title={
        permanentMode
          ? "Permanently Delete Customer"
          : needsForce
          ? "Archive Customer"
          : "Delete Customer"
      }
      subtitle={`${customer.name} · Outstanding: ${balanceText}`}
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

      {loadingPreview ? (
        <p className="text-sm text-slate-500">Checking customer history...</p>
      ) : permanentMode ? (
        <form onSubmit={handlePermanentDelete} className="space-y-4">
          <div className="rounded-lg border border-rose-300 bg-rose-50 p-3 text-xs text-rose-950">
            <p className="font-semibold">
              This erases this customer&apos;s ledger history and cannot be
              undone.
            </p>
            <p className="mt-1">
              Records to be permanently erased:{" "}
              <strong>{preview?.transactions ?? 0}</strong> transaction(s),{" "}
              <strong>{preview?.payments ?? 0}</strong> payment(s), and
              outstanding balance <strong>{balanceText}</strong>.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Type <strong>DELETE</strong> (case-sensitive) to confirm:
            </label>
            <input
              type="text"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              placeholder="DELETE"
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-rose-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => {
                setPermanentMode(false);
                setConfirmText("");
                setError(null);
              }}
              disabled={deleting}
              className="min-h-[44px] rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Back
            </button>
            <button
              type="submit"
              disabled={deleting || confirmText !== "DELETE"}
              className="min-h-[44px] rounded-lg bg-rose-700 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-800 disabled:cursor-not-allowed disabled:bg-slate-300"
            >
              {deleting ? "Deleting..." : "Erase Permanently"}
            </button>
          </div>
        </form>
      ) : (
        <div className="space-y-4">
          {needsForce ? (
            <p className="text-sm text-slate-700">
              <strong>{customer.name}</strong> has{" "}
              <strong>{preview?.transactions ?? 0}</strong> transaction(s) and{" "}
              <strong>{preview?.payments ?? 0}</strong> payment(s) (Outstanding
              balance: <strong>{balanceText}</strong>). Archiving hides this
              customer from lists and search while keeping all ledger history in
              the database.
            </p>
          ) : (
            <p className="text-sm text-slate-700">
              Delete <strong>{customer.name}</strong> (Outstanding balance:{" "}
              <strong>{balanceText}</strong>)? This customer has no ledger
              history.
            </p>
          )}

          <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              disabled={deleting}
              className="min-h-[44px] rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleArchiveOrDelete}
              disabled={deleting}
              className="min-h-[44px] rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {deleting
                ? "Working..."
                : needsForce
                ? "Archive Customer (Keep History)"
                : "Delete Customer"}
            </button>
          </div>

          <div className="border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setPermanentMode(true)}
              className="min-h-[44px] w-full rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
            >
              Delete permanently (test data only)
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
