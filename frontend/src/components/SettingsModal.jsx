import { useEffect, useState } from "react";
import { getSettings, updateSettings } from "../api/client.js";
import Modal from "./Modal.jsx";
import { useToast } from "./Toast.jsx";

export default function SettingsModal({ onClose, onSaved }) {
  const { addToast } = useToast();
  const [shopName, setShopName] = useState("");
  const [upiId, setUpiId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    getSettings()
      .then((res) => {
        setShopName(res.shop_name || "");
        setUpiId(res.upi_id || "");
      })
      .catch((err) => {
        setError({
          code: err.code || "LOAD_ERROR",
          message: err.message || "Could not load shop settings.",
        });
      })
      .finally(() => setLoading(false));
  }, []);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);

    const trimmedName = shopName.trim();
    if (!trimmedName || trimmedName.length > 60) {
      setError({
        code: "VALIDATION_ERROR",
        message: "Shop name must be between 1 and 60 characters.",
      });
      return;
    }

    setSaving(true);
    try {
      const updated = await updateSettings({
        shop_name: trimmedName,
        upi_id: upiId.trim() || null,
      });
      addToast("Shop settings saved.", "success");
      if (onSaved) onSaved(updated);
      onClose();
    } catch (err) {
      setError({
        code: err.code || "SAVE_ERROR",
        message: err.message || "Could not save shop settings.",
      });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title="Shop Settings"
      subtitle="Configure your shop name and UPI ID for convenience QR codes and reminders."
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

      {loading ? (
        <p className="text-sm text-slate-500">Loading settings...</p>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-slate-700">
              Shop Name (1–60 chars)
            </label>
            <input
              type="text"
              maxLength={60}
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              placeholder="e.g. Sri Lakshmi Kirana"
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700">
              Shop UPI ID
            </label>
            <input
              type="text"
              value={upiId}
              onChange={(e) => setUpiId(e.target.value)}
              placeholder="e.g. name@okaxis"
              className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
            />
            <p className="mt-1 text-xs text-slate-500">
              e.g., name@okaxis, @ybl, @oksbi — routes straight to your bank
              account.
            </p>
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
              {saving ? "Saving..." : "Save Settings"}
            </button>
          </div>
        </form>
      )}
    </Modal>
  );
}
