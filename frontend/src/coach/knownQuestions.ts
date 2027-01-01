// The questions Ollie answers by himself: about the app, and the ones everybody
// asks about food and training. Here are the ways each is asked; the answers
// are the coach's words (i18n/chunks/coach.ts, `known`), and understand.ts says
// which of them a message is. No AI, no cost, works offline.
//
// A way is written as people say it. Words of the same meaning are in
// understand.ts, so "adaug" need not be repeated as "pun", "trec", "notez".
import type { Place } from "./goThere";

export interface KnownQuestion {
  id: string;
  ro: readonly string[];
  en: readonly string[];
  /** Where its button goes. */
  place?: Place;
}

export const KNOWN = [
  // ------------------------------------------------------- food and the journal
  {
    id: "addMeal", place: "scan",
    ro: ["cum adaug o masă", "unde adaug ce am mâncat", "cum adaug mâncare în jurnal", "cum adaug ce mănânc", "unde adaug mâncarea"],
    en: ["how do i add a meal", "where do i add what i ate", "how do i add food to the journal", "how do i use the journal"],
  },
  {
    id: "pastDay", place: "scan",
    ro: ["cum adaug o masă de ieri", "am uitat să adaug ieri", "cum adaug pe altă zi", "am uitat să adaug cina de aseară", "pot adăuga într-o zi trecută", "pot adăuga ieri", "am uitat să adaug o masă ieri", "cum adaug ce am mâncat ieri", "cum adaug o masă pe ziua de ieri"],
    en: ["how do i add a meal from yesterday", "i forgot to add yesterday", "how do i add to another day", "can i add food to a past day", "add yesterday's dinner"],
  },
  {
    id: "fixMeal", place: "journal",
    ro: ["cum schimb gramajul", "cum schimb o masă", "caloriile sunt greșite", "caloriile nu sunt corecte", "a greșit caloriile", "masa nu e corectă", "cum schimb caloriile unei mese", "a greșit mâncarea", "cum schimb cantitatea la o masă", "gramajul e greșit", "gramajul e greșit cum îl schimb"],
    en: ["how do i change the grams", "how do i change a meal", "the calories are wrong", "the meal is not right", "how do i change the portion of a meal", "it got the food wrong"],
  },
  {
    id: "deleteMeal", place: "journal",
    ro: ["cum șterg o masă", "am adăugat de două ori", "masa e de două ori", "am adăugat o masă din greșeală", "cum șterg din jurnal", "am adăugat aceeași masă de două ori", "vreau să șterg o mâncare"],
    en: ["how do i delete a meal", "i added it twice", "i added a meal by mistake", "delete from the journal", "remove a food"],
  },
  {
    id: "saveMeal", place: "pantry",
    ro: ["cum salvez o masă", "cum adaug la favorite", "pot salva o masă", "cum adaug o masă la favorite", "mănânc des același lucru", "cum salvez ce mănânc des", "cum pun o masă în cămară", "cum salvez mesele favorite", "să nu mai scriu mereu aceeași masă"],
    en: ["how do i save a meal", "how do i add a meal to favorites", "i eat the same thing often", "save a food i eat often", "how do i put a meal in the pantry"],
  },
  {
    id: "recipe", place: "pantry",
    ro: ["cum fac o rețetă", "cum adaug rețeta mea", "gătesc pentru mai multe porții", "unde sunt rețetele mele", "cum creez o rețetă proprie", "gătesc mai multe porții cum adaug"],
    en: ["how do i make a recipe", "how do i add my own recipe", "i cook several portions", "where are my recipes", "create a recipe"],
  },
  {
    id: "noBarcode", place: "scan",
    ro: ["nu găsește codul de bare", "codul de bare nu merge", "nu găsește produsul", "nu citește codul de bare", "nu găsește codul", "nu a găsit produsul", "produsul nu e în baza de date", "produsul nu apare", "nu găsește produsul după codul de bare"],
    en: ["it does not find the barcode", "the barcode does not work", "barcode not found", "it can't find the product", "it does not read the barcode"],
  },
  {
    id: "howExact",
    ro: ["cât de exacte sunt caloriile", "cât de exacte sunt caloriile din poză", "pot avea încredere în calorii", "e corect ce arată poza", "cât de bine estimezi", "cât de exact estimezi", "sunt corecte caloriile", "sunt exacte caloriile", "cât de exactă e poza", "cât de exactă e estimarea"],
    en: ["how accurate are the calories", "how accurate is the photo", "can i trust the calories", "are the calories right", "how good is the estimate"],
  },
  {
    id: "rawCooked",
    ro: ["cântăresc crud sau gătit", "orezul se cântărește crud sau fiert", "carnea o cântăresc crudă sau gătită", "cântăresc înainte sau după gătit", "pastele uscate sau fierte", "adaug carnea crudă sau gătită"],
    en: ["do i weigh food raw or cooked", "rice raw or cooked", "do i weigh meat raw or cooked", "weigh before or after cooking", "pasta dry or cooked"],
  },
  {
    id: "oldMeals", place: "progress",
    ro: ["unde sunt mesele vechi", "unde văd mesele de luna trecută", "nu mai găsesc mesele vechi", "de ce au dispărut mesele", "cât timp se păstrează mesele", "unde e istoricul meselor", "unde văd istoricul", "cât timp rămân mesele", "de ce nu mai văd mesele vechi", "unde e istoricul"],
    en: ["where are my old meals", "where are last month's meals", "why did my meals disappear", "how long are meals kept", "where is my meal history"],
  },
  {
    id: "photos",
    ro: ["ce se întâmplă cu pozele mele", "unde ajung pozele", "păstrați pozele", "cine vede pozele mele", "pozele mele sunt salvate", "unde sunt păstrate pozele", "ce faceți cu pozele", "ce faci cu pozele mele", "pozele mele sunt private", "salvați pozele"],
    en: ["what happens to my photos", "where do my photos go", "do you keep my photos", "who can see my photos", "are my photos saved"],
  },

  // ------------------------------------------------- water, fasting and targets
  {
    id: "addWater", place: "water",
    ro: ["cum adaug apă", "cum șterg apa", "unde adaug apa", "cum adaug un pahar de apă", "am adăugat prea multă apă", "cum șterg un pahar de apă", "cum schimb cantitatea de apă", "am adăugat greșit apa", "cum șterg apa adăugată greșit"],
    en: ["how do i add water", "how do i delete water", "where do i add water", "how do i add a glass of water", "i added too much water", "delete a glass of water"],
  },
  {
    id: "howMuchWater", place: "water",
    ro: ["câtă apă îmi trebuie", "câtă apă să beau pe zi", "câți litri de apă pe zi", "câtă apă e bine să beau", "câtă apă trebuie să beau", "câtă apă pe zi", "câți litri să beau pe zi", "câtă apă e recomandată", "câtă apă să beau zilnic"],
    en: ["how much water do i need", "how much water should i drink", "how many liters of water a day", "how many liters should i drink", "how much water is good"],
  },
  {
    id: "changeTargets", place: "targets",
    ro: ["cum schimb țintele", "cum schimb caloriile", "unde schimb ținta", "cum schimb proteinele zilnice", "vreau să schimb obiectivul", "cum trec pe slăbire", "cum trec pe masă musculară", "unde setez caloriile", "vreau mai multe calorii pe zi", "cum schimb obiectivul de calorii", "cum setez țintele", "unde schimb proteinele", "vreau alte ținte", "cum scad caloriile zilnice"],
    en: ["how do i change my targets", "how do i change my calories", "where do i change my goal", "how do i change my daily protein", "change my target", "switch to gaining muscle", "where do i set my calories"],
  },
  {
    id: "whyTargets", place: "targets",
    ro: ["de unde vin caloriile astea", "cum e calculată ținta", "cum ai calculat caloriile", "de ce am ținta asta", "de ce am ținta asta de calorii", "pe ce bază e calculată ținta", "de ce am atâtea calorii", "de unde știi câte calorii îmi trebuie", "de unde vine numărul de calorii", "pe ce bază e ținta", "cum se calculează caloriile", "cum ai calculat ținta", "cum se calculează ținta"],
    en: ["where do these calories come from", "how is my target calculated", "how did you calculate my calories", "why is this my target", "why do i have so many calories", "why is my target so high", "why is my target so low"],
  },
  {
    id: "startFast", place: "fasting",
    ro: ["cum pornesc postul intermitent", "cum pornesc un post", "unde e postul intermitent", "cum încep postul", "unde e cronometrul de post", "cum opresc postul", "cum încep fasting"],
    en: ["how do i start fasting", "where is intermittent fasting", "how do i start a fast", "where is the fasting timer", "how do i stop the fast"],
  },
  {
    id: "fastHelps",
    ro: ["ajută postul intermitent", "e bun postul intermitent", "merită postul intermitent", "slăbesc cu post intermitent", "ce părere ai de postul intermitent", "ce zici de postul intermitent", "ajută postul intermitent la slăbit", "funcționează postul intermitent", "e rău postul intermitent"],
    en: ["does intermittent fasting help", "is intermittent fasting good", "is fasting worth it", "does fasting work for losing weight", "does fasting work", "is fasting good for losing weight", "what do you think of intermittent fasting"],
  },

  // -------------------------------------------------------------------- weight
  {
    id: "logWeight", place: "weight",
    ro: ["unde adaug greutatea", "cum adaug greutatea", "unde adaug câte kg am", "cum adaug cât cântăresc", "cum adaug kilogramele", "unde mă cântăresc în aplicație"],
    en: ["where do i add my weight", "how do i add my weight", "where do i put how much i weigh", "add a weigh in"],
  },
  {
    id: "kiloOvernight", place: "weight",
    ro: ["m-am îngrășat un kilogram de ieri", "am luat un kilogram peste noapte", "cântarul arată un kilogram în plus", "am un kilogram mai mult ca ieri", "a sărit cântarul", "m-am îngrășat peste noapte", "de ce am luat un kilogram într-o zi", "cum să mă îngraș un kilogram într-o zi", "am pus un kilogram de ieri", "azi am un kilogram în plus față de ieri"],
    en: ["i gained a kilo since yesterday", "i gained a kilo overnight", "the scale shows a kilo more", "i am a kilo heavier than yesterday", "the scale jumped", "why did i gain a kilo in a day"],
  },
  {
    id: "notLosing", place: "weight",
    ro: ["de ce nu slăbesc", "nu mai slăbesc", "stau pe loc", "greutatea nu se mișcă", "greutatea stă pe loc", "nu scade greutatea", "nu slăbesc deloc", "nu reușesc să slăbesc", "am ajuns la un platou", "nu slăbesc nimic", "nu mai scade cântarul", "nu dau jos kilograme"],
    en: ["why am i not losing weight", "i am not losing weight", "my weight is stuck", "my weight is not going down", "i hit a plateau", "i stopped losing weight"],
  },
  {
    id: "howFast",
    ro: ["cât de repede slăbesc", "câte kilograme pe săptămână", "cât e normal să slăbesc pe săptămână", "câte kilograme să slăbesc pe lună", "cât să slăbesc pe lună", "în cât timp slăbesc", "care e un ritm bun de slăbit"],
    en: ["how fast should i lose weight", "how many kilos a week", "how much weight should i lose a week", "how much weight should i lose a month", "what is a good pace to lose weight"],
  },
  {
    id: "belly",
    ro: ["cum scap de burtă", "cum slăbesc la burtă", "cum dau jos burta", "abdomenele dau jos burta", "fac abdomene și am burtă", "cum slăbesc doar de pe burtă", "grăsimea de pe burtă"],
    en: ["how do i lose belly fat", "how do i get rid of my belly", "do sit ups burn belly fat", "how do i lose weight only on my belly", "belly fat"],
  },

  // ---------------------------------------------------------------------- food
  {
    id: "protein",
    ro: ["câte proteine îmi trebuie", "câte proteine să mănânc pe zi", "câte grame de proteine pe zi", "câte proteine mai am", "câte proteine am nevoie", "câte proteine mai am azi"],
    en: ["how much protein do i need", "how much protein should i eat", "how many grams of protein a day", "how much protein a day", "how much protein do i have left", "how much protein today"],
  },
  {
    id: "lateEating",
    ro: ["îngraș dacă mănânc seara", "e rău să mănânc seara târziu", "până la ce oră pot să mănânc", "mă îngraș dacă mănânc noaptea", "e ok să mănânc după ora", "mâncatul seara îngrașă"],
    en: ["do i gain weight if i eat at night", "is it bad to eat late", "until what time can i eat", "does eating at night make you fat", "is it ok to eat late at night"],
  },
  {
    id: "carbs",
    ro: ["îngrașă carbohidrații", "îngrașă pâinea", "îngrașă pastele", "îngrașă cartofii", "îngrașă orezul", "e rea pâinea", "să renunț la carbohidrați", "să renunț la pâine", "sunt răi carbohidrații"],
    en: ["do carbs make you fat", "does bread make you fat", "does pasta make you fat", "do potatoes make you fat", "does rice make you fat", "should i cut carbs", "are carbs bad", "should i give up bread"],
  },
  {
    id: "beforeGym",
    ro: ["ce mănânc înainte de sală", "ce să mănânc înainte de antrenament", "ce e bun înainte de sală", "ce gustare înainte de sală", "mănânc ceva înainte de sală", "cu cât timp înainte de sală mănânc"],
    en: ["what do i eat before the gym", "what should i eat before training", "what is good before the gym", "should i eat before the gym"],
  },
  {
    id: "afterGym",
    ro: ["ce mănânc după sală", "ce să mănânc după antrenament", "ce e bun după sală", "trebuie să mănânc imediat după sală", "cât de repede mănânc după sală"],
    en: ["what do i eat after the gym", "what should i eat after training", "what is good after the gym", "should i eat right after the gym"],
  },
  {
    id: "coffee",
    ro: ["câtă cafea e în regulă", "câte cafele pot să beau pe zi", "câte cafele pe zi", "e rea cafeaua", "e bună cafeaua", "câtă cofeină pe zi", "câtă cafea pot să beau", "e ok cafeaua", "câtă cafea să beau"],
    en: ["how much coffee is ok", "how many coffees can i drink a day", "how much coffee can i drink", "is coffee bad", "is coffee good", "how much caffeine a day"],
  },
  {
    id: "creatine",
    ro: ["să iau creatină", "e bună creatina", "merită creatina", "ajută creatina", "ce părere ai de creatină", "ce zici de creatină", "câtă creatină", "creatina e sigură", "creatina", "e rea creatina"],
    en: ["should i take creatine", "is creatine good", "is creatine worth it", "does creatine help", "does creatine work", "what do you think of creatine", "how much creatine", "is creatine bad", "is creatine safe"],
  },
  {
    id: "fibre",
    ro: ["de unde iau fibre", "ce are fibre", "ce alimente au fibre", "ce are multe fibre", "cum mănânc mai multe fibre", "alimente cu multe fibre", "alimente cu fibre", "câte fibre pe zi"],
    en: ["where do i get fiber", "what has fiber", "what foods have fiber", "what is high in fiber", "how do i eat more fiber", "how much fiber a day"],
  },

  // ------------------------------------------------------------------ training
  {
    id: "startWorkout", place: "train",
    ro: ["cum încep un antrenament", "cum pornesc un antrenament", "unde adaug ce fac la sală", "cum adaug seturile", "cum adaug un antrenament", "unde e antrenamentul"],
    en: ["how do i start a workout", "where do i add what i do at the gym", "how do i add my sets", "how do i add a workout", "where are the workouts"],
  },
  {
    id: "noExercise", place: "train",
    ro: ["nu găsesc un exercițiu", "cum adaug un exercițiu", "exercițiul nu e în listă", "lipsește un exercițiu", "lipsește exercițiul meu", "exercițiul nu apare", "cum adaug un exercițiu nou", "pot adăuga exerciții noi"],
    en: ["i can't find an exercise", "how do i add an exercise", "the exercise is not in the list", "an exercise is missing", "can i add my own exercise"],
  },
  {
    id: "planDays", place: "routines",
    ro: ["cum îmi fac un plan pe zile", "cum fac o rutină", "cum fac un program de sală", "cum fac un plan de antrenament", "cum pun antrenamente pe zile", "plan de sală pe săptămână", "unde sunt rutinele"],
    en: ["how do i make a plan for the week", "how do i make a routine", "how do i make a workout plan", "can i plan workouts by day", "where are my routines", "gym program"],
  },
  {
    id: "cardio", place: "cardio",
    ro: ["cum adaug alergarea", "unde adaug cardio", "cum adaug bicicleta", "cum adaug banda", "am alergat unde adaug", "cum adaug mersul pe jos", "cum adaug o plimbare", "unde adaug alergatul", "am fost cu bicicleta unde adaug"],
    en: ["how do i add running", "where do i add cardio", "how do i add cycling", "how do i add the treadmill", "i went running where do i add it", "how do i add a walk"],
  },
  {
    id: "burned",
    ro: ["de ce nu se adaugă caloriile arse", "pot mânca înapoi caloriile arse", "se adaugă caloriile arse", "caloriile arse la sală nu se adaugă", "pot să mănânc mai mult dacă fac sală", "am ars calorii pot să mănânc mai mult", "caloriile arse se scad", "caloriile arse nu apar", "caloriile arse se pun la total"],
    en: ["why are burned calories not added", "can i eat back burned calories", "are burned calories added", "do burned calories count", "are exercise calories added", "can i eat more if i train", "i burned calories can i eat more", "exercise calories are not added"],
  },
  {
    id: "howOften",
    ro: ["de câte ori pe săptămână să mă antrenez", "de câte ori pe săptămână la sală", "câte zile pe săptămână să fac sală", "cât de des să mă antrenez", "câte antrenamente pe săptămână", "de câte ori să fac sală"],
    en: ["how many times a week should i train", "how often should i go to the gym", "how many days a week should i train", "how many workouts a week"],
  },

  // ------------------------------------------------------- Ollie and the streak
  {
    id: "streakRule",
    ro: ["cum merge seria", "de ce nu a crescut seria", "de ce am pierdut seria", "cum crește seria", "de ce s-a resetat seria", "cum cresc seria", "ce e seria", "când crește seria", "cum se calculează seria"],
    en: ["how does the streak work", "why did my streak not grow", "why did i lose my streak", "how do i grow my streak", "why did my streak reset", "what is the streak"],
  },
  {
    id: "hearts",
    ro: ["de ce ai pierdut o inimioară", "de ce ești somnoros", "de ce ți-e somn", "ce sunt inimioarele", "cum îți dau o inimioară", "cum primești inimioare", "de ce ai mai puține inimioare", "inimioarele", "cum îți cresc inimioarele", "la ce folosesc inimioarele", "de ce ți-a scăzut o inimioară"],
    en: ["why did you lose a heart", "why are you sleepy", "why are you tired", "what are the hearts", "how do i give you a heart", "how do you get hearts", "why do you have fewer hearts", "why are you sad"],
  },
  {
    id: "clothes", place: "wardrobe",
    ro: ["de unde primești haine", "cum primești haine", "cum deblochez haine", "cum câștig haine", "cum te îmbrac", "unde e garderoba", "cum îți schimb hainele", "cum îți iau haine noi", "cum fac rost de haine", "hainele", "unde sunt hainele"],
    en: ["where do you get clothes", "how do you get clothes", "how do i unlock clothes", "how do i dress you", "where is the wardrobe", "how do i change your clothes"],
  },

  // ------------------------------------------------------ settings and account
  {
    id: "reminders", place: "settings-app",
    ro: ["cum opresc notificările", "cum schimb notificările", "primesc prea multe notificări", "cum schimb ora notificărilor", "nu vreau notificări", "cum pornesc notificările", "nu primesc notificări", "notificările", "oprește notificările", "cum dau jos notificările"],
    en: ["how do i turn off notifications", "how do i change the notifications", "i get too many notifications", "how do i change the time of the reminder", "i don't want notifications", "how do i turn on notifications", "i don't get notifications"],
  },
  {
    id: "language", place: "settings-preferences",
    ro: ["cum schimb limba", "cum schimb tema", "cum trec pe engleză", "vreau aplicația în engleză", "cum pornesc tema întunecată", "unde e tema întunecată", "cum pun tema închisă", "cum trec pe tema luminoasă", "unde e modul întunecat", "unde e dark mode"],
    en: ["how do i change the language", "how do i change the theme", "how do i switch to romanian", "where is dark mode", "how do i turn on the light theme", "is there a dark theme"],
  },
  {
    id: "export", place: "settings-data",
    ro: ["cum îmi descarc datele", "cum fac un pdf", "cum descarc un pdf", "trimit datele la nutriționist", "cum export datele", "vreau un raport", "raport pdf", "cum scot un raport", "raport pentru nutriționist", "cum trimit jurnalul la nutriționist", "pot face un pdf pentru nutriționist", "cum export jurnalul"],
    en: ["how do i download my data", "how do i make a pdf", "how do i export my data", "i want a report", "export to pdf", "a report for my nutritionist", "export the journal"],
  },
  {
    id: "deleteAccount", place: "settings-danger",
    ro: ["cum îmi șterg contul", "vreau să o iau de la capăt", "cum resetez progresul", "cum resetez", "cum șterg tot", "cum șterg datele mele", "vreau să o iau de la zero", "cum resetez aplicația", "șterge contul"],
    en: ["how do i delete my account", "i want to start over", "how do i reset my progress", "start over from zero", "how do i delete everything", "start over from scratch", "delete account"],
  },
  {
    id: "offline",
    ro: ["merge fără internet", "merge offline", "pot folosi aplicația fără internet", "pot folosi offline", "ce se întâmplă dacă nu am internet", "nu am net ce se întâmplă"],
    en: ["does it work without internet", "does it work offline", "can i use the app without internet", "can i use it offline", "what happens if i have no internet", "does it work with no internet"],
  },
  {
    id: "limits", place: "settings-ai-limits",
    ro: ["câte poze mai am azi", "câte mesaje mai am", "câte mesaje mai pot trimite", "de ce nu mai pot face poze", "de ce nu mai pot scana", "câte poze pe zi", "câte poze mai pot face", "care e limita de poze", "care e limita", "câte scanări pe zi", "am atins limita de mesaje", "am atins limita"],
    en: ["how many photos do i have left", "how many messages do i have left", "how many messages can i send", "why can't i take more photos", "what is the photo limit", "how many scans a day", "message limit"],
  },
  {
    id: "report", place: "settings",
    ro: ["ceva nu merge", "aplicația nu merge", "am găsit o problemă", "am o problemă cu aplicația", "aplicația se blochează", "unde raportez o problemă", "unde spun că am o problemă", "aplicația are o eroare", "cum vă contactez", "am o idee pentru aplicație", "cui îi spun că nu merge"],
    en: ["something does not work", "it is broken", "the app does not work", "i found a problem", "where do i report a problem", "the app has a bug", "how do i contact you", "i have an idea for the app"],
  },

  // --------------------------------- the quick questions above the field, typed
  {
    id: "caloriesLeft",
    ro: ["cât mai pot mânca azi", "câte calorii mai am", "câte calorii mi-au rămas", "câte calorii mai am azi", "cât mai am de mâncat azi", "câte calorii mai pot mânca", "câte calorii mai am de mâncat", "cât mi-a rămas azi"],
    en: ["how much can i still eat today", "how many calories can i still eat", "how many calories do i have left", "how many calories are left", "how many calories left today"],
  },
  {
    id: "streak",
    ro: ["cum stau cu seria", "cum stă seria", "câte zile la rând am", "cât e seria mea"],
    en: ["how is my streak", "how many days in a row do i have", "how long is my streak"],
  },
  {
    id: "weekProgress",
    ro: ["cum îmi merge săptămâna", "cum stau săptămâna asta", "cum a fost săptămâna mea", "cum merge săptămâna"],
    en: ["how is my week going", "how was my week", "how am i doing this week"],
  },
  {
    id: "water",
    ro: ["am băut destulă apă", "câtă apă am băut", "câtă apă mai am de băut", "am băut destulă apă azi", "câtă apă am băut azi", "câtă apă mi-a rămas", "câtă apă am băut până acum", "cât am băut azi"],
    en: ["have i had enough water", "how much water have i had", "how much water is left", "did i drink enough water today"],
  },
  {
    id: "topFood",
    ro: ["ce a avut azi cele mai multe calorii", "care masă a avut cele mai multe calorii", "ce am mâncat cel mai caloric azi"],
    en: ["what had the most calories today", "which meal had the most calories"],
  },
  {
    id: "weightForecast",
    ro: ["încotro merge greutatea mea", "cât o să am peste o lună", "câte kg o să am peste o lună", "ce greutate o să am"],
    en: ["where is my weight heading", "how much will i weigh in a month", "what will i weigh in a month", "what will my weight be"],
  },
] as const satisfies readonly KnownQuestion[];

export type KnownId = (typeof KNOWN)[number]["id"];
