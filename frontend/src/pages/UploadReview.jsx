import { useEffect, useRef, useState } from "react";
import {
  confirmDocument,
  fetchAuthorizedBlobUrl,
  getCustomers,
  getDocumentImageUrl,
  loadSampleDocument,
  uploadDocument,
  verifyDocument,
} from "../api/client.js";
import CameraModal from "../components/CameraModal.jsx";
import { useToast } from "../components/Toast.jsx";
import {
  formatPaise,
  paiseToRupeesInput,
  parseRupeesToPaise,
} from "../utils/money.js";

function initRowDraft(row) {
  const exact = row.suggested_matches?.exact_match || null;
  const items = (row.items || []).map((item) => ({
    description: item.description ?? "",
    amountInput:
      item.amount_paise !== null && item.amount_paise !== undefined
        ? paiseToRupeesInput(item.amount_paise)
        : (item.amount_text || "").replace(/^(?:₹|rs\.?|inr)\s*/i, "").trim(),
  }));

  return {
    id: row.id,
    rowIndex: row.row_index,
    status: row.status,
    action: row.is_repayment_like ? "reject" : "approve",
    removed: false,
    customerName: row.customer_name_raw ?? "",
    entryDate: row.entry_date ?? "",
    entryDateRaw: row.entry_date_raw ?? "",
    writtenTotalInput:
      row.written_total_paise !== null && row.written_total_paise !== undefined
        ? paiseToRupeesInput(row.written_total_paise)
        : "",
    items,
    writtenTotalPaise: row.written_total_paise,
    uncertainFields: row.uncertain_fields || [],
    warnings: row.warnings || [],
    isRepaymentLike: Boolean(row.is_repayment_like),
    suggestedMatches: row.suggested_matches || {
      match_type: "none",
      exact_match: null,
      possible_matches: [],
    },
    customerMode: exact ? "existing" : "new",
    customerId: exact ? exact.id : null,
    acknowledgedWarning: false,
    auditNote: "",
  };
}

function computeDraftTotalPaise(items) {
  let total = 0;
  for (const item of items) {
    const p = parseRupeesToPaise(item.amountInput);
    if (p !== null) total += p;
  }
  return total;
}

function hasUncertainField(uncertainFields, prefix) {
  return uncertainFields.some((f) => f.includes(prefix));
}

function buildVerifyPayload(drafts) {
  return {
    rows: drafts.map((d) => ({
      extracted_transaction_id: d.id,
      action: d.removed || d.action === "reject" ? "reject" : "approve",
      edited_customer_name: d.customerName.trim() || null,
      edited_date: d.entryDate.trim() || null,
      edited_written_total_text: d.writtenTotalInput.trim(),
      edited_items: d.items.map((item) => ({
        description: item.description.trim() || null,
        amount_text: item.amountInput.trim() || null,
        amount_paise: parseRupeesToPaise(item.amountInput),
      })),
      customer_id: d.customerMode === "existing" ? d.customerId : null,
    })),
  };
}

export default function UploadReview() {
  const { addToast } = useToast();
  const [docData, setDocData] = useState(null);
  const [drafts, setDrafts] = useState([]);
  const [allCustomers, setAllCustomers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState(null);
  const [confirmResult, setConfirmResult] = useState(null);
  const [zoomed, setZoomed] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [lastRemovedId, setLastRemovedId] = useState(null);
  const [imageBlobUrl, setImageBlobUrl] = useState(null);
  const verifyTimerRef = useRef(null);
  const skipNextVerifyRef = useRef(false);

  useEffect(() => {
    if (!docData?.id) {
      setImageBlobUrl(null);
      return undefined;
    }
    let active = true;
    let createdUrl = null;
    fetchAuthorizedBlobUrl(getDocumentImageUrl(docData.id))
      .then((url) => {
        if (!active) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setImageBlobUrl(url);
      })
      .catch(() => {
        if (active) setImageBlobUrl(null);
      });
    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [docData?.id]);

  useEffect(() => {
    getCustomers()
      .then((list) => setAllCustomers(list || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!docData || docData.status === "confirmed" || drafts.length === 0) {
      return;
    }
    if (skipNextVerifyRef.current) {
      skipNextVerifyRef.current = false;
      return;
    }

    if (verifyTimerRef.current) {
      clearTimeout(verifyTimerRef.current);
    }

    const docId = docData.id;
    const payload = buildVerifyPayload(drafts);
    verifyTimerRef.current = setTimeout(() => {
      verifyDocument(docId, payload)
        .then((res) => {
          const map = new Map(
            (res.rows || []).map((r) => [r.extracted_transaction_id, r])
          );
          skipNextVerifyRef.current = true;
          setDrafts((prev) =>
            prev.map((d) => {
              const updated = map.get(d.id);
              if (!updated) return d;
              const prevCodes = d.warnings.map((w) => w.code).join(",");
              const nextCodes = (updated.warnings || [])
                .map((w) => w.code)
                .join(",");
              return {
                ...d,
                warnings: updated.warnings || [],
                uncertainFields: updated.uncertain_fields || [],
                writtenTotalPaise: updated.written_total_paise,
                acknowledgedWarning:
                  prevCodes === nextCodes ? d.acknowledgedWarning : false,
              };
            })
          );
        })
        .catch(() => {});
    }, 400);

    return () => {
      if (verifyTimerRef.current) clearTimeout(verifyTimerRef.current);
    };
  }, [drafts, docData]);

  function hydrateDocument(response) {
    skipNextVerifyRef.current = true;
    setDocData(response.document);
    setDrafts((response.rows || []).map(initRowDraft));
    setConfirmResult(null);
    setZoomed(false);
    setLastRemovedId(null);
  }

  async function handleFileUpload(file) {
    if (!file) return;
    setError(null);
    setConfirmResult(null);
    setLoading(true);
    try {
      const res = await uploadDocument(file);
      hydrateDocument(res);
    } catch (err) {
      setError({
        code: err.code || "UPLOAD_FAILED",
        message: err.message || "Failed to process uploaded image.",
      });
    } finally {
      setLoading(false);
    }
  }

  async function handleLoadSample() {
    setError(null);
    setConfirmResult(null);
    setLoading(true);
    try {
      const res = await loadSampleDocument();
      hydrateDocument(res);
    } catch (err) {
      setError({
        code: err.code || "SAMPLE_FAILED",
        message: err.message || "Failed to load demo sample.",
      });
    } finally {
      setLoading(false);
    }
  }

  function updateDraft(rowId, updater) {
    setDrafts((prev) =>
      prev.map((d) => (d.id === rowId ? updater(d) : d))
    );
  }

  function handleRemoveRow(rowId) {
    updateDraft(rowId, (d) => ({ ...d, removed: true, action: "reject" }));
    setLastRemovedId(rowId);
    addToast("Row removed from import (will be rejected).", "info");
  }

  function handleUndoRemove(rowId) {
    updateDraft(rowId, (d) => ({ ...d, removed: false, action: "approve" }));
    setLastRemovedId(null);
  }

  function handleDrop(e) {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFileUpload(file);
  }

  const isAlreadyConfirmed = docData?.status === "confirmed";

  const canSubmitConfirm =
    docData &&
    !isAlreadyConfirmed &&
    !confirming &&
    drafts.length > 0 &&
    drafts.every((d) => {
      if (d.removed || d.action === "reject") return true;
      if (d.items.length === 0) return false;
      if (d.warnings.length > 0 && !d.acknowledgedWarning) return false;
      if (d.customerMode === "existing" && !d.customerId) return false;
      if (d.customerMode === "new" && !d.customerName.trim()) return false;
      if (!d.entryDate.trim()) return false;
      if (computeDraftTotalPaise(d.items) <= 0) return false;
      return true;
    });

  async function handleConfirmSubmit() {
    if (!docData || !canSubmitConfirm) return;
    setError(null);
    setConfirming(true);

    const payload = {
      rows: drafts.map((d) => {
        if (d.removed || d.action === "reject") {
          return {
            extracted_transaction_id: d.id,
            action: "reject",
          };
        }
        return {
          extracted_transaction_id: d.id,
          action: "approve",
          edited_customer_name: d.customerName.trim(),
          edited_date: d.entryDate.trim(),
          edited_written_total_text: d.writtenTotalInput.trim(),
          edited_items: d.items.map((item) => ({
            description: item.description.trim() || null,
            amount_text: item.amountInput.trim() || null,
            amount_paise: parseRupeesToPaise(item.amountInput),
          })),
          customer_id: d.customerMode === "existing" ? d.customerId : null,
          create_customer: d.customerMode === "new",
          acknowledged_warnings: d.acknowledgedWarning
            ? d.warnings.map((w) => w.code)
            : [],
          audit_note: d.auditNote.trim() || null,
        };
      }),
    };

    try {
      const res = await confirmDocument(docData.id, payload);
      const approvedCount = drafts.filter(
        (d) => !d.removed && d.action === "approve"
      ).length;
      const rejectedCount = drafts.filter(
        (d) => d.removed || d.action === "reject"
      ).length;
      skipNextVerifyRef.current = true;
      setDocData(res.document);
      setDrafts((res.rows || []).map(initRowDraft));
      setConfirmResult({ approvedCount, rejectedCount });
      setLastRemovedId(null);
      addToast("Reviewed rows confirmed and posted to ledger.", "success");
      getCustomers()
        .then((list) => setAllCustomers(list || []))
        .catch(() => {});
    } catch (err) {
      setError({
        code: err.code || "CONFIRM_FAILED",
        message: err.message || "Could not confirm reviewed rows.",
      });
    } finally {
      setConfirming(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Upload / Sample Controls */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Scan &amp; Review Khata Page
            </h2>
            <p className="text-sm text-slate-500">
              Upload a handwritten khata photo (JPEG, PNG, WebP) or load the
              offline demo sample.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setCameraOpen(true)}
              disabled={loading}
              className="min-h-[44px] rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-700 disabled:opacity-50"
            >
              Take Photo
            </button>
            <label className="flex min-h-[44px] cursor-pointer items-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50">
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="hidden"
                disabled={loading}
                onChange={(e) => handleFileUpload(e.target.files?.[0])}
              />
              Native Camera
            </label>
            <button
              type="button"
              onClick={handleLoadSample}
              disabled={loading}
              className="min-h-[44px] rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-900 transition hover:bg-amber-100 disabled:opacity-50"
            >
              Load Sample Khata
            </button>
            {docData && (
              <button
                type="button"
                onClick={() => {
                  setDocData(null);
                  setDrafts([]);
                  setConfirmResult(null);
                  setError(null);
                  setLastRemovedId(null);
                }}
                className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                New Scan
              </button>
            )}
          </div>
        </div>

        {!docData && (
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={handleDrop}
            className={`mt-4 flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition ${
              dragActive
                ? "border-indigo-500 bg-indigo-50/60"
                : "border-slate-300 bg-slate-50/60 hover:border-indigo-400 hover:bg-slate-50"
            }`}
          >
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              disabled={loading}
              onChange={(e) => handleFileUpload(e.target.files?.[0])}
            />
            <span className="text-sm font-semibold text-slate-800">
              {loading
                ? "Extracting handwritten entries..."
                : "Click to choose a khata image or drag and drop"}
            </span>
            <span className="mt-1 text-xs text-slate-500">
              Supports JPEG, PNG, and WebP (max 10 MB)
            </span>
          </label>
        )}

        {loading && docData && (
          <div className="mt-4 rounded-lg bg-indigo-50 px-4 py-3 text-sm font-medium text-indigo-800">
            Processing khata page...
          </div>
        )}
      </section>

      {/* Error Banner */}
      {error && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
        >
          <span className="font-semibold">{error.code}:</span> {error.message}
        </div>
      )}

      {/* Demo Sample Banner */}
      {docData?.is_sample && (
        <div className="rounded-xl border-2 border-amber-400 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-950 shadow-sm">
          DEMO SAMPLE DATA — Not extracted by Gemini. Use this offline sample
          to rehearse math-mismatch audit, uncertain digit review, and customer
          matching.
        </div>
      )}

      {/* Undo Removed Row Banner */}
      {lastRemovedId !== null && !isAlreadyConfirmed && (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm shadow-sm">
          <span className="text-slate-700">
            Row removed from import (marked rejected).
          </span>
          <button
            type="button"
            onClick={() => handleUndoRemove(lastRemovedId)}
            className="min-h-[36px] rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            Undo Remove
          </button>
        </div>
      )}

      {/* Success Banner */}
      {confirmResult && (
        <div className="rounded-xl border border-emerald-300 bg-emerald-50 px-4 py-3 text-sm text-emerald-950">
          <span className="font-semibold">Confirmed!</span>{" "}
          {confirmResult.approvedCount} row(s) posted to ledger,{" "}
          {confirmResult.rejectedCount} row(s) rejected. Balances updated.
        </div>
      )}

      {/* Side-by-side Review Workspace */}
      {docData && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          {/* Left: Original Image */}
          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm lg:sticky lg:top-20 lg:self-start">
            <div className="mb-3 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Original Khata Image
                </h3>
                <p className="text-xs text-slate-500">
                  {docData.original_filename} · Document #{docData.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setZoomed((z) => !z)}
                className="min-h-[36px] rounded-lg border border-slate-300 px-3 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {zoomed ? "Fit Width" : "Zoom 150%"}
              </button>
            </div>
            <div className="max-h-[72vh] overflow-auto rounded-lg border border-slate-200 bg-slate-100 p-2">
              {imageBlobUrl ? (
                <img
                  src={imageBlobUrl}
                  alt={docData.original_filename}
                  className={`rounded object-contain transition-transform ${
                    zoomed ? "w-[150%] max-w-none" : "w-full"
                  }`}
                />
              ) : (
                <div className="flex h-48 items-center justify-center text-xs text-slate-500">
                  Loading image...
                </div>
              )}
            </div>
          </div>

          {/* Right: Extracted Rows */}
          <div className="space-y-4">
            {drafts
              .filter((d) => !d.removed)
              .map((draft) => {
                const verifiedPaise = computeDraftTotalPaise(draft.items);
                const writtenPaise = parseRupeesToPaise(draft.writtenTotalInput);
                const diffPaise =
                  writtenPaise !== null
                    ? Math.abs(verifiedPaise - writtenPaise)
                    : 0;
                const hasWarnings = draft.warnings.length > 0;
                const isApproved = draft.action === "approve";
                const nameUncertain =
                  !draft.customerName.trim() ||
                  hasUncertainField(draft.uncertainFields, "customer_name");
                const dateUncertain =
                  !draft.entryDate.trim() ||
                  hasUncertainField(draft.uncertainFields, "entry_date");

                return (
                  <div
                    key={draft.id}
                    className={`rounded-xl border bg-white p-5 shadow-sm transition ${
                      !isApproved
                        ? "border-slate-200 opacity-75"
                        : hasWarnings
                        ? "border-amber-300"
                        : "border-slate-200"
                    }`}
                  >
                    {/* Row Header + Approve/Reject/Remove */}
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700">
                          Row #{draft.rowIndex + 1}
                        </span>
                        {draft.isRepaymentLike && (
                          <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-800">
                            Repayment-like (excluded)
                          </span>
                        )}
                        {isAlreadyConfirmed && (
                          <span className="rounded bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                            {draft.status}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          disabled={isAlreadyConfirmed}
                          onClick={() =>
                            updateDraft(draft.id, (d) => ({
                              ...d,
                              action: "approve",
                            }))
                          }
                          className={`min-h-[36px] rounded-lg px-3 py-1 text-xs font-semibold transition ${
                            isApproved
                              ? "bg-emerald-600 text-white"
                              : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                          } disabled:opacity-50`}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          disabled={isAlreadyConfirmed}
                          onClick={() =>
                            updateDraft(draft.id, (d) => ({
                              ...d,
                              action: "reject",
                            }))
                          }
                          className={`min-h-[36px] rounded-lg px-3 py-1 text-xs font-semibold transition ${
                            !isApproved
                              ? "bg-rose-600 text-white"
                              : "border border-slate-300 bg-white text-slate-700 hover:bg-slate-50"
                          } disabled:opacity-50`}
                        >
                          Reject
                        </button>
                        {!isAlreadyConfirmed && (
                          <button
                            type="button"
                            onClick={() => handleRemoveRow(draft.id)}
                            className="min-h-[36px] rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-rose-700"
                          >
                            Remove Row
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Warning Badges */}
                    {hasWarnings && (
                      <div className="mt-3 space-y-1.5">
                        {draft.warnings.map((w, idx) => (
                          <div
                            key={`${w.code}-${idx}`}
                            className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950"
                          >
                            <span className="font-bold">{w.code}:</span>{" "}
                            {w.message}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Customer Name, Date, Written Total */}
                    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Customer Name
                        </label>
                        <input
                          type="text"
                          disabled={isAlreadyConfirmed || !isApproved}
                          value={draft.customerName}
                          onChange={(e) =>
                            updateDraft(draft.id, (d) => ({
                              ...d,
                              customerName: e.target.value,
                            }))
                          }
                          className={`mt-1 min-h-[44px] w-full rounded-lg border px-3 py-1.5 text-sm ${
                            nameUncertain
                              ? "border-amber-400 bg-amber-50/70"
                              : "border-slate-300 bg-white"
                          } disabled:bg-slate-100`}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Date{" "}
                          {draft.entryDateRaw && (
                            <span className="text-slate-400">
                              ({draft.entryDateRaw})
                            </span>
                          )}
                        </label>
                        <input
                          type="date"
                          disabled={isAlreadyConfirmed || !isApproved}
                          value={draft.entryDate}
                          onChange={(e) =>
                            updateDraft(draft.id, (d) => ({
                              ...d,
                              entryDate: e.target.value,
                            }))
                          }
                          className={`mt-1 min-h-[44px] w-full rounded-lg border px-3 py-1.5 text-sm ${
                            dateUncertain
                              ? "border-amber-400 bg-amber-50/70"
                              : "border-slate-300 bg-white"
                          } disabled:bg-slate-100`}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-600">
                          Paper Written Total (₹)
                        </label>
                        <input
                          type="text"
                          placeholder="Optional"
                          disabled={isAlreadyConfirmed || !isApproved}
                          value={draft.writtenTotalInput}
                          onChange={(e) =>
                            updateDraft(draft.id, (d) => ({
                              ...d,
                              writtenTotalInput: e.target.value,
                            }))
                          }
                          className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-right text-sm disabled:bg-slate-100"
                        />
                      </div>
                    </div>

                    {/* Customer Matching Selector */}
                    {isApproved && (
                      <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-700">
                            Customer Account Decision
                          </span>
                          {draft.suggestedMatches.match_type === "exact" && (
                            <span className="rounded bg-emerald-100 px-2 py-0.5 text-[11px] font-semibold text-emerald-800">
                              Exact match pre-selected
                            </span>
                          )}
                          {draft.suggestedMatches.match_type === "possible" && (
                            <span className="rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
                              Possible matches — choose one or create new
                            </span>
                          )}
                        </div>

                        {draft.suggestedMatches.possible_matches?.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1.5">
                            {draft.suggestedMatches.possible_matches.map((m) => (
                              <button
                                key={m.id}
                                type="button"
                                disabled={isAlreadyConfirmed}
                                onClick={() =>
                                  updateDraft(draft.id, (d) => ({
                                    ...d,
                                    customerMode: "existing",
                                    customerId: m.id,
                                  }))
                                }
                                className={`rounded-md border px-2.5 py-1 text-xs font-medium ${
                                  draft.customerMode === "existing" &&
                                  draft.customerId === m.id
                                    ? "border-indigo-600 bg-indigo-600 text-white"
                                    : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
                                }`}
                              >
                                Link: {m.name}
                              </button>
                            ))}
                          </div>
                        )}

                        <div className="mt-2 flex flex-col gap-2 sm:flex-row sm:items-center">
                          <label className="flex items-center gap-1.5 text-xs text-slate-700">
                            <input
                              type="radio"
                              disabled={isAlreadyConfirmed}
                              checked={draft.customerMode === "new"}
                              onChange={() =>
                                updateDraft(draft.id, (d) => ({
                                  ...d,
                                  customerMode: "new",
                                  customerId: null,
                                }))
                              }
                            />
                            Create new customer ({draft.customerName || "unnamed"})
                          </label>

                          {allCustomers.length > 0 && (
                            <label className="flex items-center gap-1.5 text-xs text-slate-700">
                              <input
                                type="radio"
                                disabled={isAlreadyConfirmed}
                                checked={draft.customerMode === "existing"}
                                onChange={() =>
                                  updateDraft(draft.id, (d) => ({
                                    ...d,
                                    customerMode: "existing",
                                    customerId:
                                      d.customerId || allCustomers[0].id,
                                  }))
                                }
                              />
                              Link existing:
                              <select
                                disabled={
                                  isAlreadyConfirmed ||
                                  draft.customerMode !== "existing"
                                }
                                value={draft.customerId || ""}
                                onChange={(e) =>
                                  updateDraft(draft.id, (d) => ({
                                    ...d,
                                    customerMode: "existing",
                                    customerId: Number(e.target.value),
                                  }))
                                }
                                className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                              >
                                <option value="" disabled>
                                  Select customer...
                                </option>
                                {allCustomers.map((c) => (
                                  <option key={c.id} value={c.id}>
                                    {c.name}
                                  </option>
                                ))}
                              </select>
                            </label>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Line Items */}
                    <div className="mt-4">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-semibold text-slate-700">
                          Line Items ({draft.items.length})
                        </span>
                        {!isAlreadyConfirmed && isApproved && (
                          <button
                            type="button"
                            onClick={() =>
                              updateDraft(draft.id, (d) => ({
                                ...d,
                                items: [
                                  ...d.items,
                                  { description: "", amountInput: "" },
                                ],
                              }))
                            }
                            className="min-h-[36px] px-2 text-xs font-medium text-indigo-600 hover:text-indigo-800"
                          >
                            + Add Item
                          </button>
                        )}
                      </div>

                      {draft.items.length === 0 ? (
                        <div className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
                          A row with zero items cannot be approved. Add an item
                          or click Reject / Remove Row.
                        </div>
                      ) : (
                        <div className="mt-2 space-y-2">
                          {draft.items.map((item, idx) => {
                            const itemUncertain =
                              hasUncertainField(
                                draft.uncertainFields,
                                `items[${idx}]`
                              ) || parseRupeesToPaise(item.amountInput) === null;

                            return (
                              <div key={idx} className="flex items-center gap-2">
                                <input
                                  type="text"
                                  placeholder="Item description"
                                  disabled={isAlreadyConfirmed || !isApproved}
                                  value={item.description}
                                  onChange={(e) =>
                                    updateDraft(draft.id, (d) => ({
                                      ...d,
                                      items: d.items.map((it, i) =>
                                        i === idx
                                          ? { ...it, description: e.target.value }
                                          : it
                                      ),
                                    }))
                                  }
                                  className="min-h-[44px] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm disabled:bg-slate-100"
                                />
                                <div className="relative w-28 sm:w-32">
                                  <span className="pointer-events-none absolute left-2.5 top-3 text-sm text-slate-400">
                                    ₹
                                  </span>
                                  <input
                                    type="text"
                                    placeholder="0"
                                    disabled={isAlreadyConfirmed || !isApproved}
                                    value={item.amountInput}
                                    onChange={(e) =>
                                      updateDraft(draft.id, (d) => ({
                                        ...d,
                                        items: d.items.map((it, i) =>
                                          i === idx
                                            ? { ...it, amountInput: e.target.value }
                                            : it
                                        ),
                                      }))
                                    }
                                    className={`min-h-[44px] w-full rounded-lg border py-1.5 pl-6 pr-2 text-right text-sm ${
                                      itemUncertain
                                        ? "border-amber-400 bg-amber-50/70"
                                        : "border-slate-300 bg-white"
                                    } disabled:bg-slate-100`}
                                  />
                                </div>
                                {!isAlreadyConfirmed && isApproved && (
                                  <button
                                    type="button"
                                    aria-label="Delete item"
                                    onClick={() =>
                                      updateDraft(draft.id, (d) => ({
                                        ...d,
                                        items: d.items.filter(
                                          (_, i) => i !== idx
                                        ),
                                      }))
                                    }
                                    className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-slate-200 text-xs text-slate-500 hover:bg-rose-50 hover:text-rose-700"
                                  >
                                    ✕
                                  </button>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Totals Comparison */}
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs">
                      <div>
                        <span className="text-slate-500">Paper Written:</span>{" "}
                        <span className="font-semibold text-slate-800">
                          {formatPaise(writtenPaise)}
                        </span>
                      </div>
                      {diffPaise > 0 && (
                        <div className="font-semibold text-amber-800">
                          Diff: {formatPaise(diffPaise)}
                        </div>
                      )}
                      <div>
                        <span className="text-slate-500">
                          Calculated (Python/Paise):
                        </span>{" "}
                        <span className="text-sm font-bold text-slate-900">
                          {formatPaise(verifiedPaise)}
                        </span>
                      </div>
                    </div>

                    {/* Audit Note + Warning Acknowledgement */}
                    {isApproved && (
                      <div className="mt-3 space-y-2">
                        <input
                          type="text"
                          placeholder="Optional audit note (e.g., checked with customer)"
                          disabled={isAlreadyConfirmed}
                          value={draft.auditNote}
                          onChange={(e) =>
                            updateDraft(draft.id, (d) => ({
                              ...d,
                              auditNote: e.target.value,
                            }))
                          }
                          className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs disabled:bg-slate-100"
                        />

                        {hasWarnings && !isAlreadyConfirmed && (
                          <label className="flex min-h-[44px] items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950">
                            <input
                              type="checkbox"
                              checked={draft.acknowledgedWarning}
                              onChange={(e) =>
                                updateDraft(draft.id, (d) => ({
                                  ...d,
                                  acknowledgedWarning: e.target.checked,
                                }))
                              }
                            />
                            I have verified this warning and confirmed the item
                            amounts.
                          </label>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

            {/* Sticky Bottom Confirm Bar */}
            <div className="sticky bottom-16 z-20 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white/95 p-4 shadow-lg backdrop-blur md:bottom-4">
              <div className="text-xs text-slate-600">
                <span className="font-semibold text-slate-900">
                  {
                    drafts.filter((d) => !d.removed && d.action === "approve")
                      .length
                  }
                </span>{" "}
                approved ·{" "}
                <span className="font-semibold text-slate-900">
                  {
                    drafts.filter((d) => d.removed || d.action === "reject")
                      .length
                  }
                </span>{" "}
                rejected
              </div>
              <button
                type="button"
                disabled={!canSubmitConfirm}
                onClick={handleConfirmSubmit}
                className="min-h-[44px] rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                {isAlreadyConfirmed
                  ? "Document Confirmed"
                  : confirming
                  ? "Confirming..."
                  : "Confirm Reviewed Rows"}
              </button>
            </div>
          </div>
        </div>
      )}

      {cameraOpen && (
        <CameraModal
          onClose={() => setCameraOpen(false)}
          onCapture={(file) => {
            setCameraOpen(false);
            handleFileUpload(file);
          }}
        />
      )}
    </div>
  );
}
