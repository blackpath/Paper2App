import { useEffect, useState } from "react";
import {
  downloadAuthorizedCsv,
  getCustomerDetail,
  getCustomers,
  getCustomersCsvUrl,
} from "../api/client.js";
import CustomerFormModal from "../components/CustomerFormModal.jsx";
import DeleteCustomerModal from "../components/DeleteCustomerModal.jsx";
import EditPaymentModal from "../components/EditPaymentModal.jsx";
import EditTransactionModal from "../components/EditTransactionModal.jsx";
import PaymentModal from "../components/PaymentModal.jsx";
import StatementModal from "../components/StatementModal.jsx";
import UpiQrModal from "../components/UpiQrModal.jsx";
import VoidModal from "../components/VoidModal.jsx";
import WhatsappModal from "../components/WhatsappModal.jsx";
import { formatBalanceWithCredit, formatPaise } from "../utils/money.js";

export default function Customers({ onOpenSettings }) {
  const [search, setSearch] = useState("");
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [selectedDetail, setSelectedDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [paymentCustomer, setPaymentCustomer] = useState(null);
  const [qrCustomer, setQrCustomer] = useState(null);
  const [whatsappCustomer, setWhatsappCustomer] = useState(null);
  const [editingTx, setEditingTx] = useState(null);
  const [editingPayment, setEditingPayment] = useState(null);
  const [voidTarget, setVoidTarget] = useState(null);
  const [addCustomerOpen, setAddCustomerOpen] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState(null);
  const [deletingCustomer, setDeletingCustomer] = useState(null);
  const [statementCustomer, setStatementCustomer] = useState(null);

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

  function refreshAll() {
    loadCustomers(search);
    if (selectedDetail?.id) {
      loadDetail(selectedDetail.id);
    }
  }

  // Map voided record IDs -> replacement IDs for "corrected by #id" links
  const txCorrectedBy = new Map();
  const paymentCorrectedBy = new Map();
  if (selectedDetail) {
    for (const tx of selectedDetail.confirmed_transactions) {
      if (tx.corrects_transaction_id) {
        txCorrectedBy.set(tx.corrects_transaction_id, tx.id);
      }
    }
    for (const p of selectedDetail.payments) {
      if (p.corrects_payment_id) {
        paymentCorrectedBy.set(p.corrects_payment_id, p.id);
      }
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

        <div className="flex flex-wrap gap-2">
          <form onSubmit={handleSearchSubmit} className="flex flex-1 gap-2">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search customer name..."
              className="min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm focus:border-indigo-500 focus:outline-none sm:w-56"
            />
            <button
              type="submit"
              className="min-h-[44px] shrink-0 rounded-lg border border-slate-300 bg-white px-4 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Search
            </button>
          </form>
          <button
            type="button"
            onClick={() =>
              downloadAuthorizedCsv(getCustomersCsvUrl(), "customers.csv").catch(
                () => {}
              )
            }
            className="min-h-[44px] shrink-0 rounded-lg border border-slate-300 bg-white px-3.5 py-1.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => setAddCustomerOpen(true)}
            className="min-h-[44px] shrink-0 rounded-lg bg-indigo-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            + Add Customer
          </button>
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

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Customer List */}
        <div className="space-y-3 lg:col-span-6">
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
              const isCredit = c.outstanding_balance_paise < 0;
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
                    <div className="min-w-0">
                      <h3 className="truncate font-semibold text-slate-900">
                        {c.name}
                      </h3>
                      <p className="text-xs text-slate-500">
                        Phone: {c.phone || "Not added"}
                      </p>
                    </div>
                    <div className="text-right">
                      <span className="text-xs text-slate-500">Balance</span>
                      <p
                        className={`text-base font-bold ${
                          hasDue
                            ? "text-amber-700"
                            : isCredit
                            ? "text-indigo-700"
                            : "text-emerald-700"
                        }`}
                      >
                        {formatBalanceWithCredit(c.outstanding_balance_paise)}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => loadDetail(c.id)}
                      className="min-h-[44px] rounded-lg border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      View
                    </button>
                    <button
                      type="button"
                      disabled={!hasDue}
                      onClick={() => setPaymentCustomer(c)}
                      className="min-h-[44px] rounded-lg bg-indigo-600 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400"
                    >
                      Record Payment
                    </button>
                    <button
                      type="button"
                      disabled={!hasDue}
                      onClick={() => setQrCustomer(c)}
                      className="min-h-[44px] rounded-lg border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      UPI QR
                    </button>
                    <button
                      type="button"
                      disabled={!hasDue}
                      onClick={() => setWhatsappCustomer(c)}
                      className="min-h-[44px] rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-medium text-emerald-800 hover:bg-emerald-100 disabled:cursor-not-allowed disabled:opacity-40"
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
        <div className="lg:col-span-6">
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
              <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {selectedDetail.name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    Phone: {selectedDetail.phone || "Not added"} · Opening:{" "}
                    {formatPaise(selectedDetail.opening_balance_paise)}
                  </p>
                  {selectedDetail.notes && (
                    <p className="mt-1 text-xs text-slate-600">
                      Notes: {selectedDetail.notes}
                    </p>
                  )}
                </div>
                <div className="text-right">
                  <span className="text-xs text-slate-500">Outstanding</span>
                  <p
                    className={`text-lg font-bold ${
                      selectedDetail.outstanding_balance_paise < 0
                        ? "text-indigo-700"
                        : "text-slate-900"
                    }`}
                  >
                    {formatBalanceWithCredit(
                      selectedDetail.outstanding_balance_paise
                    )}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {selectedDetail.outstanding_balance_paise > 0 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setPaymentCustomer(selectedDetail)}
                      className="min-h-[44px] rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      Record Payment
                    </button>
                    <button
                      type="button"
                      onClick={() => setQrCustomer(selectedDetail)}
                      className="min-h-[44px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      Show UPI QR
                    </button>
                    <button
                      type="button"
                      onClick={() => setWhatsappCustomer(selectedDetail)}
                      className="min-h-[44px] rounded-lg border border-emerald-300 bg-emerald-50 px-3 py-1.5 text-xs font-medium text-emerald-800 hover:bg-emerald-100"
                    >
                      WhatsApp Reminder
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setStatementCustomer(selectedDetail)}
                  className="min-h-[44px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Statement
                </button>
                <button
                  type="button"
                  onClick={() => setEditingCustomer(selectedDetail)}
                  className="min-h-[44px] rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Edit Customer
                </button>
                <button
                  type="button"
                  onClick={() => setDeletingCustomer(selectedDetail)}
                  className="min-h-[44px] rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
                >
                  Delete / Archive
                </button>
              </div>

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
                    selectedDetail.confirmed_transactions.map((tx) => {
                      const isVoided = tx.status === "voided";
                      const replacementId = txCorrectedBy.get(tx.id);
                      return (
                        <div
                          key={tx.id}
                          className={`rounded-lg border p-3 text-xs ${
                            isVoided
                              ? "border-slate-200 bg-slate-100 text-slate-400"
                              : "border-slate-200 bg-slate-50 text-slate-800"
                          }`}
                        >
                          <div className="flex items-center justify-between font-semibold">
                            <span className={isVoided ? "line-through" : ""}>
                              #{tx.id} · {tx.transaction_date}
                            </span>
                            <span className={isVoided ? "line-through" : ""}>
                              {formatPaise(tx.confirmed_total_paise)}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span>Doc #{tx.document_id}</span>
                            <span
                              className={`rounded px-1.5 py-0.5 ${
                                isVoided
                                  ? "bg-slate-200 text-slate-600"
                                  : "bg-emerald-100 text-emerald-800"
                              }`}
                            >
                              {tx.status}
                            </span>
                            {tx.was_edited && (
                              <span className="rounded bg-amber-100 px-1.5 py-0.5 font-medium text-amber-900">
                                Edited
                              </span>
                            )}
                            {tx.corrects_transaction_id && (
                              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-indigo-700">
                                corrects #{tx.corrects_transaction_id}
                              </span>
                            )}
                            {replacementId && (
                              <span className="rounded bg-slate-200 px-1.5 py-0.5 text-slate-700">
                                corrected by #{replacementId}
                              </span>
                            )}
                          </div>
                          {tx.void_reason && (
                            <p className="mt-1 text-[11px] text-rose-700">
                              Void reason: {tx.void_reason}
                            </p>
                          )}
                          {tx.audit_note && (
                            <p className="mt-1 text-[11px] opacity-80">
                              {tx.audit_note}
                            </p>
                          )}
                          {!isVoided && (
                            <div className="mt-2 flex gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingTx(tx)}
                                className="min-h-[36px] rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setVoidTarget({
                                    kind: "transaction",
                                    id: tx.id,
                                    label: `Transaction #${tx.id} (${formatPaise(
                                      tx.confirmed_total_paise
                                    )})`,
                                  })
                                }
                                className="min-h-[36px] rounded border border-rose-200 bg-white px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                              >
                                Void
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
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
                    selectedDetail.payments.map((p) => {
                      const isVoided = p.status === "voided";
                      const replacementId = paymentCorrectedBy.get(p.id);
                      return (
                        <div
                          key={p.id}
                          className={`rounded-lg border p-3 text-xs ${
                            isVoided
                              ? "border-slate-200 bg-slate-100 text-slate-400"
                              : "border-slate-200 bg-slate-50 text-slate-800"
                          }`}
                        >
                          <div className="flex items-center justify-between font-semibold">
                            <span className={isVoided ? "line-through" : ""}>
                              #{p.id} · {p.payment_date} ·{" "}
                              {p.payment_method.toUpperCase()}
                            </span>
                            <span
                              className={
                                isVoided
                                  ? "line-through"
                                  : "text-emerald-700"
                              }
                            >
                              -{formatPaise(p.amount_paise)}
                            </span>
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
                            <span
                              className={`rounded px-1.5 py-0.5 ${
                                isVoided
                                  ? "bg-slate-200 text-slate-600"
                                  : "bg-emerald-100 text-emerald-800"
                              }`}
                            >
                              {p.status}
                            </span>
                            {p.corrects_payment_id && (
                              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-indigo-700">
                                corrects #{p.corrects_payment_id}
                              </span>
                            )}
                            {replacementId && (
                              <span className="rounded bg-slate-200 px-1.5 py-0.5 text-slate-700">
                                corrected by #{replacementId}
                              </span>
                            )}
                            {p.note && <span>{p.note}</span>}
                          </div>
                          {p.void_reason && (
                            <p className="mt-1 text-[11px] text-rose-700">
                              Void reason: {p.void_reason}
                            </p>
                          )}
                          {!isVoided && (
                            <div className="mt-2 flex gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingPayment(p)}
                                className="min-h-[36px] rounded border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-100"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setVoidTarget({
                                    kind: "payment",
                                    id: p.id,
                                    label: `Payment #${p.id} (${formatPaise(
                                      p.amount_paise
                                    )})`,
                                  })
                                }
                                className="min-h-[36px] rounded border border-rose-200 bg-white px-2.5 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                              >
                                Void
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })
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
          onSuccess={() => {
            setPaymentCustomer(null);
            refreshAll();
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
          onPhoneUpdated={refreshAll}
          onOpenSettings={onOpenSettings}
        />
      )}
      {editingTx && (
        <EditTransactionModal
          transaction={editingTx}
          onClose={() => setEditingTx(null)}
          onSaved={() => {
            setEditingTx(null);
            refreshAll();
          }}
        />
      )}
      {editingPayment && (
        <EditPaymentModal
          payment={editingPayment}
          onClose={() => setEditingPayment(null)}
          onSaved={() => {
            setEditingPayment(null);
            refreshAll();
          }}
        />
      )}
      {voidTarget && (
        <VoidModal
          kind={voidTarget.kind}
          recordId={voidTarget.id}
          label={voidTarget.label}
          onClose={() => setVoidTarget(null)}
          onVoided={() => {
            setVoidTarget(null);
            refreshAll();
          }}
        />
      )}
      {addCustomerOpen && (
        <CustomerFormModal
          onClose={() => setAddCustomerOpen(false)}
          onSaved={(created) => {
            setAddCustomerOpen(false);
            loadCustomers(search);
            if (created?.id) loadDetail(created.id);
          }}
        />
      )}
      {editingCustomer && (
        <CustomerFormModal
          customer={editingCustomer}
          onClose={() => setEditingCustomer(null)}
          onSaved={() => {
            setEditingCustomer(null);
            refreshAll();
          }}
        />
      )}
      {deletingCustomer && (
        <DeleteCustomerModal
          customer={deletingCustomer}
          onClose={() => setDeletingCustomer(null)}
          onDeleted={() => {
            setDeletingCustomer(null);
            setSelectedDetail(null);
            loadCustomers(search);
          }}
        />
      )}
      {statementCustomer && (
        <StatementModal
          customer={statementCustomer}
          onClose={() => setStatementCustomer(null)}
        />
      )}
    </div>
  );
}
