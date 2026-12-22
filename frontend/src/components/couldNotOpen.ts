// What a tap says when the part of the app it opens could not be downloaded.
import { t } from "../i18n/runtime";
import { showToast } from "./toast";

export const couldNotOpen = (): void => showToast(t("common.openFailed"), "error");
