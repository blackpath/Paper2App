import { useState } from "react";
import { deleteCustomer } from "../api/client.js";
import { formatBalanceWithCredit } from "../utils/money.js";
import ConfirmDialog from "./ConfirmDialog.jsx";
import { useToast } from "./Toast.jsx";

export default function DeleteCustomerModal({ customer, onClose, onDeleted }) {
  const { addToast } = useToast();
  const [needsForce, setNeedsForce] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState(null);

  async function handleConfirm() {
    setDeleting(true);
    setError(null);
    try {
      const res = await deleteCustomer(customer.id, needsForce);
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

  const balanceText = formatBalanceWithCredit(customer.outstanding_balance_paise);

  const message = needsForce
    ? `${customer.name} has existing transaction or payment history (Outstanding balance: ${balanceText}). Archiving will hide this customer from lists and search, while keeping all ledger history in the database.`
    : `Delete ${customer.name} (Outstanding balance: ${balanceText})? If they have ledger history, you will be asked to archive them instead so history is kept.`;

  return (
    <ConfirmDialog
      title={needsForce ? "Archive Customer" : "Delete Customer"}
      message={message}
      confirmLabel={needsForce ? "Archive Customer (Keep History)" : "Delete Customer"}
      destructive
      loading={deleting}
      error={error}
      onConfirm={handleConfirm}
      onClose={onClose}
    />
  );
}
