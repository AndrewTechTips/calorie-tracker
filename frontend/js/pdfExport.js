// PDF data export (Settings → Export data), split out of app.js.
//
// Loaded with a dynamic import() when the user taps Export: this is about
// 1,600 lines that every visitor used to download and parse at boot for an
// action few of them ever take. Moving it out is what paid for the shared
// query cache (UPGRADE_PLAN.md Phase 2.1) inside the first-load budget.
import { archivePdfReport } from "../src/settings/pdfArchive";
import { localDateStr, pad2 } from "../src/lib/dates";

// ---------------------------------------------------------------------------
// Data export — a PDF (replacing the previous CSV) of whatever's still in
// the retained window (or a shorter slice of it), plus the user's full
// measurement history (not subject to that retention window — see
// sql/schema.sql's table comment). Client-side file generation only, via
// jsPDF + jspdf-autotable (SRI-pinned CDN scripts — see index.html); no
// backend endpoint needed beyond the list endpoints that already exist.
//
// Laid out as several distinct, independently-headed tables (one autoTable()
// call per section) rather than one merged table with a `type` column and
// mostly-empty cells depending on that type — every column in a given
// section is actually relevant, instead of blank weight_g/amount_ml/
// weight_kg cells on every row. The trailing Daily Summary section is one
// rolled-up row per calendar day (food totals + fiber + water), since "what
// did I average this week" is the thing this export mostly gets used to
// answer, and every input for it is already in hand from the same fetch
// below. Food/water rows use each entry's own `log_date` (the tz-aware,
// server-computed date — see backend/services/daytime_service.py) rather
// than re-deriving a date from `logged_at` in the browser's local time,
// which could disagree on a borrowed/shared device.
//
// The export has its OWN language toggle (English/Română, next to the range
// picker in Settings), independent of the app's own display language — so a
// report can be generated in either language regardless of what the UI is
// currently showing. Every string below is looked up from PDF_STRINGS by
// that choice, not from i18n.js's t().
//
// Font: jsPDF's built-in standard fonts (Helvetica etc.) only cover the
// WinAnsi/Latin-1 codepage, which is missing Romanian's comma-below
// diacritics (ș/ț) entirely and ă too — those render as blank space with the
// default font, not a fallback glyph. registerPdfFonts() embeds a small,
// hand-subsetted Noto Sans (frontend/js/pdfFonts.js, OFL-licensed) that
// covers the full range this export can ever need, and every doc.text()/
// autoTable() call below explicitly uses it.
// ---------------------------------------------------------------------------
const PDF_FONT = "NotoSans";

async function registerPdfFonts(doc) {
  // pdfFonts.js is a ~110KB module of hand-subsetted base64 font data, used
  // by nothing except this export path — a dynamic import here (rather than
  // a static top-of-file one) means that weight is only ever fetched/parsed
  // when a user actually exports, not on every single page load. addFont/
  // addFileToVFS calls themselves are per-jsPDF-instance state, not global —
  // every new export creates a fresh doc, so this always runs.
  const { NOTO_SANS_BOLD_B64, NOTO_SANS_REGULAR_B64 } = await import("./pdfFonts.js");
  doc.addFileToVFS("NotoSans-Regular.ttf", NOTO_SANS_REGULAR_B64);
  doc.addFont("NotoSans-Regular.ttf", PDF_FONT, "normal");
  doc.addFileToVFS("NotoSans-Bold.ttf", NOTO_SANS_BOLD_B64);
  doc.addFont("NotoSans-Bold.ttf", PDF_FONT, "bold");
  doc.setFont(PDF_FONT, "normal");
}

const PDF_MONTHS = {
  en: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  // Standard Romanian month abbreviations (DEX-style, lowercase) — dates
  // read like "21 iul. 2026", matching how Romanian normally abbreviates
  // months (with a trailing period), rather than reusing the English forms.
  ro: ["ian.", "feb.", "mar.", "apr.", "mai", "iun.", "iul.", "aug.", "sep.", "oct.", "noi.", "dec."],
};

// Deliberately NOT toLocaleDateString: that formats month-vs-day order by
// locale convention (en-US gives "Jul 21, 2026", month first), and the ask
// here is a single explicit order — day, abbreviated month, year — regardless
// of language, e.g. "21 Jul 2026" / "21 iul. 2026".
function formatPdfDate(dateStr, lang) {
  const d = dateStr.length === 10 ? new Date(`${dateStr}T00:00:00`) : new Date(dateStr);
  return `${d.getDate()} ${PDF_MONTHS[lang][d.getMonth()]} ${d.getFullYear()}`;
}

function formatTimeOfDay(isoString) {
  const d = new Date(isoString);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

// Weight/measurements aren't part of the log_date/day-lock system at all
// (see sql/schema.sql's weight_logs comment) — they only ever have
// logged_at, so this is the one place export still derives a date from it.
function formatCalendarDate(isoString) {
  return localDateStr(new Date(isoString));
}

function buildDailySummaryRows(logs, water) {
  const byDate = new Map();
  const dayFor = (dateStr) => {
    if (!byDate.has(dateStr)) {
      byDate.set(dateStr, { date: dateStr, calories: 0, protein: 0, carbs: 0, fats: 0, fiber: 0, water_ml: 0 });
    }
    return byDate.get(dateStr);
  };
  logs.forEach((l) => {
    const day = dayFor(l.log_date);
    day.calories += l.calories;
    day.protein += l.protein;
    day.carbs += l.carbs;
    day.fats += l.fats;
    day.fiber += l.fiber || 0;
  });
  water.forEach((w) => {
    dayFor(w.log_date).water_ml += w.amount_ml;
  });
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

// One decimal everywhere a measurement number is printed (value or delta),
// rather than echoing whatever precision the row happens to carry: the add
// form's own input steps in 0.1 (index.html's #measurement-value), so a
// fixed decimal is never lying about precision — and a column of 82.0 /
// 83.5 / 84.0 aligns on the decimal point, which a mix of "82" and "83.5"
// does not.
function formatMeasurementNumber(value) {
  return Number(value).toFixed(1);
}

// Body measurements are grouped by NAME, not laid out in one flat
// chronological list — the single biggest readability problem the old table
// had. Measurement names are free text taken one at a time (sql/schema.sql's
// body_measurements comment), so a user who measures their waist today,
// their biceps three weeks later and their waist again after that gets those
// two waist readings separated by everything logged in between: comparing
// them means scrolling, holding a number in your head, and finding the next
// row with the same name. Grouping puts every reading of one measurement
// together, in order, so the comparison is just reading down the page.
//
// Grouping key is the trimmed, case-folded name — "Waist" and "waist" are
// the same measurement typed twice and must not split into two groups. It
// deliberately stops there: diacritics are NOT stripped, so "Biceps stang"
// and "Biceps stâng" stay separate, because merging on a fuzzier key would
// silently fold together two names the user may well have meant as
// different things (and a wrong merge produces a wrong delta, which is worse
// than a duplicated group).
function buildMeasurementGroups(measurements) {
  const groups = new Map();
  // Oldest-first, so each group's entries read as a progression and the
  // "latest"/"first" picks below are just the ends of the array. The API
  // returns newest-first (backend/routers/measurements.py's ordering), so
  // this sort is doing real work, not restating what arrived.
  [...measurements]
    .sort((a, b) => new Date(a.logged_at) - new Date(b.logged_at))
    .forEach((m) => {
      const name = (m.name || "").trim();
      const key = name.toLocaleLowerCase();
      if (!groups.has(key)) groups.set(key, { name, entries: [] });
      const group = groups.get(key);
      // Newest spelling wins the group label — if a user switched from
      // "waist" to "Waist", the report shows what they most recently typed.
      group.name = name;
      group.entries.push(m);
    });

  return [...groups.values()]
    .map((group) => {
      const first = group.entries[0];
      const latest = group.entries[group.entries.length - 1];
      // Every delta and the sparkline below are only meaningful while a
      // group's readings share one unit — a cm reading minus an inch reading
      // is a number with no meaning. Mixed units keep the rows (the data is
      // still the user's) and drop only what can't be computed honestly.
      const sameUnit = group.entries.every((m) => m.unit === latest.unit);
      return {
        ...group,
        first,
        latest,
        unit: latest.unit,
        sameUnit,
        totalChange: sameUnit && group.entries.length > 1 ? Number(latest.value) - Number(first.value) : null,
      };
    })
    // Most recently measured first, so what someone is actively tracking
    // leads the section and a name they stopped taking months ago sinks
    // below it instead of holding the top by alphabetical luck. The
    // comparison is on the calendar DAY, not the timestamp: measurements get
    // taken in one sitting, a couple of minutes apart, so ordering same-day
    // groups by their exact clock time would rank them by nothing more than
    // which one got typed into the form first. Within a day, the group with
    // more readings leads — the longest history is the one this section
    // exists to make readable, and a one-off measured on the same morning
    // shouldn't push it down the page.
    .sort(
      (a, b) =>
        formatCalendarDate(b.latest.logged_at).localeCompare(formatCalendarDate(a.latest.logged_at)) ||
        b.entries.length - a.entries.length ||
        a.name.localeCompare(b.name),
    );
}

// Every piece of export copy, keyed by the export's own language toggle —
// not i18n.js's t(), which reflects the app's display language instead.
const PDF_STRINGS = {
  en: {
    subtitle: "Data export",
    reportTitle: "Performance Report",
    eyebrow: "PERSONAL REPORT",
    generated: "Generated",
    range2: "Last 2 days",
    range3: "Last 3 days",
    range7: "Whole week",
    chipEntries: (n) => `${n} ${n === 1 ? "entry" : "entries"} logged`,
    chipActiveDays: (n) => `${n} active ${n === 1 ? "day" : "days"}`,
    summaryLabel: "Report Summary",
    page: (i, n) => `Page ${i} of ${n}`,
    source: { ai: "AI", manual: "Manual", saved_meal: "Saved meal" },
    // sodium: "Na" read as ambiguous shorthand to non-technical users (too
    // easily misread as "N/A") — spelled out in full, matching the exact
    // wording frontend/js/i18n.js already uses for "sodium" elsewhere in the
    // app, for consistency across surfaces even though this dictionary is
    // its own separate one (see PDF_STRINGS's own comment above).
    extras: { fiber: "Fiber", sugar: "Sugar", sodium: "Sodium" },
    workoutFallbackName: "Workout",
    // Copy for one measurement group's header row (name + how many readings
    // + since when + the latest value and its total change).
    measurementGroup: {
      readings: (n) => `${n} ${n === 1 ? "reading" : "readings"}`,
      since: (date) => `since ${date}`,
      latest: "Latest",
      single: "First reading",
    },
    reportSummary: {
      title: "Report Summary",
      avgCalories: "Avg. Calories",
      avgProtein: "Avg. Protein",
      totalWater: "Water Logged",
      weightChange: "Weight Change",
      weightChangeSub: "vs. start of range",
      workoutsLogged: "Workouts",
      daysActive: "Active Days",
      noData: "No data",
      setsLabel: "sets",
    },
    counts: {
      entries: (n) => `${n} ${n === 1 ? "entry" : "entries"}`,
      days: (n) => `${n} ${n === 1 ? "day" : "days"}`,
      sessions: (n, sets) => `${n} ${n === 1 ? "session" : "sessions"} · ${sets} ${sets === 1 ? "set" : "sets"}`,
      // Body Measurements counts two different things — how many distinct
      // measurements are tracked, and how many readings that adds up to —
      // because the section is grouped by name (see buildMeasurementGroups),
      // so "18 entries" alone no longer describes its shape.
      measurements: (groups, n) =>
        `${groups} ${groups === 1 ? "measurement" : "measurements"} · ${n} ${n === 1 ? "reading" : "readings"}`,
    },
    sections: {
      // "Date" dropped from the row head — it's shown once per date-group
      // divider row instead (see buildExportPdf's foodLogBody), not per row.
      food: { title: "Food Log", head: ["Time", "Food", "Weight (g)", "Calories", "Protein (g)", "Carbs (g)", "Fats (g)", "Extras", "Source"] },
      summary: { title: "Daily Summary", head: ["Date", "Calories", "Protein (g)", "Carbs (g)", "Fats (g)", "Fiber (g)", "Water (ml)"] },
      weight: { title: "Body Weight", head: ["Date", "Weight (kg)", "Change"] },
      // "Measurement" is gone from the row head — like Food Log's "Date", it's
      // shown once per group header instead of repeated on every row (see
      // buildMeasurementGroups). "Change" is the step from the reading
      // directly above; "Since start" is the running total against that
      // measurement's own first reading, so a row answers both "what moved
      // this time" and "where am I versus where I began" without arithmetic.
      measurements: { title: "Body Measurements", head: ["Date", "Time", "Value", "Unit", "Change", "Since start"] },
      workouts: { title: "Training Log", head: ["Time", "Exercise", "Set", "Reps", "Weight (kg)", "RPE"] },
    },
  },
  ro: {
    subtitle: "Export de date",
    reportTitle: "Raport de performanță",
    eyebrow: "RAPORT PERSONAL",
    generated: "Generat",
    range2: "Ultimele 2 zile",
    range3: "Ultimele 3 zile",
    range7: "Toată săptămâna",
    chipEntries: (n) => `${n} ${n === 1 ? "aliment înregistrat" : "alimente înregistrate"}`,
    chipActiveDays: (n) => `${n} ${n === 1 ? "zi activă" : "zile active"}`,
    summaryLabel: "Rezumatul raportului",
    page: (i, n) => `Pagina ${i} din ${n}`,
    source: { ai: "AI", manual: "Manual", saved_meal: "Masă salvată" },
    extras: { fiber: "Fibre", sugar: "Zahăr", sodium: "Sodiu" }, // see the en block's comment on sodium above
    workoutFallbackName: "Antrenament",
    measurementGroup: {
      readings: (n) => `${n} ${n === 1 ? "valoare" : "valori"}`,
      since: (date) => `din ${date}`,
      latest: "Ultima",
      single: "Prima valoare",
    },
    reportSummary: {
      title: "Rezumatul raportului",
      avgCalories: "Media calorii",
      avgProtein: "Media proteine",
      totalWater: "Apă înregistrată",
      weightChange: "Schimbare greutate",
      weightChangeSub: "față de începutul intervalului",
      workoutsLogged: "Antrenamente",
      daysActive: "Zile active",
      noData: "Fără date",
      setsLabel: "seturi",
    },
    counts: {
      entries: (n) => `${n} ${n === 1 ? "intrare" : "intrări"}`,
      days: (n) => `${n} ${n === 1 ? "zi" : "zile"}`,
      sessions: (n, sets) => `${n} ${n === 1 ? "sesiune" : "sesiuni"} · ${sets} seturi`,
      measurements: (groups, n) =>
        `${groups} ${groups === 1 ? "măsurătoare" : "măsurători"} · ${n} ${n === 1 ? "valoare" : "valori"}`,
    },
    sections: {
      food: { title: "Jurnal alimentar", head: ["Ora", "Aliment", "Greutate (g)", "Calorii", "Proteine (g)", "Carbohidrați (g)", "Grăsimi (g)", "Detalii", "Sursă"] },
      summary: { title: "Rezumat zilnic", head: ["Data", "Calorii", "Proteine (g)", "Carbohidrați (g)", "Grăsimi (g)", "Fibre (g)", "Apă (ml)"] },
      weight: { title: "Greutate corporală", head: ["Data", "Greutate (kg)", "Schimbare"] },
      measurements: { title: "Măsurători corporale", head: ["Data", "Ora", "Valoare", "Unitate", "Schimbare", "De la început"] },
      workouts: { title: "Jurnal de antrenament", head: ["Ora", "Exercițiu", "Set", "Repetări", "Greutate (kg)", "RPE"] },
    },
  },
};

// ---------------------------------------------------------------------------
// Design tokens for the report — a deliberately distinct "stamped metal
// plate" identity (brass accent + gunmetal header, playing on the app's own
// weights/plates branding) layered on top of the app's real --c-* macro
// colors (css/style.css) for everything data-related, so the report reads as
// premium without inventing a second, disconnected color language for the
// numbers themselves. All hardcoded as RGB arrays, same reason as before:
// jsPDF can't read CSS custom properties at runtime.
// ---------------------------------------------------------------------------
const PDF_INK = [10, 12, 16]; // == css/style.css's --bg
const PDF_INK_2 = [24, 27, 34]; // header gradient's lower endpoint
const PDF_BRASS = [196, 155, 61]; // the report's own signature accent — not in the app's UI, deliberately reserved for this "printed plate" identity
const PDF_BRASS_SOFT = [214, 191, 140];
const PDF_PAPER = [247, 248, 250];
const PDF_PAPER_BORDER = [230, 232, 236];
const PDF_SHADOW = [214, 216, 222]; // faux drop-shadow fill sat behind each KPI card
const PDF_MUTED = [120, 126, 138];
const PDF_TEXT = [26, 28, 34];
const PDF_HAIRLINE = [225, 227, 232];
const PDF_ZEBRA = [248, 249, 251];
const PDF_DIVIDER = [236, 238, 242]; // workout session-divider row fill
// Food Log's date-group divider row fill — same shaded-divider-row mechanic
// as PDF_DIVIDER above, but tinted with this table's own accent
// (EXPORT_SECTION_COLORS.food, the report's coral) at roughly 10% strength
// over PDF_PAPER, rather than a flat neutral gray, so the grouping reads as
// this section's own device rather than a reused workout-table label.
const PDF_FOOD_DATE_DIVIDER = [248, 236, 232];
// Body Measurements' per-name group header fill — the same device again,
// tinted with that section's own accent (EXPORT_SECTION_COLORS.measurements,
// the report's water blue) at roughly 10% over PDF_PAPER. Three sections now
// use a shaded full-width divider row to carry grouping, each in its own
// color, so a reader learns the mechanic once and it holds everywhere.
const PDF_MEASUREMENT_GROUP_DIVIDER = [230, 243, 250];
const PDF_DANGER = [255, 84, 112]; // --c-danger, used only for RPE >= 9

// Print-legible versions of the two direction tones used by every delta in
// the report (down/negative and up/positive). They are NOT the app's own
// --c-water / --c-carbs, because those are chosen to sit on the app's near
// black background: on white paper they measure roughly 1.9:1 and 1.6:1,
// which is unreadable for 8pt bold text and worse again on a grayscale
// printer. These are the same two hues darkened to about 4.5:1. The light
// originals stay in use for large fills (KPI cards, table headers, the
// sparkline's stroke), where the contrast problem doesn't arise.
const PDF_DELTA_DOWN = [23, 135, 190];
const PDF_DELTA_UP = [176, 116, 8];

// The 6 "Report Summary" KPI cards, colored to match the app's own macro
// language where a real semantic tie exists (calories/protein/water), and a
// neutral tone elsewhere (weight change isn't "good" or "bad" without
// knowing the user's goal direction, so it gets a cool neutral, not
// green/red judgment).
const PDF_METRIC_COLORS = {
  calories: [255, 107, 74], // --c-calories
  protein: [51, 214, 166], // --c-protein
  water: [79, 195, 247], // --c-water
  weight: [140, 158, 255], // --c-fats, reused here as a neutral cool tone
  workouts: [139, 195, 74], // --c-fiber
  streak: [255, 194, 75], // --c-carbs
};

// One color per table section — "weight" and "workouts" intentionally reuse
// their KPI-card counterpart above for visual continuity between the summary
// cards and the detail tables underneath them; "measurements" borrows the
// water blue purely decoratively (no KPI card of its own to match).
const EXPORT_SECTION_COLORS = {
  food: PDF_METRIC_COLORS.calories,
  summary: PDF_METRIC_COLORS.streak,
  weight: PDF_METRIC_COLORS.weight,
  measurements: PDF_METRIC_COLORS.water,
  workouts: PDF_METRIC_COLORS.workouts,
};

// Badge colors for the Food Log's Source pill — no semantic tie to the
// metric colors above, just three visually distinct tones.
const SOURCE_BADGE_COLORS = {
  ai: PDF_METRIC_COLORS.weight,
  manual: PDF_MUTED,
  saved_meal: PDF_METRIC_COLORS.protein,
};

// Every icon is drawn centered at (cx, cy) in `fg` (white by default — the
// medallion logo in the header is the one caller that passes PDF_INK
// instead, since it sits on a solid brass fill rather than a colored badge),
// sized to sit comfortably inside its badge circle with a clear margin on
// every side. Verified by actually rendering each one at real badge scale
// and zooming in — several went through multiple iterations: "workouts"
// as two plain circles+a line read as a face (two eyes, a mouth) until
// redrawn as two tall plates on a thick bar; "calories" as a symmetric
// triangle+circle was indistinguishable from "water" until made
// deliberately asymmetric with a second counter-tilted wisp.
function drawIcon(doc, colorKey, cx, cy, fg = [255, 255, 255]) {
  doc.setDrawColor(...fg);
  doc.setFillColor(...fg);
  const s = 1.9;
  switch (colorKey) {
    case "food": {
      // A simple fork: three tines merging into one handle line.
      doc.setLineWidth(0.45);
      [-0.85, 0, 0.85].forEach((dx) => doc.line(cx + dx, cy - s, cx + dx, cy + s * 0.15));
      doc.line(cx - 0.85, cy + s * 0.15, cx + 0.85, cy + s * 0.15);
      doc.line(cx, cy + s * 0.15, cx, cy + s);
      break;
    }
    case "summary": {
      // A tiny bar chart: three bars of increasing height.
      doc.rect(cx - s * 0.95, cy + s * 0.15, s * 0.5, s * 0.65, "F");
      doc.rect(cx - s * 0.2, cy - s * 0.45, s * 0.5, s * 1.25, "F");
      doc.rect(cx + s * 0.55, cy - s * 0.95, s * 0.5, s * 1.75, "F");
      break;
    }
    case "weight": {
      // An upward trend arrow.
      doc.setLineWidth(0.55);
      doc.line(cx - s, cy + s * 0.8, cx + s * 0.9, cy - s * 0.7);
      doc.line(cx + s * 0.9, cy - s * 0.7, cx + s * 0.15, cy - s * 0.7);
      doc.line(cx + s * 0.9, cy - s * 0.7, cx + s * 0.9, cy + s * 0.05);
      break;
    }
    case "measurements": {
      // A ruler: an outlined rectangle with a few tick marks.
      doc.setLineWidth(0.4);
      doc.rect(cx - s, cy - s * 0.55, s * 2, s * 1.1, "S");
      [-0.62, -0.2, 0.22, 0.64].forEach((dx) => doc.line(cx + dx * s, cy - s * 0.55, cx + dx * s, cy - s * 0.05));
      break;
    }
    case "workouts": {
      // A barbell in cross-section: a thick bar through two tall plates —
      // not two dots + a thin line, which read as a face at badge scale.
      doc.setLineWidth(0.85);
      doc.line(cx - s * 0.55, cy, cx + s * 0.55, cy);
      doc.roundedRect(cx - s * 1.2, cy - s * 0.8, s * 0.55, s * 1.6, 0.3, 0.3, "F");
      doc.roundedRect(cx + s * 0.65, cy - s * 0.8, s * 0.55, s * 1.6, 0.3, 0.3, "F");
      break;
    }
    case "calories": {
      // A flame: an asymmetric main tongue + a smaller counter-tilted wisp
      // merged into one silhouette, deliberately not a symmetric
      // triangle+circle (that reads as a droplet — see "water" below).
      doc.circle(cx - s * 0.06, cy + s * 0.42, s * 0.6, "F");
      doc.triangle(cx + s * 0.32, cy - s * 1.15, cx - s * 0.6, cy + s * 0.4, cx + s * 0.5, cy + s * 0.4, "F");
      doc.triangle(cx - s * 0.42, cy - s * 0.15, cx - s * 0.05, cy + s * 0.55, cx - s * 0.62, cy + s * 0.5, "F");
      break;
    }
    case "protein": {
      // A bolt: a steep zigzag, wider strokes than a hairline so it
      // survives at badge scale instead of collapsing into a smudge.
      doc.triangle(cx + s * 0.5, cy - s * 1.05, cx - s * 0.75, cy + s * 0.1, cx + s * 0.02, cy + s * 0.1, "F");
      doc.triangle(cx + s * 0.02, cy + s * 0.1, cx - s * 0.5, cy + s * 1.05, cx + s * 0.75, cy - s * 0.1, "F");
      break;
    }
    case "water": {
      // A droplet: triangle top + circle bottom, symmetric on purpose (the
      // one shape here that SHOULD read as calm/liquid rather than dynamic).
      doc.triangle(cx, cy - s * 1.05, cx - s * 0.6, cy + s * 0.1, cx + s * 0.6, cy + s * 0.1, "F");
      doc.circle(cx, cy + s * 0.32, s * 0.6, "F");
      break;
    }
    case "streak": {
      // A small pennant flag on a pole.
      doc.setLineWidth(0.45);
      doc.line(cx - s * 0.75, cy - s, cx - s * 0.75, cy + s);
      doc.triangle(cx - s * 0.75, cy - s * 0.9, cx - s * 0.75, cy - s * 0.05, cx + s * 0.85, cy - s * 0.48, "F");
      break;
    }
  }
}

// ---------------------------------------------------------------------------
// COLUMN ALIGNMENT, one rule for the whole report: a column holding text or a
// label is left-aligned, a column holding a quantity is right-aligned, and
// NOTHING is centered. Both parts matter.
//
// Right-aligning the quantities is what lets a column be read down instead of
// across: "84.1" over "105.5" over "9.0" line up on their last digit, so the
// eye compares magnitudes without reading a single number. Centered, the same
// three values sit at three different horizontal positions and the column
// stops being a column.
//
// Left-aligning the text is the other half of the same idea — every table's
// first column then starts at the same x down the whole document, so five
// tables stacked on a page read as one grid rather than five separate
// decisions. This is also why nothing is centered "just because it looks
// balanced": a centered column is a third rule, and a third rule is what
// makes a table look arbitrary.
//
// A drawn cell (the Source pill, the RPE figure, either delta arrow) follows
// the same rule as if it were typed text — see drawSourceBadge/drawRpeBadge/
// drawDeltaCell, which each position themselves from the cell edge their
// column's halign names, at exactly the table's own cell padding.
// ---------------------------------------------------------------------------

// Room a section's medallion + heading + table header row + a few body rows
// actually needs. If less than this is left on the current page, the whole
// section starts fresh on a new page instead — this is what used to be able
// to strand a section's title alone at the bottom of a page with its table
// (autoTable does its own page-break math independently of the heading drawn
// just above it) reflowing to the top of the next one.
const MIN_SECTION_SPACE_MM = 40;

const SECTION_MEDALLION_RADIUS = 3.6;

// A section header reads as a small stamped medallion (an outlined ring
// around a filled center, echoing the header's own logo mark) rather than a
// flat colored dot — plus an optional right-aligned row-count label and a
// hairline rule closing off the header from the table below it.
function drawSectionHeader(doc, { title, count, colorKey }, y) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const color = EXPORT_SECTION_COLORS[colorKey];
  const cx = 14 + SECTION_MEDALLION_RADIUS;
  const cy = y - 2.4;
  doc.setDrawColor(...color);
  doc.setLineWidth(0.5);
  doc.circle(cx, cy, SECTION_MEDALLION_RADIUS, "S");
  doc.setFillColor(...color);
  doc.circle(cx, cy, SECTION_MEDALLION_RADIUS * 0.65, "F");
  drawIcon(doc, colorKey, cx, cy);

  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(11.5);
  doc.setTextColor(...PDF_TEXT);
  doc.text(title, 14 + SECTION_MEDALLION_RADIUS * 2 + 4, y);

  if (count) {
    doc.setFont(PDF_FONT, "normal");
    doc.setFontSize(8.2);
    doc.setTextColor(...PDF_MUTED);
    doc.text(count, pageWidth - 14, y, { align: "right" });
  }

  doc.setDrawColor(...PDF_HAIRLINE);
  doc.setLineWidth(0.25);
  doc.line(14, y + 2.6, pageWidth - 14, y + 2.6);
}

// Draws one section's medallion header + table, returning the y position the
// next section should start at. Skips sections with nothing to show (no
// empty "Food Log" table taking up space when the export range has no food
// logged, for instance) rather than rendering a header over a blank table.
// `columnStyles`/`didParseCell`/`didDrawCell` pass straight through to
// autoTable — used by callers that need right-aligned numeric columns or a
// custom cell (Source/RPE badges, the weight Change column's arrow+delta).
// How much of the page bottom every table keeps clear. autoTable's own
// default (40/scaleFactor ≈ 14.1mm) lets a row's bottom edge land within
// about a millimetre of the footer's brass rule at pageHeight - 13, which
// reads as a row colliding with the footer rather than a page ending.
const PDF_TABLE_BOTTOM_MARGIN = 18;

const PDF_SECTION_TOP_MARGIN = 20;

// autoTable's own row-height formula (Cell.getContentHeight), re-derived from
// public jsPDF API so a section can work out where its own page breaks will
// fall BEFORE handing the rows over. Single-line cells only, which is what
// every row this is used for holds — a wrapped cell would be taller than
// this says.
function pdfRowHeight(doc, fontSize, minHeight = 0) {
  const lineHeightFactor = doc.getLineHeightFactor ? doc.getLineHeightFactor() : 1.15;
  return Math.max((fontSize / doc.internal.scaleFactor) * lineHeightFactor + 2.8 * 2, minHeight);
}

// Which body rows must start a fresh page, so that a row in `keepWithNext`
// (a group header band) is never the last thing on a page with the rows it
// introduces stranded overleaf. autoTable has no keep-with-next of its own —
// `rowPageBreak: "avoid"` only keeps ONE row's own wrapped lines together —
// so the section walks its rows here and tells addExportSection where to cut.
//
// This is an optimisation, not a correctness requirement: every predicted
// height is single-line and conservative, and if one were ever wrong the
// table simply paginates itself the way it did before, which is the same
// outcome as not doing this at all.
function planPageBreaks(doc, { startY, headHeight, rowHeights, keepWithNext }) {
  const limit = doc.internal.pageSize.getHeight() - PDF_TABLE_BOTTOM_MARGIN;
  const breaks = new Set();
  let cursor = startY + headHeight;
  rowHeights.forEach((height, i) => {
    // A band claims the space its first row needs as well, so the pair moves
    // to the next page together or not at all.
    const needed = keepWithNext.has(i) && i + 1 < rowHeights.length ? height + rowHeights[i + 1] : height;
    if (i > 0 && cursor + needed > limit) {
      breaks.add(i);
      cursor = PDF_SECTION_TOP_MARGIN + headHeight;
    }
    cursor += height;
  });
  return breaks;
}

// `rowHeights` + `keepWithNext` opt a section into the page planning above;
// without them the table paginates itself exactly as it always has. When
// they're given, the body is cut into one table per page — which is what
// autoTable would have produced anyway, just with the cuts in places this
// section chose. Both cell hooks then receive the chunk's offset into the
// full body, so a caller's row-index bookkeeping (which rows are dividers,
// which carry a drawn delta) keeps working unchanged across the cuts.
function addExportSection(doc, { title, colorKey, head, rows, count, columnStyles, didParseCell, didDrawCell, y, rowHeights, keepWithNext }) {
  if (!rows.length) return y;
  const pageHeight = doc.internal.pageSize.getHeight();
  if (pageHeight - y < MIN_SECTION_SPACE_MM) {
    doc.addPage();
    y = 20;
  }
  drawSectionHeader(doc, { title, count, colorKey }, y);

  const headHeight = pdfRowHeight(doc, 8.6);
  const breaks =
    rowHeights && keepWithNext
      ? planPageBreaks(doc, { startY: y + 5, headHeight, rowHeights, keepWithNext })
      : new Set();
  const chunks = [];
  let chunkStart = 0;
  rows.forEach((_, i) => {
    if (breaks.has(i)) {
      chunks.push({ offset: chunkStart, rows: rows.slice(chunkStart, i) });
      chunkStart = i;
    }
  });
  chunks.push({ offset: chunkStart, rows: rows.slice(chunkStart) });

  let startY = y + 5;
  chunks.forEach((chunk, i) => {
    if (i > 0) {
      doc.addPage();
      startY = PDF_SECTION_TOP_MARGIN;
    }
    addExportTable(doc, { colorKey, head, rows: chunk.rows, columnStyles, didParseCell, didDrawCell, startY, offset: chunk.offset });
    startY = doc.lastAutoTable.finalY;
  });
  return startY + 14;
}

function addExportTable(doc, { colorKey, head, rows, columnStyles, didParseCell, didDrawCell, startY, offset }) {
  doc.autoTable({
    startY,
    head: [head],
    body: rows,
    theme: "plain",
    styles: { font: PDF_FONT, fontSize: 8.6, cellPadding: 2.8, textColor: PDF_TEXT, lineColor: PDF_HAIRLINE, lineWidth: 0.15 },
    headStyles: { font: PDF_FONT, fillColor: EXPORT_SECTION_COLORS[colorKey], textColor: 255, fontStyle: "bold", lineWidth: 0 },
    alternateRowStyles: { fillColor: PDF_ZEBRA },
    columnStyles,
    margin: { left: 14, right: 14, top: PDF_SECTION_TOP_MARGIN, bottom: PDF_TABLE_BOTTOM_MARGIN },
    // Explicit, not just relying on autoTable's default: a long section
    // (e.g. a week of food logs) that spans multiple pages repeats its own
    // column header at the top of each continuation page, so no page ever
    // shows orphaned data rows with no header in sight above them.
    showHead: "everyPage",
    // autoTable's default ("auto") can still split an individual row right
    // at a page boundary when its tallest cell wraps to a second line (e.g.
    // a "26 Jul\n2026" date, or a long food/meal name) — the row's other
    // cells render on the earlier page while that one wrapped line spills
    // alone onto the next, with nothing else beside it (verified by
    // rendering a real multi-page export and inspecting the page break).
    // "avoid" keeps a wrapped row's lines together and moves the whole row
    // to the next page instead.
    rowPageBreak: "avoid",
    // A column's alignment has to be restated for its header cell:
    // columnStyles doesn't reach the head section, so every right-aligned
    // numeric column used to sit under a left-aligned header — the header
    // word at one end of the cell and its numbers at the other, on every
    // table in the report. Applied here rather than per section so the whole
    // document is fixed at once and a new section can't reintroduce it.
    didParseCell: (data) => {
      if (data.section === "head") {
        const halign = columnStyles?.[data.column.index]?.halign;
        if (halign) data.cell.styles.halign = halign;
      }
      didParseCell?.(data, offset);
    },
    didDrawCell: (data) => didDrawCell?.(data, offset),
  });
}

// A plain stack of tables reads as a raw data dump, not a report — the KPI
// cards below turn it into one. Every stat here is derived entirely from
// data the export already fetched (see downloadExportPdf), so this adds zero
// extra network requests. Averages are computed over active days only (days
// with at least one food/water entry — dailySummaryRows is already exactly
// that set), same "average of days that actually happened" definition
// progress.js's own avg-calories stat uses, not an average over the whole
// calendar window including untouched days.
function computeReportStats(dailySummaryRows, water, weight, workouts, targetCalories) {
  const activeDays = dailySummaryRows.length;
  const avgCalories = activeDays ? dailySummaryRows.reduce((s, d) => s + d.calories, 0) / activeDays : 0;
  const avgProtein = activeDays ? dailySummaryRows.reduce((s, d) => s + d.protein, 0) / activeDays : 0;
  const totalWaterMl = water.reduce((s, w) => s + w.amount_ml, 0);
  // weight is fetched newest-first (backend/routers/weight.py's own
  // ordering) — sort chronologically first so "change" means latest minus
  // earliest in the window, not whatever order the rows happened to arrive.
  let weightChange = null;
  if (weight.length >= 2) {
    const sorted = [...weight].sort((a, b) => new Date(a.logged_at) - new Date(b.logged_at));
    weightChange = sorted[sorted.length - 1].weight_kg - sorted[0].weight_kg;
  }
  const totalSets = workouts.reduce((s, w) => s + (w.sets || []).length, 0);
  return { activeDays, avgCalories, avgProtein, totalWaterMl, weightChange, workoutsCount: workouts.length, totalSets, targetCalories };
}

const PDF_KPI_CARD_H = 27;
const PDF_KPI_GAP = 5;

// One "widget" card: icon medallion, big value, muted tracked-caps label,
// and EITHER a thin progress bar (avg-vs-target, only when a target exists)
// OR a one-line colored sub-note — never both, since they'd otherwise land
// on top of each other at this card height. A faux drop-shadow (a second,
// slightly offset rounded rect painted first, in a darker paper tone) gives
// the flat card real depth without relying on jsPDF's opacity/GState API,
// which the SRI-pinned CDN build isn't guaranteed to expose identically
// across jsPDF versions.
function drawKpiCard(doc, { x, y, w, h, colorKey, label, value, sub, progress }) {
  const color = PDF_METRIC_COLORS[colorKey];
  doc.setFillColor(...PDF_SHADOW);
  doc.roundedRect(x + 0.6, y + 0.9, w, h, 2.6, 2.6, "F");
  doc.setFillColor(...PDF_PAPER);
  doc.setDrawColor(...PDF_PAPER_BORDER);
  doc.setLineWidth(0.3);
  doc.roundedRect(x, y, w, h, 2.6, 2.6, "FD");

  const bcx = x + 8.5;
  const bcy = y + 8.6;
  doc.setFillColor(...color);
  doc.circle(bcx, bcy, 4.4, "F");
  drawIcon(doc, colorKey, bcx, bcy);

  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(13.5);
  doc.setTextColor(...PDF_TEXT);
  doc.text(value, x + 16, y + 10.6);

  doc.setFont(PDF_FONT, "normal");
  doc.setFontSize(7.4);
  doc.setTextColor(...PDF_MUTED);
  doc.text(label.toUpperCase(), x + 16, y + 15.4, { charSpace: 0.4 });

  if (typeof progress === "number") {
    const barY = y + 19.4;
    const barX = x + 8.5;
    const barW = w - 17;
    doc.setFillColor(...PDF_PAPER_BORDER);
    doc.roundedRect(barX, barY, barW, 1.7, 0.85, 0.85, "F");
    doc.setFillColor(...color);
    doc.roundedRect(barX, barY, barW * Math.min(1, Math.max(0.04, progress)), 1.7, 0.85, 0.85, "F");
  } else if (sub) {
    doc.setFontSize(7.8);
    doc.setTextColor(...color);
    doc.text(sub, x + 8.5, y + 21.8);
  }
}

// 3x2 grid of independent cards (not one big card split into columns) —
// real gaps between them read as distinct widgets, the "modern card/widget
// styles" this replaced the flat Report Summary card with.
function drawKpiGrid(doc, y, cards) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const cols = 3;
  const cardW = (pageWidth - 28 - PDF_KPI_GAP * (cols - 1)) / cols;
  cards.forEach((card, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    drawKpiCard(doc, { ...card, x: 14 + col * (cardW + PDF_KPI_GAP), y: y + row * (PDF_KPI_CARD_H + PDF_KPI_GAP), w: cardW, h: PDF_KPI_CARD_H });
  });
  const rows = Math.ceil(cards.length / cols);
  return y + rows * (PDF_KPI_CARD_H + PDF_KPI_GAP) + 6;
}

const PDF_HEADER_HEIGHT = 46;

// A flat fill read as a plain banner — this fakes a subtle vertical gradient
// (jsPDF has no native gradient fill reliable across export targets) with a
// stack of thin rects interpolating color, cheap enough to not be worth a
// canvas pattern for a one-time header band.
function drawGradientBand(doc, x, y, w, h, colorTop, colorBottom, steps = 32) {
  for (let i = 0; i < steps; i++) {
    const t = i / (steps - 1);
    doc.setFillColor(
      Math.round(colorTop[0] + (colorBottom[0] - colorTop[0]) * t),
      Math.round(colorTop[1] + (colorBottom[1] - colorTop[1]) * t),
      Math.round(colorTop[2] + (colorBottom[2] - colorTop[2]) * t),
    );
    doc.rect(x, y + (h * i) / steps, w, h / steps + 0.5, "F");
  }
}

// The cover band: a stamped-medallion logo mark + tracked "IRON LOG"
// wordmark (echoing the app's own weight-plate branding), the report's real
// headline, a right-aligned "generated at" timestamp, and a row of pill
// chips summarizing the report's scope — replacing the old single line of
// plain "Data export — {range}" text with an actual designed cover.
function drawReportHeader(doc, { title, eyebrow, generatedLine, chips }) {
  const pageWidth = doc.internal.pageSize.getWidth();
  drawGradientBand(doc, 0, 0, pageWidth, PDF_HEADER_HEIGHT, PDF_INK, PDF_INK_2);
  doc.setFillColor(...PDF_BRASS);
  doc.rect(0, PDF_HEADER_HEIGHT - 0.9, pageWidth, 0.9, "F");

  const mcx = 14 + 5.2;
  const mcy = 13.5;
  doc.setDrawColor(...PDF_BRASS);
  doc.setLineWidth(0.5);
  doc.circle(mcx, mcy, 5.2, "S");
  doc.setFillColor(...PDF_BRASS);
  doc.circle(mcx, mcy, 3.2, "F");
  drawIcon(doc, "workouts", mcx, mcy, PDF_INK);

  doc.setFont(PDF_FONT, "normal");
  doc.setFontSize(8.4);
  doc.setTextColor(...PDF_BRASS_SOFT);
  doc.text("IRON LOG", mcx + 9, mcy - 1.3, { charSpace: 1.1 });

  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(19);
  doc.setTextColor(255, 255, 255);
  doc.text(title, mcx + 9, mcy + 5.6);

  doc.setFont(PDF_FONT, "normal");
  doc.setFontSize(7.6);
  doc.setTextColor(...PDF_BRASS_SOFT);
  doc.text(eyebrow, pageWidth - 14, 10.5, { align: "right", charSpace: 1 });
  doc.setFontSize(9);
  doc.setTextColor(210, 213, 222);
  doc.text(generatedLine, pageWidth - 14, 16, { align: "right" });

  let cx = 14;
  const chipY = PDF_HEADER_HEIGHT - 10;
  doc.setFontSize(8.4);
  chips.forEach((label) => {
    const w = doc.getTextWidth(label) + 9;
    doc.setFillColor(...PDF_INK_2);
    doc.roundedRect(cx, chipY, w, 7, 3.5, 3.5, "F");
    doc.setFont(PDF_FONT, "normal");
    doc.setTextColor(224, 226, 232);
    doc.text(label, cx + w / 2, chipY + 4.8, { align: "center" });
    cx += w + 4;
  });

  return PDF_HEADER_HEIGHT + 14;
}

// Combined Fiber/Sugar/Sodium into one muted "Extras" column on the Food Log
// table rather than three more full columns — sugar and sodium are real
// tracked fields (backend/models.py's DailyLogResponse) that had no home in
// the old export at all, but a 12-column table read as a cramped spreadsheet
// long before it read as cluttered data. This keeps every value present
// without three more full-width columns competing with Food/Calories/macros
// for attention.
function formatExtras(l, S) {
  return `${S.extras.fiber} ${Math.round(l.fiber || 0)}g · ${S.extras.sugar} ${Math.round(l.sugar || 0)}g · ${S.extras.sodium} ${Math.round(l.sodium || 0)}mg`;
}

// Reserves enough Source-column width up front for the widest badge label
// this export's language can produce. Needed because didParseCell (see the
// Food Log section below) blanks that column's actual cell text so it
// doesn't render underneath the badge drawSourceBadge paints on top — but
// that means autoTable's own auto-width pass, which only measures rendered
// cell text, never sees the real label and would otherwise size the column
// off the short "Source"/"Sursă" header alone. That's exactly what let a
// wider label (Romanian's "Masă salvată") overflow its cell and bleed off
// the page edge, since it's the rightmost column.
function sourceBadgeColumnWidth(doc, S) {
  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(7);
  const widest = Math.max(...Object.values(S.source).map((label) => doc.getTextWidth(label)));
  // widest label + the pill's own 6mm of horizontal padding + the table's
  // cell padding on both sides. That last term is what the badge is inset by
  // now that it sits against the cell's left edge rather than centered in it;
  // without it the widest label ("Masă salvată") would land right back in
  // drawSourceBadge's shrink-then-ellipsize path, which exists as a backstop
  // and should never be reached by a label this export can actually produce.
  return widest + 6 + 2.8 * 2;
}

// Draws the Source pill, clamped to never exceed its own cell width — a hard
// backstop independent of sourceBadgeColumnWidth() above, so even a future
// source value/language longer than anything reserved for still can't push
// the pill past its cell (and, on the rightmost column, off the page).
// Shrinks the font first, then truncates with an ellipsis, before ever
// letting the pill itself exceed maxW. Font/size are set BEFORE measuring
// (not after, as before) so the measured width always matches what's drawn.
function drawSourceBadge(doc, data, S) {
  const raw = data.cell.raw;
  const label = S.source[raw] || raw;
  const color = SOURCE_BADGE_COLORS[raw] || PDF_MUTED;

  const maxW = data.cell.width - 2.8 * 2;
  doc.setFont(PDF_FONT, "bold");
  let fontSize = 7;
  doc.setFontSize(fontSize);
  let text = label;
  let textW = doc.getTextWidth(text);
  const minFontSize = 5.5;
  while (textW + 6 > maxW && fontSize > minFontSize) {
    fontSize -= 0.5;
    doc.setFontSize(fontSize);
    textW = doc.getTextWidth(text);
  }
  if (textW + 6 > maxW) {
    while (text.length > 1 && doc.getTextWidth(text + "…") + 6 > maxW) {
      text = text.slice(0, -1);
    }
    text += "…";
    textW = doc.getTextWidth(text);
  }

  const w = Math.min(textW + 6, maxW);
  const bx = data.cell.x + 2.8;
  const by = data.cell.y + (data.cell.height - 5) / 2;
  doc.setFillColor(...color);
  doc.roundedRect(bx, by, w, 5, 2.5, 2.5, "F");
  doc.setTextColor(255, 255, 255);
  doc.text(text, bx + w / 2, by + 3.5, { align: "center" });
}

// A neutral (not good/bad) up/down triangle + signed delta, right-aligned to
// `rightX` and vertically centered on `centerY`. Color only distinguishes
// direction, it never judges it: a rising trend is exactly the goal for a
// user bulking rather than cutting, and a growing arm and a growing waist
// are the same arithmetic with opposite meanings. Shared by the Body Weight
// table's Change column and both delta columns of Body Measurements, so one
// number means one thing across the whole report. Returns the total width
// drawn (triangle + gap + text) so a caller laying out a row of pieces can
// keep walking leftwards from it.
const PDF_DELTA_TRIANGLE_GAP = 3.4;

function drawDeltaValue(doc, { value, unit, rightX, centerY, fontSize = 8.4 }) {
  // Rounded BEFORE the zero test, so a delta that only exists in the
  // decimals this report doesn't print (0.04 kg) renders as the "0.0" it is
  // about to display, with no arrow claiming a direction the page can't show.
  const val = Number(Number(value).toFixed(1));
  const isFlat = val === 0;
  const color = isFlat ? PDF_MUTED : val < 0 ? PDF_DELTA_DOWN : PDF_DELTA_UP;
  const text = `${val > 0 ? "+" : ""}${val.toFixed(1)}${unit ? ` ${unit}` : ""}`;
  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(fontSize);
  doc.setTextColor(...color);
  doc.text(text, rightX, centerY + 1.1, { align: "right" });
  const textW = doc.getTextWidth(text);
  if (isFlat) return textW;
  const triCx = rightX - textW - PDF_DELTA_TRIANGLE_GAP;
  const triCy = centerY - 0.3;
  doc.setFillColor(...color);
  if (val < 0) doc.triangle(triCx - 1.1, triCy - 0.9, triCx + 1.1, triCy - 0.9, triCx, triCy + 1.1, "F");
  else doc.triangle(triCx - 1.1, triCy + 1.1, triCx + 1.1, triCy + 1.1, triCx, triCy - 0.9, "F");
  return textW + PDF_DELTA_TRIANGLE_GAP + 1.1;
}

// The cell-level wrapper: same drawing, positioned inside one autoTable cell.
function drawDeltaCell(doc, data, value, unit) {
  drawDeltaValue(doc, {
    value,
    unit,
    // Exactly the table's own horizontal cell padding, so a drawn delta's
    // right edge lands on the same pixel as a typed cell's would — including
    // its right-aligned column header directly above it.
    rightX: data.cell.x + data.cell.width - 2.8,
    centerY: data.cell.y + data.cell.height / 2,
  });
}

function drawWeightDelta(doc, data) {
  drawDeltaCell(doc, data, Number(data.cell.raw), "kg");
}

// A measurement group's total change, drawn as a white pill so it reads as
// the group's headline number rather than one more delta among the rows
// underneath it — the row-level deltas below are the same shape WITHOUT the
// pill, which is exactly the hierarchy intended. White (not a tinted fill)
// because it sits on the group header's own tinted band, where a second tint
// would muddy both. Returns the pill's width, for right-to-left layout.
function drawDeltaPill(doc, { value, unit, rightX, centerY }) {
  const val = Number(Number(value).toFixed(1));
  const text = `${val > 0 ? "+" : ""}${val.toFixed(1)}${unit ? ` ${unit}` : ""}`;
  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(8);
  const textW = doc.getTextWidth(text);
  const hasArrow = val !== 0;
  const innerW = textW + (hasArrow ? PDF_DELTA_TRIANGLE_GAP + 2.2 : 0);
  const w = innerW + 6;
  const h = 6;
  doc.setFillColor(255, 255, 255);
  doc.roundedRect(rightX - w, centerY - h / 2, w, h, 3, 3, "F");
  drawDeltaValue(doc, { value: val, unit, rightX: rightX - 3, centerY, fontSize: 8 });
  return w;
}

// A measurement group's readings as a small line, drawn straight into the
// group header row. It answers "which way is this going" before any number
// is read — the one question a column of dates and values makes you do work
// to answer. Deliberately unlabelled and unaxed: it's a shape, not a chart,
// and the exact values are on the rows directly beneath it.
function drawMeasurementSparkline(doc, values, { x, y, w, h, color }) {
  if (values.length < 2) return;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min;
  const points = values.map((v, i) => [
    x + (i / (values.length - 1)) * w,
    // An unchanged measurement has no meaningful vertical position, so it
    // gets the middle of the band rather than a divide-by-zero.
    range === 0 ? y + h / 2 : y + h - ((v - min) / range) * h,
  ]);
  doc.setDrawColor(...color);
  doc.setLineWidth(0.45);
  for (let i = 1; i < points.length; i++) {
    doc.line(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
  }
  // The latest reading gets a dot, so the line has a readable "you are here"
  // end rather than just stopping.
  const last = points[points.length - 1];
  doc.setFillColor(...color);
  doc.circle(last[0], last[1], 0.75, "F");
}

// Shrinks `text` until it fits `maxW` at the CURRENTLY SET font/size,
// ellipsizing rather than letting it run into whatever is drawn beside it.
// The caller sets the font first (same discipline as drawSourceBadge's own
// measure-after-setting-the-font fix) because getTextWidth measures with
// whatever is currently set, not with what the caller intended.
function fitTextToWidth(doc, text, maxW) {
  if (doc.getTextWidth(text) <= maxW) return text;
  let out = text;
  while (out.length > 1 && doc.getTextWidth(`${out}…`) > maxW) out = out.slice(0, -1);
  return `${out}…`;
}

// Base widths for Body Measurements' six columns, in mm: Date / Time /
// Value / Unit / Change / Since start. Sized for the content each holds
// ("12 Sep 2026", "14:32", "82.5", "cm", "+2.5", "-3.0" — deltas carry no
// unit, since the Unit column already states it once per row), then widened
// at render time by measurementColumnWidths below for whichever language's
// headers are longer.
// The RATIO the six columns are sized in, not their final millimetres: Date /
// Time / Value / Unit / Change / Since start. Every section in this report is
// full-bleed, so this one is too — the numbers below are scaled up to fill
// the page's full text width, keeping these proportions. They're stated as
// real widths rather than plain weights because each is also a FLOOR: no
// column may end up narrower than its own header needs.
const MEASUREMENT_COLUMN_WIDTHS = [36, 20, 26, 20, 34, 36];

// Explicit widths, rather than autoTable's own auto-width pass. Two reasons,
// and neither is cosmetic: the content here is uniformly short (a date, a
// clock time, a number, a unit), so measuring it would size the columns off
// the header text and then stretch the leftovers unevenly; and the section
// is cut into one table per page (see planPageBreaks), where a fresh
// auto-measured table could legitimately land on slightly different widths
// than the page before it, so a group's rows would stop lining up with the
// same group's rows overleaf.
//
// Each column is floored at its own header's measured width plus the cell
// padding on both sides — measured at the head row's real font and size, the
// same discipline drawSourceBadge needed — and the remaining page width is
// then shared out in proportion, so the table fills the page exactly like
// every other section's does.
function measurementColumnWidths(doc, head, units, availableWidth) {
  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(8.6);
  const widths = MEASUREMENT_COLUMN_WIDTHS.map((w, i) => Math.max(w, doc.getTextWidth(head[i]) + 2.8 * 2 + 1));
  // The unit is free text up to 10 characters (models.py's MeasurementCreate),
  // so "centimetri" is a legal value even though the form's placeholder says
  // "cm". Widening the column to whatever this export actually contains keeps
  // every row exactly one line tall, which is what the page planning above
  // assumes when it works out where this table's pages break.
  doc.setFont(PDF_FONT, "normal");
  const widestUnit = units.reduce((widest, unit) => Math.max(widest, doc.getTextWidth(unit || "")), 0);
  widths[3] = Math.max(widths[3], widestUnit + 2.8 * 2 + 1);

  const natural = widths.reduce((sum, w) => sum + w, 0);
  if (availableWidth <= natural) return widths;
  const scale = availableWidth / natural;
  const scaled = widths.map((w) => w * scale);
  // The last column takes the rounding remainder, so the widths sum to the
  // available width EXACTLY. Left to floating-point drift, the table's right
  // edge would sit a fraction of a millimetre off the section header's rule
  // and the footer above it — visible as a hairline overhang on a table this
  // wide.
  scaled[scaled.length - 1] = availableWidth - scaled.slice(0, -1).reduce((sum, w) => sum + w, 0);
  return scaled;
}

// One measurement group's header band: the name on the left with a muted
// "how many readings, since when" line beside it, and on the right the three
// things someone opening this report actually wants from a measurement —
// which way it's going (sparkline), where it is now (latest value), and how
// far it has moved overall (the pill). Everything is laid out right-to-left
// from the band's right edge, so the name absorbs whatever width is left
// over instead of the summary being pushed off the page by a long name.
const MEASUREMENT_GROUP_ROW_H = 9.5;
// The sparkline takes a share of the band rather than a fixed width, so it
// uses the room a full-bleed table actually has, and still degrades to
// something readable if this section is ever laid out narrower. Clamped at
// both ends: below ~24mm a six-point line is a smudge, and past ~46mm it
// stops reading as a glance and starts competing with the numbers beside it.
const MEASUREMENT_SPARKLINE_MIN_W = 24;
const MEASUREMENT_SPARKLINE_MAX_W = 46;
// Below this, the muted meta line is dropped rather than squeezed — a
// truncated name is a name, a truncated "6 readings · since 12 Jul" is noise.
const MEASUREMENT_META_MIN_NAME_W = 26;

function drawMeasurementGroupHeader(doc, data, group, S, lang) {
  const { cell } = data;
  const accent = EXPORT_SECTION_COLORS.measurements;
  const centerY = cell.y + cell.height / 2;

  // A short accent bar at the band's left edge — the same "new group starts
  // here" signal the medallion gives a section, one level down.
  doc.setFillColor(...accent);
  doc.roundedRect(cell.x + 1.6, cell.y + 1.6, 1.3, cell.height - 3.2, 0.65, 0.65, "F");

  const left = cell.x + 6;
  let cursor = cell.x + cell.width - 3.5;

  if (group.totalChange !== null) {
    cursor -= drawDeltaPill(doc, { value: group.totalChange, unit: group.unit, rightX: cursor, centerY }) + 3;
  }

  const latestText = `${formatMeasurementNumber(group.latest.value)} ${group.latest.unit}`;
  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(9.2);
  doc.setTextColor(...PDF_TEXT);
  doc.text(latestText, cursor, centerY + 1.2, { align: "right" });
  cursor -= doc.getTextWidth(latestText) + 5;

  // Two points are a line segment, not a trend — the sparkline waits for a
  // third reading rather than drawing a shape that can only ever slope one
  // way. Mixed units get no line at all (see buildMeasurementGroups).
  if (group.sameUnit && group.entries.length >= 3) {
    const sparklineW = Math.min(
      MEASUREMENT_SPARKLINE_MAX_W,
      Math.max(MEASUREMENT_SPARKLINE_MIN_W, cell.width * 0.16),
    );
    drawMeasurementSparkline(
      doc,
      group.entries.map((m) => Number(m.value)),
      { x: cursor - sparklineW, y: centerY - 3, w: sparklineW, h: 6, color: accent },
    );
    cursor -= sparklineW + 6;
  }

  const meta =
    group.entries.length === 1
      ? S.measurementGroup.single
      : `${S.measurementGroup.readings(group.entries.length)} · ${S.measurementGroup.since(
          formatPdfDate(formatCalendarDate(group.first.logged_at), lang),
        )}`;
  doc.setFont(PDF_FONT, "normal");
  doc.setFontSize(7.6);
  const metaW = doc.getTextWidth(meta);
  const roomForName = cursor - left;
  const showMeta = roomForName - metaW - 4 >= MEASUREMENT_META_MIN_NAME_W;

  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(9.2);
  doc.setTextColor(...PDF_TEXT);
  const name = fitTextToWidth(doc, group.name, showMeta ? roomForName - metaW - 4 : roomForName);
  doc.text(name, left, centerY + 1.2);

  if (showMeta) {
    const nameW = doc.getTextWidth(name);
    doc.setFont(PDF_FONT, "normal");
    doc.setFontSize(7.6);
    doc.setTextColor(...PDF_MUTED);
    doc.text(meta, left + nameW + 4, centerY + 1.1);
  }
}

// RPE is a 1-10 exertion scale — color-coding it (green/amber/red as effort
// climbs) makes a page of sets scannable for "which sets were actually
// hard" without reading every number.
function drawRpeBadge(doc, data) {
  const rpe = Number(data.cell.raw);
  const color = rpe >= 9 ? PDF_DANGER : rpe >= 7 ? PDF_METRIC_COLORS.streak : PDF_METRIC_COLORS.workouts;
  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(8);
  doc.setTextColor(...color);
  doc.text(String(rpe), data.cell.x + data.cell.width - 2.8, data.cell.y + data.cell.height / 2 + 1.2, { align: "right" });
}

async function buildExportPdf(logs, water, weight, measurements, workouts, days, lang, targets) {
  const S = PDF_STRINGS[lang];
  const rangeLabel = { 2: S.range2, 3: S.range3, 7: S.range7 }[days] || S.range7;

  const { jsPDF } = window.jspdf;
  // Landscape, not portrait: the Food Log section alone has 10 columns
  // (Date/Time/Food/Weight/Calories/Protein/Carbs/Fats/Extras/Source), and
  // Romanian's longer header words (Carbohidrați, Greutate) push portrait's
  // ~182mm usable width past the point where autoTable can lay out every
  // column on one line — headers AND data cells (dates, times) started
  // wrapping mid-word/mid-value, verified by actually rendering both language
  // variants. Landscape's ~269mm usable width fits every column on a single
  // line in both languages, which is what makes this read as a clean report
  // instead of a cramped spreadsheet screenshot.
  const doc = new jsPDF({ unit: "mm", format: "a4", orientation: "landscape" });
  await registerPdfFonts(doc);
  const pageWidth = doc.internal.pageSize.getWidth();

  const dailySummaryRows = buildDailySummaryRows(logs, water);
  const generatedNow = new Date().toISOString();

  let y = drawReportHeader(doc, {
    title: S.reportTitle,
    eyebrow: S.eyebrow,
    generatedLine: `${S.generated} ${formatPdfDate(generatedNow, lang)}, ${formatTimeOfDay(generatedNow)}`,
    chips: [rangeLabel, S.chipEntries(logs.length), S.chipActiveDays(dailySummaryRows.length)],
  });

  doc.setFont(PDF_FONT, "bold");
  doc.setFontSize(8.6);
  doc.setTextColor(...PDF_MUTED);
  doc.text(S.summaryLabel.toUpperCase(), 14, y, { charSpace: 0.6 });
  y += 6;

  // Every stat here is derived entirely from data the export already
  // fetched (see downloadExportPdf), so this adds zero extra requests.
  const stats = computeReportStats(dailySummaryRows, water, weight, workouts, targets?.daily_calories);
  const calValue = stats.targetCalories
    ? `${Math.round(stats.avgCalories).toLocaleString()} / ${Math.round(stats.targetCalories).toLocaleString()}`
    : `${Math.round(stats.avgCalories).toLocaleString()}`;
  const weightValue =
    stats.weightChange === null
      ? S.reportSummary.noData
      : `${stats.weightChange > 0 ? "+" : ""}${stats.weightChange.toFixed(1)} kg`;

  y = drawKpiGrid(doc, y, [
    {
      colorKey: "calories",
      label: S.reportSummary.avgCalories,
      value: calValue,
      progress: stats.targetCalories ? stats.avgCalories / stats.targetCalories : undefined,
    },
    { colorKey: "protein", label: S.reportSummary.avgProtein, value: `${Math.round(stats.avgProtein)} g` },
    { colorKey: "water", label: S.reportSummary.totalWater, value: `${(stats.totalWaterMl / 1000).toFixed(1)} L` },
    {
      colorKey: "weight",
      label: S.reportSummary.weightChange,
      value: weightValue,
      sub: stats.weightChange === null ? undefined : S.reportSummary.weightChangeSub,
    },
    { colorKey: "workouts", label: S.reportSummary.workoutsLogged, value: `${stats.workoutsCount} · ${stats.totalSets} ${S.reportSummary.setsLabel}` },
    { colorKey: "streak", label: S.reportSummary.daysActive, value: `${stats.activeDays} / ${days}` },
  ]);

  // Sorted defensively here rather than trusted from the API response: GET
  // /logs orders by logged_at desc, which is NOT guaranteed to keep same-
  // log_date entries contiguous (log_date is a separately-assigned calendar
  // day from the day-lock system, backend/routers/day.py — it can drift from
  // a naive UTC reading of logged_at). log_date desc is the primary sort key
  // so every group below is guaranteed contiguous; logged_at desc breaks
  // ties within a day so each group's own rows are newest-time-first too.
  const sortedLogs = [...logs].sort((a, b) => b.log_date.localeCompare(a.log_date) || new Date(b.logged_at) - new Date(a.logged_at));

  // 9 columns: Time/Food/Weight/Calories/Protein/Carbs/Fats/Extras/Source —
  // "Date" is dropped from every row and shown once per group instead, via a
  // shaded divider row (same mechanic the Training Log section below uses
  // for its session dividers, PDF_DIVIDER — see workoutDividerRows/
  // workoutBody further down — tinted with this table's own accent instead
  // of a flat gray, see PDF_FOOD_DATE_DIVIDER's comment).
  const FOOD_LOG_COLUMNS = 9;
  const foodDateDividerRows = new Set();
  const foodLogBody = [];
  let lastLogDate = null;
  sortedLogs.forEach((l) => {
    if (l.log_date !== lastLogDate) {
      lastLogDate = l.log_date;
      foodDateDividerRows.add(foodLogBody.length);
      foodLogBody.push([
        { content: formatPdfDate(l.log_date, lang), colSpan: FOOD_LOG_COLUMNS, styles: { fillColor: PDF_FOOD_DATE_DIVIDER, textColor: PDF_TEXT, fontStyle: "bold", fontSize: 8.6, halign: "left" } },
      ]);
    }
    foodLogBody.push([
      formatTimeOfDay(l.logged_at),
      l.food_name,
      Math.round(l.weight_g),
      Math.round(l.calories),
      l.protein,
      l.carbs,
      l.fats,
      formatExtras(l, S),
      l.source,
    ]);
  });

  y = addExportSection(doc, {
    ...S.sections.food,
    colorKey: "food",
    count: S.counts.entries(logs.length),
    rows: foodLogBody,
    columnStyles: {
      2: { halign: "right" },
      3: { halign: "right" },
      4: { halign: "right" },
      5: { halign: "right" },
      6: { halign: "right" },
      7: { fontSize: 7.4, textColor: PDF_MUTED },
      8: { halign: "left", cellWidth: sourceBadgeColumnWidth(doc, S) },
    },
    // Source is rendered as a colored pill, not plain text — didParseCell
    // blanks the default text so it doesn't draw underneath the badge,
    // didDrawCell then paints the badge using the cell's own raw value. Both
    // hooks skip date-divider rows first (row-index membership, same check
    // the Training Log section uses for its own divider rows) — colSpan
    // already means column.index never reaches 8 on a divider row, but the
    // explicit check is kept for the same belt-and-suspenders reason the
    // Training Log's didDrawCell keeps it too.
    didParseCell: (data) => {
      if (data.section !== "body") return;
      if (foodDateDividerRows.has(data.row.index)) {
        data.row.height = 8;
      } else if (data.column.index === 8) {
        data.cell.text = [];
      }
    },
    didDrawCell: (data) => {
      if (data.section === "body" && data.column.index === 8 && !foodDateDividerRows.has(data.row.index)) {
        drawSourceBadge(doc, data, S);
      }
    },
    y,
  });

  // Water is deliberately NOT a separate raw per-entry section here — for a
  // 7-day export that could mean dozens of individual "+250ml" rows, which
  // ate a disproportionate amount of report space for the least useful level
  // of detail. A per-day total (the "Water (ml)" column below) plus the
  // report-wide total in the KPI grid above already cover what anyone
  // reviewing this export actually wants to know.
  //
  // Wraps up the nutrition side (Food Log above) before moving on to
  // body/training data below — one rolled-up row per calendar day.
  y = addExportSection(doc, {
    ...S.sections.summary,
    colorKey: "summary",
    count: S.counts.days(dailySummaryRows.length),
    rows: dailySummaryRows.map((day) => [
      formatPdfDate(day.date, lang),
      Math.round(day.calories),
      Math.round(day.protein),
      Math.round(day.carbs),
      Math.round(day.fats),
      Math.round(day.fiber),
      day.water_ml,
    ]),
    columnStyles: { 1: { halign: "right" }, 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" }, 6: { halign: "right" } },
    y,
  });

  // Sorted chronologically (weight is fetched newest-first — see
  // computeReportStats above) so the table reads top-to-bottom as an actual
  // trend, and so each row's own Change column can diff against the row
  // directly above it.
  const sortedWeight = [...weight].sort((a, b) => new Date(a.logged_at) - new Date(b.logged_at));
  y = addExportSection(doc, {
    ...S.sections.weight,
    colorKey: "weight",
    count: S.counts.entries(sortedWeight.length),
    rows: sortedWeight.map((w, i) => [
      formatPdfDate(formatCalendarDate(w.logged_at), lang),
      w.weight_kg,
      i === 0 ? "" : w.weight_kg - sortedWeight[i - 1].weight_kg,
    ]),
    columnStyles: { 1: { halign: "right" }, 2: { halign: "right" } },
    didParseCell: (data) => {
      if (data.section === "body" && data.column.index === 2 && data.cell.raw !== "") data.cell.text = [];
    },
    didDrawCell: (data) => {
      if (data.section === "body" && data.column.index === 2 && data.cell.raw !== "") drawWeightDelta(doc, data);
    },
    y,
  });

  // Always the full history, unlike Food Log/Water/Daily Summary above:
  // measurements aren't part of the 7-day retention window (see
  // sql/schema.sql), so filtering them down to the same short range would
  // hide most of a user's actual measurement history for no reason.
  //
  // Grouped by measurement name (buildMeasurementGroups), one shaded band
  // per name followed by that name's own readings oldest-first, each row
  // carrying its step change and its running total against the group's first
  // reading. The old layout was one flat newest-first list across every
  // name, which is the order the rows were CREATED in, not an order anyone
  // reads them in: measurements are taken a couple at a time, weeks apart,
  // so two readings of the same body part were routinely separated by
  // everything else logged in between.
  const measurementGroups = buildMeasurementGroups(measurements);
  const MEASUREMENT_COLUMNS = 6;
  // Which row is a group band, and what each data row's two deltas are —
  // both drawn by hand in didDrawCell (the deltas as an arrow + signed
  // number, the band as a whole small layout), so neither can be carried in
  // the cell's own text. Keyed by row index, same mechanic as the Food Log's
  // date dividers and the Training Log's session dividers.
  const measurementBandRows = new Map();
  const measurementDeltaRows = new Map();
  const measurementBody = [];
  measurementGroups.forEach((group) => {
    measurementBandRows.set(measurementBody.length, group);
    measurementBody.push([
      {
        content: "",
        colSpan: MEASUREMENT_COLUMNS,
        styles: { fillColor: PDF_MEASUREMENT_GROUP_DIVIDER, minCellHeight: MEASUREMENT_GROUP_ROW_H },
      },
    ]);
    group.entries.forEach((m, i) => {
      const previous = i === 0 ? null : group.entries[i - 1];
      measurementDeltaRows.set(measurementBody.length, {
        // A step whose two readings were recorded in different units isn't a
        // number this report can honestly print, so it's left blank rather
        // than subtracting centimetres from inches (see buildMeasurementGroups).
        change: previous && previous.unit === m.unit ? Number(m.value) - Number(previous.value) : null,
        sinceStart: i > 0 && group.first.unit === m.unit ? Number(m.value) - Number(group.first.value) : null,
        unit: m.unit,
      });
      measurementBody.push([
        formatPdfDate(formatCalendarDate(m.logged_at), lang),
        formatTimeOfDay(m.logged_at),
        formatMeasurementNumber(m.value),
        m.unit,
        "",
        "",
      ]);
    });
  });

  // Explicit widths, measured against this language's own header text so a
  // longer Romanian header ("De la început") can only ever widen a column,
  // never wrap inside it — the same reasoning as sourceBadgeColumnWidth
  // above, applied to every column at once. Scaled to the same full text
  // width every other section uses, so this table's edges line up with the
  // Daily Summary above it and the Training Log below it.
  const measurementHeadWidths = measurementColumnWidths(
    doc,
    S.sections.measurements.head,
    measurements.map((m) => m.unit),
    pageWidth - 14 * 2,
  );

  y = addExportSection(doc, {
    ...S.sections.measurements,
    colorKey: "measurements",
    count: S.counts.measurements(measurementGroups.length, measurements.length),
    rows: measurementBody,
    // The report-wide rule (see its own comment above addExportSection): the
    // date, the clock time and the unit are labels, so they sit left; the
    // value and both deltas are quantities, so they sit right and line up on
    // their last digit down the page. Every header takes its column's
    // alignment with it, since addExportTable restates halign for the head
    // row — so no header is offset from the data underneath it.
    columnStyles: {
      0: { cellWidth: measurementHeadWidths[0], halign: "left" },
      1: { cellWidth: measurementHeadWidths[1], halign: "left", textColor: PDF_MUTED, fontSize: 8 },
      2: { cellWidth: measurementHeadWidths[2], halign: "right", fontStyle: "bold" },
      3: { cellWidth: measurementHeadWidths[3], halign: "left", textColor: PDF_MUTED },
      4: { cellWidth: measurementHeadWidths[4], halign: "right" },
      5: { cellWidth: measurementHeadWidths[5], halign: "right" },
    },
    // A band must never be the last row on a page with its own readings
    // stranded on the next one — see planPageBreaks. Row heights are stated
    // here because this section is the one that knows its own: a band is
    // pinned to MEASUREMENT_GROUP_ROW_H by its minCellHeight, every other row
    // is one line at the table's own font size.
    rowHeights: measurementBody.map((_, i) =>
      measurementBandRows.has(i) ? MEASUREMENT_GROUP_ROW_H : pdfRowHeight(doc, 8.6),
    ),
    keepWithNext: new Set(measurementBandRows.keys()),
    // `offset` is where this chunk starts in the full body — the maps above
    // are keyed by the row's index in that body, not in whichever per-page
    // table it ended up in.
    didParseCell: (data, offset) => {
      if (data.section !== "body") return;
      if (measurementBandRows.has(data.row.index + offset)) return;
      // Both delta columns are drawn, not typed — blank the text so nothing
      // renders underneath the arrow + number painted in didDrawCell.
      if (data.column.index === 4 || data.column.index === 5) data.cell.text = [];
    },
    didDrawCell: (data, offset) => {
      if (data.section !== "body") return;
      const band = measurementBandRows.get(data.row.index + offset);
      if (band) {
        // colSpan means the whole band arrives as column 0's cell; the guard
        // is kept anyway, same belt-and-braces as the Training Log's own.
        if (data.column.index === 0) drawMeasurementGroupHeader(doc, data, band, S, lang);
        return;
      }
      const deltas = measurementDeltaRows.get(data.row.index + offset);
      if (!deltas) return;
      if (data.column.index === 4 && deltas.change !== null) drawDeltaCell(doc, data, deltas.change, "");
      if (data.column.index === 5 && deltas.sinceStart !== null) drawDeltaCell(doc, data, deltas.sinceStart, "");
    },
    y,
  });

  // Same "always full history" reasoning as measurements above — training
  // history is also kept indefinitely (see sql/schema.sql's workout_sessions
  // comment), capped server-side at MAX_SESSION_ROWS rather than day-ranged.
  // Grouped by session with a shaded divider row (name, date, calories
  // burned) rather than the old design's flat one-row-per-set table with a
  // "Session kcal" column populated only on each session's first row — that
  // read as an artifact/near-bug (a mostly-empty column), not a deliberate
  // design choice, once actually looked at on a rendered page.
  const sortedSessions = [...workouts].sort(
    (a, b) => new Date(a.session_date) - new Date(b.session_date) || new Date(a.started_at) - new Date(b.started_at),
  );
  const workoutDividerRows = new Set();
  const workoutBody = [];
  let sessionsWithSets = 0;
  sortedSessions.forEach((session) => {
    const sets = [...(session.sets || [])].sort((a, b) => new Date(a.logged_at) - new Date(b.logged_at));
    if (!sets.length) return;
    sessionsWithSets += 1;
    const label = [
      session.name || S.workoutFallbackName,
      formatPdfDate(formatCalendarDate(session.started_at), lang),
      session.calories_burned ? `${Math.round(session.calories_burned)} kcal` : null,
    ]
      .filter(Boolean)
      .join("  ·  ");
    workoutDividerRows.add(workoutBody.length);
    workoutBody.push([{ content: label, colSpan: 6, styles: { fillColor: PDF_DIVIDER, textColor: PDF_TEXT, fontStyle: "bold", fontSize: 8.6, halign: "left" } }]);
    sets.forEach((set) => {
      workoutBody.push([formatTimeOfDay(set.logged_at), set.exercise_name, set.set_number, set.reps, set.weight_kg, set.rpe ?? ""]);
    });
  });

  addExportSection(doc, {
    ...S.sections.workouts,
    colorKey: "workouts",
    count: S.counts.sessions(sessionsWithSets, stats.totalSets),
    rows: workoutBody,
    columnStyles: { 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" } },
    didParseCell: (data) => {
      if (data.section !== "body") return;
      if (workoutDividerRows.has(data.row.index)) {
        data.row.height = 8;
      } else if (data.column.index === 5 && data.cell.raw !== "") {
        data.cell.text = [];
      }
    },
    didDrawCell: (data) => {
      if (data.section === "body" && data.column.index === 5 && !workoutDividerRows.has(data.row.index) && data.cell.raw !== "") {
        drawRpeBadge(doc, data);
      }
    },
    y,
  });

  const pageCount = doc.internal.getNumberOfPages();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    // A brass rule (echoing the header's own accent) + the tracked brand
    // name on the left turns a bare page number into something that reads
    // as a finished, designed document footer instead of an afterthought
    // stamped in the corner.
    doc.setDrawColor(...PDF_BRASS);
    doc.setLineWidth(0.5);
    doc.line(14, pageHeight - 13, pageWidth - 14, pageHeight - 13);
    doc.setFont(PDF_FONT, "normal");
    doc.setFontSize(8);
    doc.setTextColor(...PDF_MUTED);
    doc.text("IRON LOG", 14, pageHeight - 8, { charSpace: 0.6 });
    doc.text(S.page(i, pageCount), pageWidth - 14, pageHeight - 8, { align: "right" });
  }

  return doc;
}

export async function downloadExportPdf(logs, water, weight, measurements, workouts, days, lang, targets, { onArchived } = {}) {
  const doc = await buildExportPdf(logs, water, weight, measurements, workouts, days, lang, targets);
  const filename = `iron-log-export-${localDateStr()}.pdf`;
  doc.save(filename);
  // Intercept the just-generated report for the on-device PDF Archive (see
  // pdfArchiveStore.js) — fire-and-forget, same as photoStore's hero-photo
  // writes: this is a best-effort local convenience layered on top of the
  // download above, never something that should delay or fail the export
  // the user actually asked for. doc.output("blob") re-serializes the same
  // in-memory doc doc.save() just used; a second pass over one export-sized
  // PDF is cheap enough that it isn't worth restructuring save() to share it.
  archivePdfReport({ blob: doc.output("blob"), filename, days, lang }).then((record) => {
    if (record) onArchived?.(record);
  });
}

// ---------------------------------------------------------------------------
// jsPDF + jspdf-autotable, loaded on demand instead of as static <script>
// tags in index.html — Export PDF is a rare Settings action, but the two
// libraries combined are real weight (100+ KB) that was previously fetched
// and parsed on every single page load for every user, whether they ever
// exported or not. Mirrors the dynamic-script-injection pattern
// frontend/src/auth/turnstile.ts already uses for the (also-optional) Turnstile
// widget, including keeping the same SRI hashes index.html used to pin
// inline — integrity is preserved, just deferred until actually needed.
// jspdf-autotable extends window.jspdf.jsPDF.API, so it must load strictly
// after jspdf itself, not in parallel.
// ---------------------------------------------------------------------------
let pdfLibsPromise = null;

function loadScript(src, integrity) {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.integrity = integrity;
    script.crossOrigin = "anonymous";
    script.onload = resolve;
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(script);
  });
}

export function ensurePdfLibsLoaded() {
  if (window.jspdf?.jsPDF?.API?.autoTable) return Promise.resolve();
  if (!pdfLibsPromise) {
    pdfLibsPromise = loadScript(
      "https://cdn.jsdelivr.net/npm/jspdf@3.0.1/dist/jspdf.umd.min.js",
      "sha384-ytX5osgYad9GPnagB0k+CxKTir/bsE7AfpzvCnQ7owfeWuDd+2l2y0PSIqRK+z/2",
    ).then(() =>
      loadScript(
        "https://cdn.jsdelivr.net/npm/jspdf-autotable@5.0.8/dist/jspdf.plugin.autotable.min.js",
        "sha384-5jk55M0XWoAw7LyhlXJe19ErOr3doBAPzxw9vahPFbvolqWa2yDk4fhHa2zuYeOa",
      ),
    );
  }
  return pdfLibsPromise;
}
