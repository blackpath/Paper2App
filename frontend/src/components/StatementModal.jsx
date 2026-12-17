import { useEffect, useState } from "react";
import {
  downloadAuthorizedCsv,
  getCustomerStatement,
  getCustomerStatementCsvUrl,
} from "../api/client.js";
import { formatBalanceWithCredit, formatPaise } from "../utils/money.js";
import Modal from "./Modal.jsx";

export default function StatementModal({ customer, onClose }) {
  const [stmt, setStmt] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    setLoading(true);
    setError(null);
    getCustomerStatement(customer.id)
      .then((res) => setStmt(res))
      .catch((err) => {
        setError({
          code: err.code || "STATEMENT_ERROR",
          message: err.message || "Could not load statement.",
        });
      })
      .finally(() => setLoading(false));
  }, [customer.id]);

  return (
    <Modal
      title="Customer Statement"
      subtitle={customer.name}
      maxWidth="max-w-3xl"
      onClose={onClose}
    >
      {loading && (
        <p className="text-sm text-slate-500">Loading statement...</p>
      )}

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900"
        >
          <span className="font-bold">{error.code}:</span> {error.message}
        </div>
      )}

      {stmt && (
        <div className="space-y-4">
          <div className="no-print flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() =>
                downloadAuthorizedCsv(
                  getCustomerStatementCsvUrl(customer.id),
                  `statement-${customer.id}.csv`
                ).catch(() => {})
              }
              className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[44px] rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              Print Statement
            </button>
          </div>

          <div className="printable-statement space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-slate-200 pb-3">
              <div>
                <h4 className="text-base font-bold text-slate-900">
                  {stmt.shop_name}
                </h4>
                <p className="text-sm font-medium text-slate-700">
                  Customer: {stmt.customer.name}
                  {stmt.customer.phone ? ` · ${stmt.customer.phone}` : ""}
                </p>
                <p className="text-xs text-slate-500">
                  Generated: {stmt.generated_at.slice(0, 10)}
                  {stmt.voided_count > 0
                    ? ` · ${stmt.voided_count} voided entry(ies) excluded`
                    : ""}
                </p>
              </div>
              <div className="text-right">
                <span className="text-xs text-slate-500">Closing Balance</span>
                <p className="text-lg font-bold text-slate-900">
                  {formatBalanceWithCredit(stmt.closing_balance_paise)}
                </p>
              </div>
            </div>

            {/* Desktop Table */}
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-slate-500">
                    <th className="py-2 pr-3 font-semibold">Date</th>
                    <th className="py-2 pr-3 font-semibold">Description</th>
                    <th className="py-2 pr-3 text-right font-semibold">
                      Debit
                    </th>
                    <th className="py-2 pr-3 text-right font-semibold">
                      Credit
                    </th>
                    <th className="py-2 text-right font-semibold">Balance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {stmt.entries.map((entry, idx) => (
                    <tr key={idx} className="text-slate-800">
                      <td className="py-2 pr-3 whitespace-nowrap">
                        {entry.date}
                      </td>
                      <td className="py-2 pr-3">{entry.description}</td>
                      <td className="py-2 pr-3 text-right whitespace-nowrap">
                        {entry.debit_paise > 0
                          ? formatPaise(entry.debit_paise)
                          : "—"}
                      </td>
                      <td className="py-2 pr-3 text-right whitespace-nowrap text-emerald-700">
                        {entry.credit_paise > 0
                          ? formatPaise(entry.credit_paise)
                          : "—"}
                      </td>
                      <td className="py-2 text-right font-semibold whitespace-nowrap">
                        {formatBalanceWithCredit(entry.running_balance_paise)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="space-y-2 sm:hidden">
              {stmt.entries.map((entry, idx) => (
                <div
                  key={idx}
                  className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
                >
                  <div className="flex items-center justify-between font-semibold text-slate-900">
                    <span>{entry.date}</span>
                    <span>
                      Bal:{" "}
                      {formatBalanceWithCredit(entry.running_balance_paise)}
                    </span>
                  </div>
                  <p className="mt-1 text-slate-700">{entry.description}</p>
                  <div className="mt-1 flex gap-3 text-[11px] text-slate-600">
                    {entry.debit_paise > 0 && (
                      <span>Debit: {formatPaise(entry.debit_paise)}</span>
                    )}
                    {entry.credit_paise > 0 && (
                      <span className="text-emerald-700">
                        Credit: {formatPaise(entry.credit_paise)}
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <p className="border-t border-slate-200 pt-3 text-[11px] text-slate-500">
              Lists verified khata entries recorded in Paper2App. Not an
              invoice, GST document or audited financial statement.
            </p>
          </div>
        </div>
      )}
    </Modal>
  );
}
