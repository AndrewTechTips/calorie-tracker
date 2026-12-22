// What a refused request says, in the language on screen. The backend sends a
// `code` (backend/errors.py) next to its own words, which are English only.
// Its tests/test_error_codes.py fails if a code has no text here.
import { type CoreKey, translate, type Vars } from "../i18n/runtime";

const TEXTS = {
  ai_capacity: "quota.atCapacity",
  ai_failed: "apiErrors.aiRetry",
  ai_timeout: "apiErrors.aiRetry",
  ai_unusable: "apiErrors.aiRetry",
  ai_limit_coach_chat: "apiErrors.aiLimitCoach",
  ai_limit_log_correction: "apiErrors.aiLimitCorrection",
  ai_limit_scan: "scan.dailyLimitPhoto",
  ai_limit_scan_describe: "scan.dailyLimitDescribe",
  ai_limit_suggest_meals: "apiErrors.aiLimitSuggest",
  barcode_incomplete: "scan.barcodeIncompleteData",
  barcode_invalid: "scan.barcodeReadFailed",
  barcode_not_found: "scan.barcodeNotFound",
  barcode_unavailable: "scan.barcodeServiceUnavailable",
  date_in_future: "apiErrors.dateInFuture",
  date_too_old: "apiErrors.dateTooOld",
  day_ended: "day.loggingLockedToast",
  food_name_invalid: "apiErrors.foodNameInvalid",
  food_name_taken: "apiErrors.foodNameTaken",
  food_value_invalid: "apiErrors.foodValueInvalid",
  image_too_large: "apiErrors.imageTooLarge",
  image_unreadable: "apiErrors.imageUnreadable",
  invalid_request: "apiErrors.invalid",
  not_food_description: "scan.couldNotIdentifyDescription",
  not_food_name: "apiErrors.notFoodName",
  not_food_photo: "scan.couldNotIdentifyPhoto",
  not_found: "apiErrors.notFound",
  not_set_up: "apiErrors.notSetUp",
  push_no_device: "apiErrors.pushNoDevice",
  push_unavailable: "apiErrors.notSetUp",
  server_busy: "apiErrors.busy",
  server_error: "apiErrors.server",
  session_expired: "api.sessionExpired",
  water_limit: "toast.waterLimitReached",
  weight_needed: "apiErrors.weightNeeded",
} as const satisfies Record<string, CoreKey>;

interface Refusal {
  code?: unknown;
  detail?: unknown;
  values?: Vars;
}

/** `answer` is the body, null when it was not the backend's: a proxy's page. */
export function errorText(status: number, answer: Refusal | null | undefined): string {
  const { code, detail, values } = answer ?? {};
  if (typeof code === "string" && Object.hasOwn(TEXTS, code)) return translate(TEXTS[code as keyof typeof TEXTS], values);
  // A code newer than this app: English is better than nothing.
  if (typeof detail === "string" && detail) return detail;
  if ([502, 503, 504].includes(status)) return translate("apiErrors.busy");
  return translate(status >= 500 ? "apiErrors.server" : "apiErrors.invalid");
}
