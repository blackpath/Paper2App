import { useEffect, useState } from "react";
import { getUpiQr, getWhatsappReminder, updateCustomer } from "../api/client.js";
import { formatPaise } from "../utils/money.js";
import Modal from "./Modal.jsx";
import { useToast } from "./Toast.jsx";

const UPI_DISCLAIMER =
  "Convenience QR only. Confirm receipt in your UPI app before recording a payment.";

function dataUrlToBlob(dataUrl) {
  const parts = dataUrl.split(",");
  const byteString = atob(parts[1] || "");
  const mimeMatch = /data:([^;]+);/.exec(parts[0] || "");
  const mime = mimeMatch ? mimeMatch[1] : "image/png";
  const ab = new ArrayBuffer(byteString.length);
  const ia = new Uint8Array(ab);
  for (let i = 0; i < byteString.length; i += 1) {
    ia[i] = byteString.charCodeAt(i);
  }
  return new Blob([ab], { type: mime });
}

export default function WhatsappModal({
  customer,
  onClose,
  onPhoneUpdated,
  onOpenSettings,
}) {
  const { addToast } = useToast();
  const [data, setData] = useState(null);
  const [messageText, setMessageText] = useState("");
  const [qrData, setQrData] = useState(null);
  const [qrError, setQrError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [phoneInput, setPhoneInput] = useState(customer.phone || "");
  const [savingPhone, setSavingPhone] = useState(false);

  async function fetchReminderAndQr() {
    setLoading(true);
    setError(null);
    setQrError(null);

    try {
      const res = await getWhatsappReminder(customer.id);
      setData(res);
      setMessageText(res.message || "");

      try {
        const qr = await getUpiQr(customer.id);
        setQrData(qr);
      } catch (qErr) {
        setQrData(null);
        setQrError({
          code: qErr.code || "QR_ERROR",
          message: qErr.message || "UPI QR unavailable.",
        });
      }
    } catch (err) {
      setData(null);
      setError({
        code: err.code || "REMINDER_ERROR",
        message: err.message || "Could not prepare WhatsApp reminder.",
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    fetchReminderAndQr();
  }, [customer.id]);

  async function handleSavePhone(e) {
    e.preventDefault();
    setSavingPhone(true);
    setError(null);
    try {
      const updated = await updateCustomer(customer.id, {
        phone: phoneInput.trim(),
      });
      addToast("Customer phone saved.", "success");
      if (onPhoneUpdated) onPhoneUpdated(updated);
      await fetchReminderAndQr();
    } catch (err) {
      setError({
        code: err.code || "INVALID_PHONE",
        message: err.message || "Enter a valid 10-digit Indian mobile number.",
      });
    } finally {
      setSavingPhone(false);
    }
  }

  const canShareFiles = (() => {
    if (!qrData?.qr_data_url || typeof navigator === "undefined") return false;
    if (typeof navigator.canShare !== "function") return false;
    try {
      const blob = dataUrlToBlob(qrData.qr_data_url);
      const file = new File([blob], "upi-qr.png", { type: "image/png" });
      return navigator.canShare({ files: [file] });
    } catch {
      return false;
    }
  })();

  async function handleShareQrAndMessage() {
    if (!qrData?.qr_data_url) return;
    try {
      const blob = dataUrlToBlob(qrData.qr_data_url);
      const file = new File([blob], "upi-qr.png", { type: "image/png" });
      await navigator.share({
        files: [file],
        text: messageText,
      });
    } catch (err) {
      if (err?.name === "AbortError") return;
      addToast("Could not share QR image. Use the download or text option.", "error");
    }
  }

  async function handleCopyQrImage() {
    if (!qrData?.qr_data_url) return;
    if (
      typeof navigator === "undefined" ||
      !navigator.clipboard?.write ||
      typeof ClipboardItem === "undefined"
    ) {
      addToast("Clipboard image copy is not supported in this browser.", "error");
      return;
    }
    try {
      const blob = dataUrlToBlob(qrData.qr_data_url);
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      addToast("QR image copied to clipboard.", "success");
    } catch {
      addToast("Could not copy QR image. Use Download QR PNG instead.", "error");
    }
  }

  const whatsappUrl = data
    ? `https://wa.me/91${data.phone}?text=${encodeURIComponent(messageText)}`
    : "#";

  return (
    <Modal
      title="WhatsApp Reminder & UPI QR"
      subtitle={`${customer.name} · ${formatPaise(customer.outstanding_balance_paise)}`}
      maxWidth="max-w-xl"
      onClose={onClose}
    >
      {loading && (
        <p className="text-sm text-slate-500">Preparing reminder message...</p>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-xs text-red-900"
        >
          <span className="font-bold">{error.code}:</span> {error.message}
        </div>
      )}

      {!loading && error?.code === "INVALID_PHONE" && (
        <form onSubmit={handleSavePhone} className="space-y-3">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Enter 10-digit Indian Mobile Number
            </label>
            <input
              type="tel"
              value={phoneInput}
              onChange={(e) => setPhoneInput(e.target.value)}
              placeholder="e.g. 9876543210"
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingPhone}
              className="min-h-[44px] rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
            >
              {savingPhone ? "Saving..." : "Save & Generate Reminder"}
            </button>
          </div>
        </form>
      )}

      {data && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {/* Left: QR Preview */}
            <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-3 text-center">
              {qrData ? (
                <>
                  <img
                    src={qrData.qr_data_url}
                    alt={`UPI QR for ${customer.name}`}
                    className="h-40 w-40 rounded-lg bg-white p-1.5 shadow-sm"
                  />
                  <p className="mt-2 text-xs font-semibold text-slate-800">
                    {formatPaise(qrData.amount_paise)} · {qrData.shop_name}
                  </p>
                  <p className="mt-1.5 rounded border border-amber-300 bg-amber-50 px-2 py-1 text-[11px] font-medium text-amber-950">
                    {qrData.disclaimer || UPI_DISCLAIMER}
                  </p>
                </>
              ) : (
                <div className="space-y-2 p-2 text-xs text-slate-600">
                  <p>
                    {qrError?.code === "UPI_ID_NOT_CONFIGURED"
                      ? "UPI ID is not configured. You can still send a text-only reminder."
                      : qrError?.message || "UPI QR unavailable."}
                  </p>
                  {qrError?.code === "UPI_ID_NOT_CONFIGURED" && onOpenSettings && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenSettings();
                      }}
                      className="min-h-[44px] rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      Open Shop Settings
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Right: Editable Message */}
            <div className="flex flex-col">
              <label className="block text-xs font-medium text-slate-700">
                Reminder Message (editable)
              </label>
              <textarea
                rows={6}
                value={messageText}
                onChange={(e) => setMessageText(e.target.value)}
                className="mt-1 flex-1 rounded-lg border border-slate-300 p-2.5 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none"
              />
            </div>
          </div>

          <p className="text-xs text-slate-500">
            WhatsApp text opens via click-to-chat (you tap Send yourself), and
            the QR image is shared via your device share sheet or attached
            manually. Nothing is sent automatically.
          </p>

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            {canShareFiles && (
              <button
                type="button"
                onClick={handleShareQrAndMessage}
                className="min-h-[44px] rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
              >
                Share QR + Message
              </button>
            )}

            {!canShareFiles && qrData && (
              <>
                <button
                  type="button"
                  onClick={handleCopyQrImage}
                  className="min-h-[44px] rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Copy QR Image
                </button>
                <a
                  href={qrData.qr_data_url}
                  download={`upi-qr-${customer.id}.png`}
                  className="flex min-h-[44px] items-center rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  Download QR PNG
                </a>
              </>
            )}

            <a
              href={whatsappUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[44px] items-center justify-center rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
            >
              Open WhatsApp (Text)
            </a>
          </div>
        </div>
      )}

      {!loading && error && error.code !== "INVALID_PHONE" && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            Close
          </button>
        </div>
      )}
    </Modal>
  );
}
