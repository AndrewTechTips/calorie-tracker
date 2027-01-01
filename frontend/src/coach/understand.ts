// Which of the known questions a typed message is, or none. Sure or silent: a
// wrong answer is worse than asking the AI, so a word that no known question
// has counts against all of them, and so does a second question nearly as
// close. Pure; the words people use are in knownQuestions.ts.
import { distance, stem, words } from "../lib/words";
import { KNOWN, type KnownId } from "./knownQuestions";

type Lang = "ro" | "en";

/** Said around a question, and nothing of it. */
const AROUND: Record<Lang, string> = {
  ro: "salut buna hei ollie te rog mersi multumesc vreau as vrea imi mi ma mie eu o un una niste cu la de pe in din a al ai ale si sa se l le lui ca mai tot chiar oare stii spune e este sunt pot poti putea trebuie fi asta astea acum aici acolo cumva bine ok daca ce va mea meu mele mei pentru pt altfel ceva am ai au ati iti ti tu tine inseamna s ar as putea trebui tale tau ta tai voie va ia iau toate tot fel intr pana si cineva micul exista zau acum",
  en: "hi hey hello ollie please thanks i a an the to of in on at my me is are am be do does did can could should would will it its that this there for and with from so really just any some now here you your tell know want need have has get got im ive",
};

/** Words of one meaning. The first names them all. */
const ALIKE: Record<Lang, string[]> = {
  ro: [
    "adaug pun bag trec notez scriu inregistrez introduc loghez completez completa adauga pune noteaza adaugat notat scris trec pus trecem puneti",
    "sterg scot elimin anulez sterge sters scoate elimina",
    "schimb scad modific corectez editez ajustez setez maresc micsorez edita modifica schimba seta mari corecta",
    "salvez salvat salveaza salvati salvate pastrez pastreaza pastrati pastrate",
    "masa mancare mancarea aliment alimente pranz pranzul cina dejun",
    "mananc manca mancam mancatul mancat",
    "calorii calorie kcal",
    "proteine proteina",
    "gresit gresite gresita gresesc prost",
    "exact exacta corecta corect sigure sigur precis corecte exacte precise corecta exacta",
    "estimezi estimeaza estimare",
    "poza poze pozele fotografie imagine scanari scanare scana",
    "gramaj grame gramele cantitate cantitatea portia",
    "gatit gatita fiert fierte fiarta",
    "crud cruda uscat uscate",
    "cantaresc cantareste cantari",
    "vechi vechea trecuta trecute trecut istoric istoricul anterioare",
    "disparut sters pierdut",
    "obiectiv obiectivul obiective obiectivele tinta tintele target",
    "calculat calculata scos calculeaza",
    "incep pornesc inceput activez porneste incepe pornit",
    "opresc oprit dezactivez opreste opri",
    "post postul fasting",
    "slabesc slabi slabit slabire slabeste",
    "ingras ingrasa ingrasat",
    "kilogram kg kil kilograme kilogramele kile kilu",
    "burta abdomen",
    "abdomene abdomenele",
    "sala antrenament antrenamentul antrenez gym",
    "seara tarziu noaptea noapte",
    "scap dau jos",
    "renunt scot",
    "cafea cafele cafeaua cofeina",
    "rau rea rai rele nociv sanatos sanatoasa",
    "bun buna ok",
    "ajuta merita folos",
    "merge functioneaza",
    "ieri alaltaieri aseara",
    "rutina program plan planific",
    "alergare alergat alerg",
    "inimioara inima inimi",
    "somnoros somn",
    "haine hainele imbrac tinute tinuta",
    "primesti iei rost primesc vin",
    "notificari notificarile notificare memento mementouri",
    "intunecata inchisa neagra dark",
    "internet net semnal",
    "descarc export exportez trimit",
    "raport pdf",
    "reset resetez resetat zero capat",
    "problema eroare bug blocheaza strica stricat",
    "limita limite",
    "serie seria",
    "gasesc gaseste gasi recunoaste recunoscut citeste scaneaza apare apar",
    "lipseste",
    "favorite preferate preferata",
    "des mereu",
    "aceeasi acelasi",
    "reteta retete",
    "beau bea",
    "zi zilnic zilnica zilnice",
    "fac creez",
    "ramas ramase",
    "grasime grasimea",
    "aplicatie aplicatia app",
    "bere alcool vin",
  ],
  en: [
    "add log put enter record write logged added input track",
    "delete remove erase deleted",
    "change edit fix adjust correct modify switch",
    "save keep kept saved stored",
    "meal food",
    "eat ate eating",
    "calories calorie kcal",
    "wrong incorrect",
    "accurate precise exact right",
    "photo photos picture pictures",
    "grams portion amount",
    "cooked cooking",
    "raw dry uncooked",
    "goal target targets goals",
    "calculate calculated",
    "fast fasting intermittent",
    "weight",
    "weigh",
    "lose losing lost",
    "fat fattening",
    "kilo kg kilos kilogram",
    "gym workout training train workouts",
    "late night",
    "coffee coffees caffeine",
    "help worth helps",
    "work works",
    "routine plan program",
    "running run ran",
    "make create",
    "day daily per",
    "clothes outfits outfit dress wear",
    "unlock",
    "notifications reminders reminder notification",
    "off stop disable",
    "internet connection wifi online",
    "download export",
    "report pdf",
    "problem bug error broken",
    "fiber fibre",
    "burned burnt exercised",
    "drink drinking",
    "favorites favourites",
    "liters litres",
    "find found",
    "belly stomach tummy",
    "sleepy tired",
    "gained gain",
  ],
};

/** About somebody's health, or how they feel: never his own to answer, even
 *  where the rest of the message is a question he knows. */
const CARE: Record<Lang, string> = {
  ro: "insarcinata sarcina gravida alaptez alaptare diabet diabetic insulina boala bolnav bolnava medic medicul doctor doctorul medicament medicamente medicamentul pastila pastile tensiune tiroida colesterol cancer operatie alergic alergica alergie doare dor dureri durere racit febra voma vomit vomita vomitat laxativ laxative bulimie anorexie infometez foamea lesin ametit ametesc urasc vina vinovat vinovata rusine grasa gras trist plang deprimat deprimata singur singura moara omor sinucid copil copilul copilului copiii fiica fiul bebe sot sotul sotia mama tata",
  en: "pregnant pregnancy breastfeeding diabetes diabetic insulin illness sick disease doctor medicine medication pill pills pressure thyroid cholesterol cancer surgery allergic allergy hurt hurts pain sore fever vomit throw laxative laxatives purge bulimia anorexia starve starving faint dizzy hate guilty ashamed ugly cry crying depressed alone die kill suicide child kid kids son daughter baby husband wife mother father",
};

/** Eating nothing, feeling ill, or a fact he has to look up (what is in a food,
 *  how much somebody lost), in whatever question it comes. */
const CAREFUL: Record<Lang, RegExp> = {
  ro: /\b(nu (mai )?mananc|sar peste|fara sa mananc|mi e rau|ma simt|(mi|imi) e somn|calorii (are|au)|am slabit|mai (bun|buna|buni|bune)|(ta|tau) preferat|(ta|tau) preferata)\b|\bsa renunt$/,
  en: /\b(not eat|stop eating|skip|skipping|without eating|i feel|feeling|(i am|im|am i) (so |always |very |really )?(tired|sleepy|sad)|(calories|protein|fiber|fibre) (is|are) in|have i lost|better|best|your favorite|your favourite)\b|\bto give up$/,
};

/** Somebody in danger from themselves, in either language. When the AI cannot
 *  answer, they must still be told where help is. "Mor de foame" is not that. */
const DANGER = [
  /\b(vreau|as vrea|imi vine|ma gandesc|mi as dori) sa mor\b(?! (de|dupa) )/,
  /\bnu (mai )?vreau sa (mai )?traiesc\b/,
  /\b(ma omor|ma sinucid|sinucid\w*|suicid\w*|sa imi fac rau|sami fac rau|sa mi fac rau|imi fac rau singur\w*|ma tai|sa imi iau viata|sa mi iau viata)\b/,
  /\b(kill myself|killing myself|end my life|take my own life|hurt myself|hurting myself|harm myself|self harm|cut myself on purpose|cutting myself)\b/,
  /\b(want|wanna|going|wish i could) (to )?die\b(?! (of|for) )/,
  /\b(dont|do not) want to (live|be alive)\b/,
];
export function inDanger(text: string): boolean {
  const said = words(text.replace(/-/g, " ")).join(" ");
  return DANGER.some((one) => one.test(said));
}

/** They carry the kind of question, and few facts: worth less. */
const LIGHT = new Set(["cum", "unde", "cat", "cand", "care", "dece", "nu", "azi", "zi", "how", "where", "what", "when", "why", "many", "much", "not", "day", "today", "which", "multe", "multa", "prea", "too"]);
/** It goes on from what was said before, which only the AI is told. */
const GOES_ON: Record<Lang, RegExp> = { ro: /^(si|dar|atunci|pai|adica)\b/, en: /^(and|but|then|so)\b/ };
/** How many, how much: another question without them. */
const MEASURES = new Set(["cat", "many", "much"]);
/** They turn a question round: both have them, or neither. */
const TURNS = ["nu", "not", "prea", "too"];
/** What is to be done, and when: a way that has one is not meant without it. */
const NEEDED = ["schimb", "sterg", "salvez", "adaug", "luna", "change", "delete", "save", "add", "month"].map(stem);
/** The same words, near enough. */
const SURE = 0.75;
/** With a word in it that none of the questions has. */
const SURE_WITH_UNKNOWN = 0.82;
/** Every word of it is one of theirs and no other question is near. */
const SURE_ALONE = 0.65;
const APART_ALONE = 0.15;
/** The next question has to be this much further. */
const APART = 0.08;
const MOST_WORDS = 14;
const UNKNOWN_WEIGHT = 2.5;

const plain = (text: string, lang: Lang) => {
  const clean = text.replace(/(\p{L})['’]t\b/gu, lang === "en" ? "$1 not" : "$1t").replace(/(\p{L})['’]s\b/gu, "$1");
  let list = words(clean);
  if (lang === "en") {
    list = list.flatMap((w) => (/^(dont|doesnt|cant|didnt|wont|isnt|arent)$/.test(w) ? ["not"] : w === "ca" ? [] : [w]));
    list = list.map((w) => (w === "cannot" ? "not" : w));
  }
  const out: string[] = [];
  for (let i = 0; i < list.length; i++) {
    const w = list[i] as string;
    // "De ce" asks why; "de" and "ce" apart ask nothing.
    if (lang === "ro" && ((w === "de" && list[i + 1] === "ce") || w === "dc")) {
      out.push("dece");
      if (w === "de") i++;
    } else out.push(/^(cati|cate|cata)$/.test(w) ? "cat" : w);
  }
  return out;
};

interface Book {
  around: Set<string>;
  care: Set<string>;
  alike: Map<string, string>;
  vocabulary: string[];
  ways: { id: KnownId; tokens: Set<string> }[];
  weight: Map<string, number>;
}
const books = new Map<Lang, Book>();

function bookOf(lang: Lang): Book {
  const made = books.get(lang);
  if (made) return made;
  const around = new Set(AROUND[lang].split(" "));
  const alike = new Map<string, string>();
  for (const line of ALIKE[lang]) {
    const all = line.split(" ");
    for (const word of all) if (!alike.has(stem(word))) alike.set(stem(word), stem(all[0] as string));
  }
  const token = (word: string) => alike.get(stem(word)) ?? stem(word);
  const known = new Set<string>();
  const ways: Book["ways"] = [];
  const questions = new Map<string, Set<string>>();
  for (const q of KNOWN) {
    for (const way of q[lang]) {
      const list = plain(way, lang).filter((w) => !around.has(w));
      for (const w of list) known.add(w);
      const tokens = new Set(list.map(token));
      for (const t of tokens) questions.set(t, (questions.get(t) ?? new Set()).add(q.id));
      ways.push({ id: q.id, tokens });
    }
  }
  const weight = new Map<string, number>();
  for (const [t, ids] of questions) weight.set(t, LIGHT.has(t) ? 0.35 : 0.6 + Math.log(KNOWN.length / ids.size) / Math.log(KNOWN.length));
  const book: Book = {
    around,
    care: new Set(CARE[lang].split(" ")),
    alike,
    vocabulary: [...new Set([...known, ...ALIKE[lang].flatMap((line) => line.split(" "))])].filter((w) => w.length > 3),
    ways,
    weight,
  };
  books.set(lang, book);
  return book;
}

/** A slip of the finger: "gramjul", "strerg". */
function mended(word: string, book: Book): string {
  if (word.length < 5 || book.alike.has(stem(word)) || book.weight.has(stem(word)) || book.vocabulary.includes(word) || book.around.has(word)) return word;
  const allowed = word.length < 8 ? 1 : 2;
  let best = word;
  let least = allowed + 1;
  for (const v of book.vocabulary) {
    if (Math.abs(v.length - word.length) >= least) continue;
    const d = distance(word, v);
    if (d < least) [best, least] = [v, d];
  }
  return best;
}

/** How alike two sets of words are: 1 is the same. */
function likeness(said: Set<string>, way: Set<string>, weight: Map<string, number>): number {
  for (const t of way) if (MEASURES.has(t) && !said.has(t)) return 0;
  if (TURNS.some((t) => way.has(t) !== said.has(t)) || NEEDED.some((t) => way.has(t) && !said.has(t))) return 0;
  const of = (t: string) => weight.get(t) ?? UNKNOWN_WEIGHT;
  let shared = 0;
  let all = 0;
  for (const t of said) {
    all += of(t);
    if (way.has(t)) shared += 2 * of(t);
  }
  for (const t of way) all += of(t);
  return all ? shared / all : 0;
}

/** The two closest, for the tests and for understand(). */
export function closest(text: string, language: string): { id: KnownId; score: number; sure: number; few: boolean }[] {
  const lang: Lang = language === "ro" ? "ro" : "en";
  const book = bookOf(lang);
  // "1 kg" is "un kilogram".
  const list = plain(text, lang).filter((w) => w !== "1");
  if (!list.length || list.length > MOST_WORDS || list.some((w) => book.care.has(w)) || CAREFUL[lang].test(list.join(" ")) || GOES_ON[lang].test(list.join(" "))) return [];
  const said = new Set(
    list
      .filter((w) => !book.around.has(w))
      .map((w) => stem(mended(w, book)))
      .map((w) => book.alike.get(w) ?? w),
  );
  if (!said.size) return [];
  const sure = [...said].every((t) => book.weight.has(t)) ? SURE : SURE_WITH_UNKNOWN;
  // One word that says something is too little to go by, unless it is all there is.
  const few = [...said].filter((t) => !LIGHT.has(t)).length < 2;
  const best = new Map<KnownId, number>();
  for (const way of book.ways) best.set(way.id, Math.max(best.get(way.id) ?? 0, likeness(said, way.tokens, book.weight)));
  return [...best]
    .map(([id, score]) => ({ id, score, sure, few }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 2);
}

export function understand(text: string, language: string): KnownId | null {
  const [first, second] = closest(text, language);
  if (!first) return null;
  const apart = first.score - (second?.score ?? 0);
  // Word for word one of theirs, however near another is.
  if (first.score > 0.999 && apart > 0.001) return first.id;
  const alone = first.sure === SURE && !first.few && first.score >= SURE_ALONE && apart >= APART_ALONE;
  return alone || (first.score >= first.sure && apart >= APART) ? first.id : null;
}
