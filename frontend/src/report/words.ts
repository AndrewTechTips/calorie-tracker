// The PDF report's own words. Its language is chosen next to the Export
// button and can differ from the app's, so none of this goes through t().
import type { Lang } from "../i18n/runtime";

/** "1 entry", "3 entries". Romanian adds "de" from 20 on: "20 de intrări". */
export function counted(n: number, one: string, many: string, lang: Lang): string {
  if (n === 1) return `1 ${one}`;
  const lastTwo = n % 100;
  const de = lang === "ro" && n !== 0 && (lastTwo === 0 || lastTwo >= 20);
  return `${n} ${de ? "de " : ""}${many}`;
}

const words = (one: string, many: string, lang: Lang) => (n: number) => counted(n, one, many, lang);

const en = {
  reportTitle: "Performance Report",
  eyebrow: "PERSONAL REPORT",
  generated: "Generated",
  ranges: { 2: "Last 2 days", 3: "Last 3 days", 7: "Whole week" } as Record<number, string>,
  logged: words("entry logged", "entries logged", "en"),
  activeDays: words("active day", "active days", "en"),
  summary: "Report Summary",
  page: (i: number, n: number) => `Page ${i} of ${n}`,
  source: { ai: "AI", manual: "Manual", saved_meal: "Saved meal" } as Record<string, string>,
  // Spelled out: "Na" reads as "N/A".
  extras: { fiber: "Fiber", sugar: "Sugar", sodium: "Sodium" },
  workout: "Workout",
  cardio: "Cardio",
  estimate: "estimate",
  since: "since",
  firstReading: "First reading",
  cards: {
    calories: "Avg. Calories",
    protein: "Avg. Protein",
    water: "Water Logged",
    weight: "Weight Change",
    weightSub: "vs. start of range",
    workouts: "Workouts",
    streak: "Active Days",
    none: "No data",
  },
  sets: words("set", "sets", "en"),
  entries: words("entry", "entries", "en"),
  days: words("day", "days", "en"),
  sessions: words("session", "sessions", "en"),
  measured: words("measurement", "measurements", "en"),
  readings: words("reading", "readings", "en"),
  sections: {
    food: { title: "Food Log", head: ["Time", "Food", "Weight (g)", "Calories", "Protein (g)", "Carbs (g)", "Fats (g)", "Extras", "Source"] },
    summary: { title: "Daily Summary", head: ["Date", "Calories", "Protein (g)", "Carbs (g)", "Fats (g)", "Fiber (g)", "Water (ml)"] },
    weight: { title: "Body Weight", head: ["Date", "Weight (kg)", "Change"] },
    measurements: { title: "Body Measurements", head: ["Date", "Time", "Value", "Unit", "Change", "Since start"] },
    workouts: { title: "Training Log", head: ["Time", "Exercise", "Set", "Reps", "Weight (kg)", "RPE"] },
  },
};

export type Words = typeof en;

const ro: Words = {
  reportTitle: "Raport de performanță",
  eyebrow: "RAPORT PERSONAL",
  generated: "Generat",
  ranges: { 2: "Ultimele 2 zile", 3: "Ultimele 3 zile", 7: "Toată săptămâna" },
  logged: words("aliment înregistrat", "alimente înregistrate", "ro"),
  activeDays: words("zi activă", "zile active", "ro"),
  summary: "Rezumatul raportului",
  page: (i, n) => `Pagina ${i} din ${n}`,
  source: { ai: "AI", manual: "Manual", saved_meal: "Masă salvată" },
  extras: { fiber: "Fibre", sugar: "Zahăr", sodium: "Sodiu" },
  workout: "Antrenament",
  cardio: "Cardio",
  estimate: "estimare",
  since: "din",
  firstReading: "Prima valoare",
  cards: {
    calories: "Media calorii",
    protein: "Media proteine",
    water: "Apă înregistrată",
    weight: "Schimbare greutate",
    weightSub: "față de începutul intervalului",
    workouts: "Antrenamente",
    streak: "Zile active",
    none: "Fără date",
  },
  sets: words("set", "seturi", "ro"),
  entries: words("intrare", "intrări", "ro"),
  days: words("zi", "zile", "ro"),
  sessions: words("sesiune", "sesiuni", "ro"),
  measured: words("măsurătoare", "măsurători", "ro"),
  readings: words("valoare", "valori", "ro"),
  sections: {
    food: { title: "Jurnal alimentar", head: ["Ora", "Aliment", "Greutate (g)", "Calorii", "Proteine (g)", "Carbohidrați (g)", "Grăsimi (g)", "Detalii", "Sursă"] },
    summary: { title: "Rezumat zilnic", head: ["Data", "Calorii", "Proteine (g)", "Carbohidrați (g)", "Grăsimi (g)", "Fibre (g)", "Apă (ml)"] },
    weight: { title: "Greutate corporală", head: ["Data", "Greutate (kg)", "Schimbare"] },
    measurements: { title: "Măsurători corporale", head: ["Data", "Ora", "Valoare", "Unitate", "Schimbare", "De la început"] },
    workouts: { title: "Jurnal de antrenament", head: ["Ora", "Exercițiu", "Set", "Repetări", "Greutate (kg)", "RPE"] },
  },
};

export const WORDS: Record<Lang, Words> = { en, ro };
