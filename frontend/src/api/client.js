const RAW_ENV_API_BASE = (import.meta.env.VITE_API_BASE_URL || "").trim();
export const IS_CONFIG_MISSING = !import.meta.env.DEV && !RAW_ENV_API_BASE;
const API_BASE = (
  RAW_ENV_API_BASE ||
  (import.meta.env.DEV ? "http://localhost:8000/api" : "")
).replace(/\/+$/, "");

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

const ACCESS_CODE_STORAGE_KEY = "paper2app_access_code";

export function getStoredAccessCode() {
  try {
    return sessionStorage.getItem(ACCESS_CODE_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

export function setStoredAccessCode(code) {
  try {
    if (code) {
      sessionStorage.setItem(ACCESS_CODE_STORAGE_KEY, code);
    } else {
      sessionStorage.removeItem(ACCESS_CODE_STORAGE_KEY);
    }
  } catch {
    // sessionStorage unavailable
  }
}

function buildAuthHeaders(extra = {}) {
  const headers = { ...extra };
  const code = getStoredAccessCode();
  if (code) {
    headers["X-Access-Code"] = code;
  }
  return headers;
}

async function request(path, options = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...options,
      headers: buildAuthHeaders(options.headers || {}),
    });
  } catch (err) {
    throw new ApiError(
      0,
      "NETWORK_ERROR",
      "Cannot reach backend server. Ensure FastAPI is running on port 8000."
    );
  }

  let data = null;
  const contentType = response.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    data = await response.json();
  }

  if (!response.ok) {
    const code = data?.error?.code || `HTTP_${response.status}`;
    const message =
      data?.error?.message || response.statusText || "Request failed.";
    if (response.status === 401 && code === "ACCESS_CODE_REQUIRED") {
      window.dispatchEvent(new CustomEvent("paper2app:access-code-required"));
    }
    throw new ApiError(response.status, code, message);
  }

  return data;
}

export async function fetchAuthorizedBlobUrl(url) {
  const response = await fetch(url, { headers: buildAuthHeaders() });
  if (!response.ok) {
    if (response.status === 401) {
      window.dispatchEvent(new CustomEvent("paper2app:access-code-required"));
    }
    throw new ApiError(response.status, `HTTP_${response.status}`, "Failed to load resource.");
  }
  const blob = await response.blob();
  return URL.createObjectURL(blob);
}

export async function downloadAuthorizedCsv(url, filename) {
  const blobUrl = await fetchAuthorizedBlobUrl(url);
  try {
    const a = document.createElement("a");
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    URL.revokeObjectURL(blobUrl);
  }
}

export function uploadDocument(file) {
  const formData = new FormData();
  formData.append("file", file);
  return request("/documents/upload", {
    method: "POST",
    body: formData,
  });
}

export function loadSampleDocument() {
  return request("/documents/sample", {
    method: "POST",
  });
}

export function getDocument(id) {
  return request(`/documents/${id}`);
}

export function getDocumentImageUrl(id) {
  return `${API_BASE}/documents/${id}/image`;
}

export function confirmDocument(id, payload) {
  return request(`/documents/${id}/confirm`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function verifyDocument(id, payload) {
  return request(`/documents/${id}/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function getCustomers(search = "") {
  const trimmed = search.trim();
  const qs = trimmed ? `?search=${encodeURIComponent(trimmed)}` : "";
  return request(`/customers${qs}`);
}

export function getCustomerDetail(id) {
  return request(`/customers/${id}`);
}

export function createPayment(payload) {
  return request("/payments", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function getUpiQr(customerId, amountPaise = null) {
  const qs =
    amountPaise !== null && amountPaise !== undefined
      ? `?amount_paise=${encodeURIComponent(amountPaise)}`
      : "";
  return request(`/customers/${customerId}/upi-qr${qs}`);
}

export function getWhatsappReminder(customerId) {
  return request(`/customers/${customerId}/whatsapp-reminder`);
}

export function createCustomer(payload) {
  return request("/customers", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function updateCustomer(id, payload) {
  return request(`/customers/${id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function getCustomerDeletePreview(id) {
  return request(`/customers/${id}/delete-preview`);
}

export function deleteCustomer(id, options = {}) {
  const { force = false, permanent = false, confirm = "" } =
    typeof options === "boolean" ? { force: options } : options;
  const params = new URLSearchParams();
  if (force) params.set("force", "true");
  if (permanent) params.set("permanent", "true");
  if (confirm) params.set("confirm", confirm);
  const qs = params.toString() ? `?${params.toString()}` : "";
  return request(`/customers/${id}${qs}`, {
    method: "DELETE",
  });
}

export function editTransaction(id, payload) {
  return request(`/transactions/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function voidTransaction(id, payload) {
  return request(`/transactions/${id}/void`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function editPayment(id, payload) {
  return request(`/payments/${id}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function voidPayment(id, payload) {
  return request(`/payments/${id}/void`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function getSettings() {
  return request("/settings");
}

export function updateSettings(payload) {
  return request("/settings", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
}

export function getCustomerStatement(customerId) {
  return request(`/customers/${customerId}/statement`);
}

export function getCustomersCsvUrl() {
  return `${API_BASE}/exports/customers.csv`;
}

export function getCustomerStatementCsvUrl(customerId) {
  return `${API_BASE}/exports/customers/${customerId}/statement.csv`;
}

export function getDashboard() {
  return request("/dashboard");
}
