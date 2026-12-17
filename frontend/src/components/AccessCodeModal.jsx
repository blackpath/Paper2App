import { useState } from "react";
import { getStoredAccessCode, setStoredAccessCode } from "../api/client.js";
import Modal from "./Modal.jsx";

export default function AccessCodeModal({ onClose, onSaved }) {
  const [code, setCode] = useState(getStoredAccessCode());
  const [error, setError] = useState(null);

  function handleSubmit(e) {
    e.preventDefault();
    if (!code.trim()) {
      setError("Please enter the access code.");
      return;
    }
    setStoredAccessCode(code.trim());
    onSaved();
  }

  return (
    <Modal
      title="Access Code Required"
      subtitle="This Paper2App instance is protected by a shared access code."
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-900">
            {error}
          </div>
        )}
        <div>
          <label className="block text-xs font-medium text-slate-700">
            Shared Access Code
          </label>
          <input
            type="password"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            placeholder="Enter access code"
            className="mt-1 min-h-[44px] w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="min-h-[44px] rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
          >
            Continue
          </button>
        </div>
      </form>
    </Modal>
  );
}
