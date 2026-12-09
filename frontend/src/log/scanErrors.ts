// What a failed scan, barcode lookup or attached-product lookup tells the
// user (UPGRADE_PLAN.md 3.7d1; was in js/scan.js). Backend `detail` text is
// English only by design, so every condition the backend recognises gets this
// app's own localised copy, keyed off the status (and the two headers api.js
// lifts onto the error), never off the text.
import { t } from "../../js/i18n.js";

export interface ApiError {
  message?: string;
  status?: number;
  /** X-AI-Error: capacity | timeout | unusable | failed. */
  aiError?: string | null;
  /** X-AI-Charged: past the daily refund cap, this failure counted. */
  aiCharged?: boolean;
  /** A 429 from this user's daily AI allowance, not the flood limiter. */
  quotaExceeded?: boolean;
}

export function scanErrorMessage(err: ApiError | null | undefined, { describeMode = false } = {}): string {
  // Only a real capacity stop says "at capacity". Every other 503 (a
  // deadline, an unusable answer) was refunded and is worth retrying; one
  // with no cause (an older backend) is far likelier to be one of those.
  if (err?.status === 503) {
    if (err.aiError === "capacity") return t("quota.atCapacity");
    // Past the refund cap a failure stays charged; the usual copy promises
    // it did not count.
    if (err.aiCharged) return t(describeMode ? "scan.aiRetryDescribeCharged" : "scan.aiRetryPhotoCharged");
    return t(describeMode ? "scan.aiRetryDescribe" : "scan.aiRetryPhoto");
  }
  if (err?.status === 422) return t(describeMode ? "scan.couldNotIdentifyDescription" : "scan.couldNotIdentifyPhoto");
  // The daily cap gets its own copy; the flood limiter keeps api.js's
  // already-localised message.
  if (err?.status === 429) {
    if (err.quotaExceeded) return t(describeMode ? "scan.dailyLimitDescribe" : "scan.dailyLimitPhoto");
    return err.message ?? "";
  }
  // A provider chain failing outright is common enough (an outage, an
  // expired key) that raw English in a Romanian UI would read as a bug.
  if (err?.status === 500) return t(describeMode ? "scan.errorGenericDescribe" : "scan.errorGeneric");
  return err?.message || t(describeMode ? "scan.errorGenericDescribe" : "scan.errorGeneric");
}

// 400 is a misread code, 404 an unknown product, 422 a product with no
// nutrition data, 503 Open Food Facts itself failing: distinct causes,
// distinct copy. No status at all means the request never reached the
// backend (a timeout, no signal), and api.js has already worded that one;
// blaming the camera or the lighting for a lost signal is the exact
// misdiagnosis this exists to avoid.
export function barcodeErrorMessage(err: ApiError | null | undefined): string {
  if (err?.status === 404) return t("scan.barcodeNotFound");
  if (err?.status === 503) return t("scan.barcodeServiceUnavailable");
  if (err?.status === 422) return t("scan.barcodeIncompleteData");
  if (err?.status === 400) return t("scan.barcodeReadFailed");
  if (err?.status === 429) return t("scan.barcodeRateLimited");
  if (err?.status === undefined) return err?.message || t("scan.barcodeReadFailed");
  return t("scan.barcodeReadFailed");
}

export function attachErrorMessage(err: ApiError | null | undefined): string {
  if (err?.status === 404) return t("scan.attachNotFound");
  if (err?.status === 503) return t("scan.attachServiceUnavailable");
  if (err?.status === 422) return t("scan.attachIncompleteData");
  return err?.message || t("scan.errorGeneric");
}
