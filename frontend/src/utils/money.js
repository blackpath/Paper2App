/**
 * Format integer paise as Indian Rupees (e.g., 68000 -> "₹680.00").
 * Uses integer arithmetic only; never uses floating-point division.
 */
export function formatPaise(paise) {
  if (paise === null || paise === undefined || Number.isNaN(Number(paise))) {
    return "—";
  }
  const intPaise = Math.trunc(Number(paise));
  const sign = intPaise < 0 ? "-" : "";
  const absPaise = Math.abs(intPaise);
  const rupees = Math.floor(absPaise / 100);
  const remPaise = absPaise % 100;
  return `${sign}₹${rupees.toLocaleString("en-IN")}.${String(remPaise).padStart(2, "0")}`;
}

/**
 * Format an outstanding balance, displaying negative balances as "credit".
 */
export function formatBalanceWithCredit(paise) {
  if (paise === null || paise === undefined || Number.isNaN(Number(paise))) {
    return "—";
  }
  const intPaise = Math.trunc(Number(paise));
  if (intPaise < 0) {
    return `${formatPaise(Math.abs(intPaise))} credit`;
  }
  return formatPaise(intPaise);
}

/**
 * Convert integer paise to an editable rupees string without floats.
 */
export function paiseToRupeesInput(paise) {
  if (paise === null || paise === undefined) return "";
  const intPaise = Math.trunc(Number(paise));
  if (intPaise <= 0) return "";
  const rupees = Math.floor(intPaise / 100);
  const remPaise = intPaise % 100;
  if (remPaise === 0) return String(rupees);
  return `${rupees}.${String(remPaise).padStart(2, "0")}`;
}

/**
 * Parse a rupee string (e.g. "340", "₹ 1,200.50") into integer paise.
 * Returns null for zero, negative, ambiguous, or unparseable values.
 */
export function parseRupeesToPaise(str) {
  if (str === null || str === undefined) return null;
  let cleaned = String(str).trim();
  if (!cleaned) return null;

  cleaned = cleaned.replace(/^(?:₹|rs\.?|inr)\s*/i, "").trim();
  if (!cleaned || cleaned.startsWith("-")) return null;
  if (/\s/.test(cleaned)) return null;

  cleaned = cleaned.replace(/,/g, "");
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;

  const rupeesPart = Number.parseInt(match[1], 10);
  const paisePart = Number.parseInt((match[2] || "").padEnd(2, "0"), 10);
  const total = rupeesPart * 100 + paisePart;
  return total > 0 ? total : null;
}
