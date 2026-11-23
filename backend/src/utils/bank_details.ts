const sensitiveBankFields = new Set([
  "accountnumber",
  "iban",
  "routingnumber",
  "swiftcode",
  "biccode",
  "bankcode",
  "externalaccountid",
]);
const hiddenMetadataFields = new Set([
  "createdat",
  "updatedat",
  "deletedat",
  "createdby",
  "updatedby",
  "deletedby",
]);

/** Masks sensitive bank identifiers while preserving at most their last four characters. */
export function maskBankDetails<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => maskBankDetails(item)) as T;
  if (!value || typeof value !== "object") return value;

  const masked: Record<string, unknown> = {};
  for (const [key, fieldValue] of Object.entries(value as Record<string, unknown>)) {
    const normalizedKey = key.replace(/[^a-z0-9]/gi, "").toLowerCase();
    // Do not expose database identifiers or audit metadata in assistant results.
    if (normalizedKey === "id" || normalizedKey.endsWith("id") || hiddenMetadataFields.has(normalizedKey)) continue;
    if (sensitiveBankFields.has(normalizedKey) && fieldValue != null) {
      masked[key] = maskIdentifier(String(fieldValue));
    } else {
      masked[key] = maskBankDetails(fieldValue);
    }
  }
  return masked as T;
}

function maskIdentifier(value: string): string {
  const visible = value.replace(/[^a-z0-9]/gi, "").slice(-4);
  if (!visible) return "xxxx";
  const maskLength = Math.max(3, value.replace(/\s/g, "").length - visible.length);
  return `${"x".repeat(maskLength)}${visible}`;
}
