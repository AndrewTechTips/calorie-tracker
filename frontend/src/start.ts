// What index.html loads. Nothing can be drawn without words, so the language
// in use is brought first, and the app (main.ts) starts once it is here. The
// app's own files are downloading meanwhile (scripts/first-screen.mjs).
//
// Not an `await` at the top of i18n/runtime.ts: Safari runs a module that
// waits too early when several others import it at once.
import { bringFirstLanguage } from "./i18n/runtime";

void bringFirstLanguage().then(() => import("./main"));
