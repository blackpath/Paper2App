import { useEffect, useState } from "react";
import { getCustomerDetail, getCustomers } from "../api/client.js";
import PaymentModal from "../components/PaymentModal.jsx";
import UpiQrModal from "../components/UpiQrModal.jsx";
import WhatsappModal from "../components/WhatsappModal.jsx";
import { formatPaise } from "../utils/money.js";

export default function Customers() {
  const [search, setSearch] = useState("");
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [selectedDetail, setSelectedDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [paymentCustomer, setPaymentCustomer] = useState(null);
  const [qrCustomer, setQrCustomer] = useState(null);
  const [whatsappCustomer, setWhatsappCustomer] = useState(null);

  async function loadCustomers(query = search) {
    setLoading(true);
    setError(null);
    try {
      const list = await getCustomers(query);
      setCustomers(list || []);
    } catch (err) {
      setError({
        code: err.code || "LOAD_FAILED",
        message: err.message || "Could not load customers.",
      });
    } finally {
      setLoading(false);
    }
  }

  async function loadDetail(customerId) {
    setDetailLoading(true);
    try {
      const detail = await getCustomerDetail(customerId);
      setSelectedDetail(detail);
    } catch (err) {
      setError({
        code: err.code || "DETAIL_FAILED",
        message: err.message || "Could not load customer details.",
      });
    } finally {
      setDetailLoading(false);
    }
  }

  useEffect(() => {
    loadCustomers("");
  }, []);

  function handleSearchSubmit(e) {
    e.preventDefault();
    loadCustomers(search);
  }

  function handlePaymentSuccess() {
    const refreshedId = paymentCustomer?.id;
    setPaymentCustomer(null);
    loadCustomers(search);
    if (refreshedId && selectedDetail?.id === refreshedId) {
      loadDetail(refreshedId);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Customers</h2>
          <p className="text-sm text-slate-500">
            Searchable customer accounts, confirmed credit sales, and payments.
          </p>
        </div>

        <form onSubmit={handleSearchSubmit} className="flex gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search customer name..."
            className="w-60 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none"
          />
          <button
            type="submit"
            className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-indigo-700"
          >
            Search
          </button>
        </form>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          <span className="font-semibold">{error.code}:</span> {error.message}
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Customer List */}
        <div className="space-y-3 lg:col-span-7">
          {loading ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
              Loading customers...
            </div>
          ) : customers.length === 0 ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
              No customers found. Confirm a khata page in Scan &amp; Review to
              create customer accounts.
            </div>
          ) : (
            customers.map((c) => {
              const hasDue = c.outstanding_balance_paise > 0;
              const isSelected = selectedDetail?.id === c.id;
              return (
                <div
                  key={c.id}
                  className={`rounded-xl border bg-white p-4 shadow-sm transition ${
                    isSelected
                      ? "border-indigo-500 ring-1 ring-indigo-500"
                      : "border-slate-200"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <h3 className="font-semibold text-slate-900">{c.name}</h3>
                      <p className="text-xs text-slate-500">
                        Phone: {c.phone || "Not added"}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="text-xs text-slate-500">Balance</span>
                      <p
                        className={`text-base font-bold ${
                          hasDue ? "text-amber-700" : "text-emerald-700"
                        }`}
                      >
                        {formatPaise(c.outstanding_balance_paise)}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => loadDetail(c.id)}
                      className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      View
                    </button>
                    <button
                      type="button"
                      disabled={!hasDue}
                      onClick={() => setPaymentCustomer(c)}
                      className="rounded-lg bg-indigo-600 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                    >
                      Record Payment
                    </button>
                    <button
                      type="button"
                      disabled={!hasDue}
                      onClick={() => setQrCustomer(c)}
                      className="rounded-lg border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      UPI QR
                    </button>
                    <button
                      type="button"
                      disabled={!hasDue}
                      onClick={() => setWhatsappCustomer(c)}
                      className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      WhatsApp
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Customer Detail Panel */}
        <div className="lg:col-span-5">
          {detailLoading ? (
            <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
              Loading customer ledger...
            </div>
          ) : !selectedDetail ? (
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-sm text-slate-500">
              Select a customer and click <strong>View</strong> to inspect their
              confirmed transactions and payment history.
            </div>
          ) : (
            <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-start justify-between border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {selectedDetail.name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Phone: {selectedDetail.phone || "Not added"} · Opening:{" "}
                    {formatPaise(selectedDetail.opening_balance_paise)}
                  </p>
                </div>
                <div className="text-right">
                  <span className="text-xs text-slate-500">Outstanding</span>
                  <p className="text-lg font-bold text-slate-900">
                    {formatPaise(selectedDetail.outstanding_balance_paise)}
                  </p>
                </div>
              </div>

              {selectedDetail.outstanding_balance_paise > 0 && (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentCustomer(selectedDetail)}
                    className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    Record Payment
                  </button>
                  <button
                    type="button"
                    onClick={() => setQrCustomer(selectedDetail)}
                    className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Show UPI QR
                  </button>
                  <button
                    type="button"
                    onClick={() => setWhatsappCustomer(selectedDetail)}
                    className="rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                  >
                    WhatsApp Reminder
                  </button>
                </div>
              )}

              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Confirmed Credit Transactions (
                  {selectedDetail.confirmed_transactions.length})
                </h4>
                <div className="mt-2 space-y-2">
                  {selectedDetail.confirmed_transactions.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      No confirmed credit transactions yet.
                    </p>
                  ) : (
                    selectedDetail.confirmed_transactions.map((tx) => (
                      <div
                        key={tx.id}
                        className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
                      >
                        <div className="flex items-center justify-between font-semibold text-slate-900">
                          <span>{tx.transaction_date}</span>
                          <span>{formatPaise(tx.confirmed_total_paise)}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                          <span>Doc #{tx.document_id}</span>
                          <span className="rounded bg-slate-200 px-1.5 py-0.5 text-slate-700">
                            {tx.status}
                          </span>
                          {tx.was_edited && (
                            <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-900">
                              Edited
                            </span>
                          )}
                        </div>
                        {tx.audit_note && (
                          <p className="mt-1 text-[11px] text-slate-600">
                            {tx.audit_note}
                          </p>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Payments History ({selectedDetail.payments.length})
                </h4>
                <div className="mt-2 space-y-2">
                  {selectedDetail.payments.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      No payments recorded yet.
                    </p>
                  ) : (
                    selectedDetail.payments.map((p) => (
                      <div
                        key={p.id}
                        className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
                      >
                        <div className="flex items-center justify-between font-semibold text-slate-900">
                          <span>
                            {p.payment_date} · {p.payment_method.toUpperCase()}
                          </span>
                          <span className="text-emerald-700">
                            -{formatPaise(p.amount_paise)}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500">
                          <span className="rounded bg-slate-200 px-1.5 py-0.5 text-slate-700">
                            {p.status}
                          </span>
                          {p.note && <span>{p.note}</span>}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {paymentCustomer && (
        <PaymentModal
          customer={paymentCustomer}
          onClose={() => setPaymentCustomer(null)}
          onSuccess={handlePaymentSuccess}
        />
      )}
      {qrCustomer && (
        <UpiQrModal
          customer={qrCustomer}
          onClose={() => setQrCustomer(null)}
        />
      )}
      {whatsappCustomer && (
        <WhatsappModal
          customer={whatsappCustomer}
          onClose={() => setWhatsappCustomer(null)}
        />
      )}
    </div>
  );
}
