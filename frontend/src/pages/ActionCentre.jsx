import { useEffect, useState } from "react";
import { getCustomers } from "../api/client.js";
import PaymentModal from "../components/PaymentModal.jsx";
import UpiQrModal from "../components/UpiQrModal.jsx";
import WhatsappModal from "../components/WhatsappModal.jsx";
import { formatPaise } from "../utils/money.js";

export default function ActionCentre({ onOpenSettings }) {
  const [customersWithDues, setCustomersWithDues] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [paymentCustomer, setPaymentCustomer] = useState(null);
  const [qrCustomer, setQrCustomer] = useState(null);
  const [whatsappCustomer, setWhatsappCustomer] = useState(null);

  async function loadDues() {
    setLoading(true);
    setError(null);
    try {
      const list = await getCustomers();
      const filtered = (list || [])
        .filter((c) => c.outstanding_balance_paise > 0)
        .sort(
          (a, b) => b.outstanding_balance_paise - a.outstanding_balance_paise
        );
      setCustomersWithDues(filtered);
    } catch (err) {
      setError({
        code: err.code || "LOAD_FAILED",
        message: err.message || "Could not load pending dues.",
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDues();
  }, []);

  const totalPendingPaise = customersWithDues.reduce(
    (sum, c) => sum + c.outstanding_balance_paise,
    0
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">
            Action Centre
          </h2>
          <p className="text-sm text-slate-500">
            Collect pending balances via convenience UPI QR, WhatsApp
            click-to-chat reminders, and payment recording.
          </p>
        </div>
        <div className="rounded-xl bg-amber-50 px-4 py-2.5 text-right ring-1 ring-amber-200">
          <span className="block text-xs font-medium text-amber-800">
            Total Pending Dues ({customersWithDues.length} customer
            {customersWithDues.length === 1 ? "" : "s"})
          </span>
          <span className="text-xl font-bold text-amber-950">
            {formatPaise(totalPendingPaise)}
          </span>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          <span className="font-semibold">{error.code}:</span> {error.message}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
          Loading customers with dues...
        </div>
      ) : customersWithDues.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          All customer accounts are settled (₹0.00 due).
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {customersWithDues.map((c) => (
            <div
              key={c.id}
              className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="truncate text-base font-semibold text-slate-900">
                    {c.name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Phone: {c.phone || "Not added"}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <span className="text-xs text-slate-500">Due</span>
                  <p className="text-lg font-bold text-amber-700">
                    {formatPaise(c.outstanding_balance_paise)}
                  </p>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setPaymentCustomer(c)}
                  className="min-h-[44px] rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                >
                  Record Payment
                </button>
                <button
                  type="button"
                  onClick={() => setQrCustomer(c)}
                  className="min-h-[44px] rounded-lg border border-slate-300 px-3.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  UPI QR
                </button>
                <button
                  type="button"
                  onClick={() => setWhatsappCustomer(c)}
                  className="min-h-[44px] rounded-lg border border-emerald-300 bg-emerald-50 px-3.5 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                >
                  WhatsApp Reminder
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {paymentCustomer && (
        <PaymentModal
          customer={paymentCustomer}
          onClose={() => setPaymentCustomer(null)}
          onSuccess={() => {
            setPaymentCustomer(null);
            loadDues();
          }}
        />
      )}
      {qrCustomer && (
        <UpiQrModal
          customer={qrCustomer}
          onClose={() => setQrCustomer(null)}
          onOpenSettings={onOpenSettings}
        />
      )}
      {whatsappCustomer && (
        <WhatsappModal
          customer={whatsappCustomer}
          onClose={() => setWhatsappCustomer(null)}
          onPhoneUpdated={loadDues}
          onOpenSettings={onOpenSettings}
        />
      )}
    </div>
  );
}
