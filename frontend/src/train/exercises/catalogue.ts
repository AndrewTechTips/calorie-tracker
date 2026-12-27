// The app's own exercises: what people call them in a Romanian gym, their
// English name, what they are done with and how they are counted. How each is
// done is in howto.{ro,en}.ts, looked for by find.ts.
//
// The English name is what a set is stored under, so it does not change:
// history is found by it. Another name for the same thing goes with the other
// words.
export type Group = "chest" | "back" | "shoulders" | "biceps" | "triceps" | "legs" | "glutes" | "calves" | "abs" | "full";
export type Equipment = "bar" | "dumbbell" | "machine" | "cable" | "body" | "kettlebell" | "band" | "other";
/** What a set is counted in. "time" is seconds, kept where the repetitions are. */
export type Unit = "kg" | "reps" | "time";

export interface Exercise {
  id: string;
  group: Group;
  ro: string;
  en: string;
  equipment: Equipment;
  unit: Unit;
  /** The one it is for, then those that help. */
  muscles: string[];
  /** What else it is called, in both languages. */
  words: string[];
  popular: boolean;
}

/** In the order a workout is spoken of: "chest and triceps". */
export const GROUPS: Group[] = ["chest", "back", "shoulders", "biceps", "triceps", "legs", "glutes", "calves", "abs", "full"];

/** What a set of each group is stored as. The server prices by it, and the
 *  muscle map (muscleStats.ts) gathers these into its six. */
export const CATEGORY: Record<Group, string> = {
  chest: "Chest",
  back: "Back",
  shoulders: "Shoulders",
  biceps: "Biceps",
  triceps: "Triceps",
  legs: "Legs",
  glutes: "Glutes",
  calves: "Calves",
  abs: "Abs",
  full: "Full body",
};

/** A first workout for somebody with no history: a big movement, then smaller
 *  ones that do not repeat it. */
export const STARTERS: Record<Group, string[]> = {
  chest: ["bench-press", "db-incline-press", "pec-deck", "cable-fly", "push-up"],
  back: ["lat-pulldown", "cable-row", "db-row", "back-extension", "close-lat-pulldown"],
  shoulders: ["db-shoulder-press", "lateral-raise", "rear-delt-fly", "face-pull", "machine-shoulder-press"],
  biceps: ["db-curl", "hammer-curl", "preacher-curl", "cable-curl"],
  triceps: ["triceps-pushdown", "overhead-db-extension", "close-grip-bench", "rope-pushdown"],
  legs: ["back-squat", "leg-press", "db-romanian-deadlift", "leg-extension", "lying-leg-curl"],
  glutes: ["hip-thrust", "bulgarian-split-squat", "cable-kickback", "abductor-machine"],
  calves: ["standing-calf-raise", "seated-calf-raise"],
  abs: ["crunch", "plank", "lying-leg-raise", "russian-twist"],
  full: ["goblet-squat", "push-up", "db-row", "glute-bridge", "plank"],
};

type Row = [id: string, group: Group, ro: string, en: string, equipment: Equipment, unit: Unit, muscles: string, words: string, popular?: 1];

const ROWS: Row[] = [
  // chest
  ["bench-press", "chest", "Împins la piept cu bara", "Bench press", "bar", "kg", "chest triceps shoulders", "bench, bench press, impins culcat, impins orizontal, impins la banca, presa piept", 1],
  ["incline-bench-press", "chest", "Împins înclinat cu bara", "Incline bench press", "bar", "kg", "chest shoulders triceps", "incline bench, piept inclinat, impins la banca inclinata, piept sus", 1],
  ["decline-bench-press", "chest", "Împins declinat cu bara", "Decline bench press", "bar", "kg", "chest triceps", "decline bench, piept declinat, piept jos"],
  ["db-bench-press", "chest", "Împins la piept cu gantere", "Dumbbell bench press", "dumbbell", "kg", "chest triceps shoulders", "dumbbell press, impins culcat cu gantere", 1],
  ["db-incline-press", "chest", "Împins înclinat cu gantere", "Incline dumbbell press", "dumbbell", "kg", "chest shoulders triceps", "incline dumbbell press, piept inclinat gantere, impins la banca inclinata, piept sus", 1],
  ["db-floor-press", "chest", "Împins de pe podea cu gantere", "Dumbbell floor press", "dumbbell", "kg", "chest triceps", "floor press"],
  ["smith-bench-press", "chest", "Împins la piept la Smith", "Smith machine bench press", "machine", "kg", "chest triceps shoulders", "multi press, smith"],
  ["machine-chest-press", "chest", "Împins la piept la aparat", "Machine chest press", "machine", "kg", "chest triceps", "chest press, presa piept aparat, hammer", 1],
  ["db-fly", "chest", "Fluturări cu gantere", "Dumbbell fly", "dumbbell", "kg", "chest", "fly, flye, fluturari culcat"],
  ["db-incline-fly", "chest", "Fluturări înclinat cu gantere", "Incline dumbbell fly", "dumbbell", "kg", "chest shoulders", "incline fly"],
  ["cable-fly", "chest", "Fluturări la scripete", "Cable fly", "cable", "kg", "chest", "cable fly, cable crossover, crossover, fluturari la cablu", 1],
  ["low-cable-fly", "chest", "Fluturări la scripete, de jos în sus", "Low-to-high cable fly", "cable", "kg", "chest shoulders", "low cable fly, piept sus cablu, piept sus"],
  ["pec-deck", "chest", "Fluturări la aparat (pec deck)", "Pec deck", "machine", "kg", "chest", "pec deck, butterfly, peck deck, machine fly", 1],
  ["push-up", "chest", "Flotări", "Push-up", "body", "reps", "chest triceps abs", "push up, pushup, pompari", 1],
  ["incline-push-up", "chest", "Flotări cu mâinile pe bancă", "Incline push-up", "body", "reps", "chest triceps", "flotari usoare, flotari inclinate"],
  ["decline-push-up", "chest", "Flotări cu picioarele pe bancă", "Decline push-up", "body", "reps", "chest shoulders triceps", "flotari declinate"],
  ["knee-push-up", "chest", "Flotări pe genunchi", "Knee push-up", "body", "reps", "chest triceps", "flotari usoare"],
  ["chest-dip", "chest", "Flotări la paralele, pentru piept", "Chest dip", "body", "reps", "chest triceps shoulders", "dips, dip, paralele, piept jos", 1],
  ["db-pullover", "chest", "Pullover cu gantera", "Dumbbell pullover", "dumbbell", "kg", "chest back", "pullover, pulover"],
  // back
  ["deadlift", "back", "Îndreptări", "Deadlift", "bar", "kg", "back glutes hamstrings", "deadlift, indreptari cu bara, indreptari clasice", 1],
  ["sumo-deadlift", "back", "Îndreptări sumo", "Sumo deadlift", "bar", "kg", "glutes back innerThighs", "sumo"],
  ["trap-bar-deadlift", "back", "Îndreptări cu bara hexagonală", "Trap bar deadlift", "bar", "kg", "quads glutes back", "trap bar, hex bar"],
  ["db-deadlift", "back", "Îndreptări cu gantere", "Dumbbell deadlift", "dumbbell", "kg", "back glutes hamstrings", "deadlift gantere"],
  ["rack-pull", "back", "Îndreptări de la genunchi", "Rack pull", "bar", "kg", "back traps glutes", "rack pull, indreptari partiale"],
  ["pull-up", "back", "Tracțiuni", "Pull-up", "body", "reps", "back biceps", "pull up, pullup, tractiuni la bara fixa, bara fixa, spate latime, tractiuni priza larga, dorsali", 1],
  ["chin-up", "back", "Tracțiuni cu palmele spre tine", "Chin-up", "body", "reps", "back biceps", "chin up, chinup, tractiuni supinat, tractiuni priza inversa"],
  ["assisted-pull-up", "back", "Tracțiuni asistate", "Assisted pull-up", "machine", "kg", "back biceps", "tractiuni la aparat, gravitron, tractiuni cu banda"],
  ["lat-pulldown", "back", "Tracțiuni la helcometru", "Lat pulldown", "cable", "kg", "back biceps", "lat pulldown, helcometru, pulldown, tras la piept, spate latime, spate la aparat, tractiuni priza larga, dorsali", 1],
  ["close-lat-pulldown", "back", "Helcometru cu priză îngustă", "Close-grip lat pulldown", "cable", "kg", "back biceps", "close grip pulldown, helcometru ingust, tractiuni la helcometru"],
  ["reverse-lat-pulldown", "back", "Helcometru cu palmele spre tine", "Reverse-grip lat pulldown", "cable", "kg", "back biceps", "helcometru supinat, helcometru invers"],
  ["one-arm-pulldown", "back", "Helcometru cu un braț", "One-arm lat pulldown", "cable", "kg", "back biceps", "single arm pulldown"],
  ["straight-arm-pulldown", "back", "Tras la scripete cu brațele întinse", "Straight-arm pulldown", "cable", "kg", "back triceps", "straight arm pulldown, pullover la cablu"],
  ["barbell-row", "back", "Ramat cu bara", "Barbell row", "bar", "kg", "back biceps lowerBack", "barbell row, bent over row, ramat aplecat, spate grosime, rameaza", 1],
  ["db-row", "back", "Ramat cu gantera", "Dumbbell row", "dumbbell", "kg", "back biceps", "dumbbell row, one arm row, ramat cu un brat", 1],
  ["chest-supported-row", "back", "Ramat cu pieptul sprijinit", "Chest-supported row", "dumbbell", "kg", "back rearShoulders biceps", "chest supported row, ramat pe banca inclinata"],
  ["t-bar-row", "back", "Ramat la bara T", "T-bar row", "machine", "kg", "back biceps", "t bar, t-bar, tbar"],
  ["cable-row", "back", "Ramat la scripete", "Seated cable row", "cable", "kg", "back biceps", "seated row, cable row, ramat la cablu, ramat din sezut, spate grosime", 1],
  ["machine-row", "back", "Ramat la aparat", "Machine row", "machine", "kg", "back biceps", "row machine, hammer row, spate la aparat"],
  ["inverted-row", "back", "Ramat cu greutatea corpului", "Inverted row", "body", "reps", "back biceps", "inverted row, australian pull up, tractiuni australiene, ramat trx"],
  ["renegade-row", "back", "Ramat din poziție de flotare", "Renegade row", "dumbbell", "kg", "back abs", "renegade row"],
  ["back-extension", "back", "Extensii de spate", "Back extension", "body", "reps", "lowerBack glutes hamstrings", "hiperextensii, hyperextension, lombari, spate jos", 1],
  ["superman", "back", "Superman", "Superman", "body", "reps", "lowerBack glutes", "lombari, extensii pe burta"],
  ["good-morning", "back", "Aplecări cu bara pe umeri (good morning)", "Good morning", "bar", "kg", "hamstrings lowerBack glutes", "good morning, lombari"],
  ["bb-shrug", "back", "Ridicări din umeri cu bara (trapez)", "Barbell shrug", "bar", "kg", "traps", "shrugs, shrug, trapez"],
  ["db-shrug", "back", "Ridicări din umeri cu gantere (trapez)", "Dumbbell shrug", "dumbbell", "kg", "traps", "shrugs, shrug, trapez", 1],
  // shoulders
  ["overhead-press", "shoulders", "Împins deasupra capului cu bara", "Overhead press", "bar", "kg", "shoulders triceps", "overhead press, ohp, military press, presa militara, umeri cu bara, impins din umeri", 1],
  ["db-shoulder-press", "shoulders", "Împins deasupra capului cu gantere", "Dumbbell shoulder press", "dumbbell", "kg", "shoulders triceps", "shoulder press, umeri cu gantere, impins din umeri", 1],
  ["arnold-press", "shoulders", "Împins Arnold", "Arnold press", "dumbbell", "kg", "shoulders triceps", "arnold press, umeri cu gantere"],
  ["machine-shoulder-press", "shoulders", "Împins pentru umeri la aparat", "Machine shoulder press", "machine", "kg", "shoulders triceps", "umeri la aparat, presa umeri", 1],
  ["smith-shoulder-press", "shoulders", "Împins pentru umeri la Smith", "Smith machine shoulder press", "machine", "kg", "shoulders triceps", "umeri la smith"],
  ["landmine-press", "shoulders", "Împins cu bara în colț (landmine)", "Landmine press", "bar", "kg", "shoulders chest", "landmine"],
  ["push-press", "shoulders", "Împins cu avânt din picioare", "Push press", "bar", "kg", "shoulders triceps quads", "push press"],
  ["lateral-raise", "shoulders", "Ridicări laterale cu gantere", "Lateral raise", "dumbbell", "kg", "shoulders", "lateral raise, lateral raises, laterale, umar lateral", 1],
  ["cable-lateral-raise", "shoulders", "Ridicări laterale la scripete", "Cable lateral raise", "cable", "kg", "shoulders", "laterale la cablu"],
  ["machine-lateral-raise", "shoulders", "Ridicări laterale la aparat", "Machine lateral raise", "machine", "kg", "shoulders", "laterale la aparat"],
  ["front-raise", "shoulders", "Ridicări în față", "Front raise", "dumbbell", "kg", "shoulders", "front raise, ridicari frontale"],
  ["rear-delt-fly", "shoulders", "Fluturări pentru umărul din spate", "Rear delt fly", "dumbbell", "kg", "rearShoulders back", "rear delt, reverse fly, umar posterior, deltoid posterior, fluturari aplecat", 1],
  ["reverse-pec-deck", "shoulders", "Fluturări inverse la aparat", "Reverse pec deck", "machine", "kg", "rearShoulders back", "reverse pec deck, reverse butterfly, umar posterior aparat"],
  ["face-pull", "shoulders", "Tras spre față la scripete (face pull)", "Face pull", "cable", "kg", "rearShoulders traps", "face pull, facepull, tractiune la fata", 1],
  ["upright-row", "shoulders", "Ramat vertical", "Upright row", "bar", "kg", "shoulders traps", "upright row, tras la barbie"],
  ["pike-push-up", "shoulders", "Flotări cu șoldul sus", "Pike push-up", "body", "reps", "shoulders triceps", "pike push up, flotari pentru umeri"],
  ["handstand-push-up", "shoulders", "Flotări în mâini", "Handstand push-up", "body", "reps", "shoulders triceps", "handstand"],
  // biceps
  ["bb-curl", "biceps", "Flexii biceps cu bara", "Barbell curl", "bar", "kg", "biceps forearms", "barbell curl, biceps cu bara, flexii cu bara", 1],
  ["ez-curl", "biceps", "Flexii biceps cu bara EZ", "EZ-bar curl", "bar", "kg", "biceps forearms", "ez curl, bara z, bara w, biceps cu bara", 1],
  ["db-curl", "biceps", "Flexii biceps cu gantere", "Dumbbell curl", "dumbbell", "kg", "biceps forearms", "dumbbell curl, bicep curl, biceps cu gantere, dumbbell bicep curl", 1],
  ["hammer-curl", "biceps", "Flexii ciocan", "Hammer curl", "dumbbell", "kg", "biceps forearms", "hammer curl, hammer, ciocan", 1],
  ["incline-curl", "biceps", "Flexii biceps pe bancă înclinată", "Incline dumbbell curl", "dumbbell", "kg", "biceps", "incline curl"],
  ["concentration-curl", "biceps", "Flexii concentrate", "Concentration curl", "dumbbell", "kg", "biceps", "concentration curl, biceps concentrat"],
  ["preacher-curl", "biceps", "Flexii la banca Scott", "Preacher curl", "bar", "kg", "biceps", "preacher curl, scott, biceps la banca scott, larry scott", 1],
  ["machine-curl", "biceps", "Flexii biceps la aparat", "Machine curl", "machine", "kg", "biceps", "biceps la aparat"],
  ["cable-curl", "biceps", "Flexii biceps la scripete", "Cable curl", "cable", "kg", "biceps", "cable curl, biceps la cablu", 1],
  ["rope-hammer-curl", "biceps", "Flexii ciocan cu frânghia", "Rope hammer curl", "cable", "kg", "biceps forearms", "biceps cu franghia, biceps cu sfoara"],
  ["reverse-curl", "biceps", "Flexii cu palmele în jos", "Reverse curl", "bar", "kg", "forearms biceps", "reverse curl, antebrat"],
  ["wrist-curl", "biceps", "Flexii pentru antebraț", "Wrist curl", "dumbbell", "kg", "forearms", "wrist curl, incheietura, antebrat"],
  ["farmers-walk", "biceps", "Mers cu greutăți în mâini", "Farmer's walk", "dumbbell", "time", "forearms traps abs", "farmer walk, farmers carry, mersul fermierului, priza, antebrat"],
  ["dead-hang", "biceps", "Atârnat de bară", "Dead hang", "body", "time", "forearms back", "dead hang, priza, antebrat"],
  // triceps
  ["triceps-pushdown", "triceps", "Extensii triceps la scripete", "Triceps pushdown", "cable", "kg", "triceps", "pushdown, cable pushdown, triceps la cablu, triceps cu bara la scripete", 1],
  ["rope-pushdown", "triceps", "Extensii triceps cu frânghia", "Rope pushdown", "cable", "kg", "triceps", "rope pushdown, triceps cu sfoara, triceps la cablu", 1],
  ["overhead-cable-extension", "triceps", "Extensii triceps deasupra capului la scripete", "Overhead cable triceps extension", "cable", "kg", "triceps", "overhead extension, triceps la cablu peste cap"],
  ["overhead-db-extension", "triceps", "Extensii triceps deasupra capului cu gantera", "Overhead dumbbell extension", "dumbbell", "kg", "triceps", "overhead triceps extension, triceps peste cap", 1],
  ["skull-crusher", "triceps", "Extensii triceps culcat (franceză)", "Skull crusher", "bar", "kg", "triceps", "skull crusher, skullcrusher, triceps franceza, presa franceza, extensii franceze", 1],
  ["triceps-kickback", "triceps", "Extensii triceps în spate cu gantera", "Triceps kickback", "dumbbell", "kg", "triceps", "kickback"],
  ["close-grip-bench", "triceps", "Împins cu priză îngustă", "Close-grip bench press", "bar", "kg", "triceps chest", "close grip bench, triceps cu bara, impins la piept ingust", 1],
  ["triceps-dip", "triceps", "Flotări la paralele, pentru triceps", "Triceps dip", "body", "reps", "triceps chest", "dips, dip, paralele", 1],
  ["bench-dip", "triceps", "Flotări cu mâinile pe bancă, la spate", "Bench dip", "body", "reps", "triceps shoulders", "bench dips, triceps la banca"],
  ["diamond-push-up", "triceps", "Flotări diamant", "Diamond push-up", "body", "reps", "triceps chest", "diamond push up, flotari cu palmele apropiate"],
  ["machine-triceps", "triceps", "Extensii triceps la aparat", "Machine triceps extension", "machine", "kg", "triceps", "triceps la aparat"],
  // legs
  ["back-squat", "legs", "Genuflexiuni cu bara", "Back squat", "bar", "kg", "quads glutes lowerBack", "squat, back squat, barbell squat, barbell back squat, genoflexiuni", 1],
  ["front-squat", "legs", "Genuflexiuni cu bara în față", "Front squat", "bar", "kg", "quads glutes abs", "front squat, genuflexiuni frontale"],
  ["goblet-squat", "legs", "Genuflexiuni cu gantera la piept", "Goblet squat", "dumbbell", "kg", "quads glutes", "goblet squat, genuflexiuni cu gantera, genuflexiuni cu kettlebell", 1],
  ["smith-squat", "legs", "Genuflexiuni la Smith", "Smith machine squat", "machine", "kg", "quads glutes", "smith squat, multi press"],
  ["hack-squat", "legs", "Hack squat", "Hack squat", "machine", "kg", "quads glutes", "hack squat, hacken, genuflexiuni la aparat", 1],
  ["box-squat", "legs", "Genuflexiuni pe cutie", "Box squat", "bar", "kg", "quads glutes hamstrings", "box squat"],
  ["bodyweight-squat", "legs", "Genuflexiuni fără greutate", "Bodyweight squat", "body", "reps", "quads glutes", "air squat, genuflexiuni acasa", 1],
  ["jump-squat", "legs", "Genuflexiuni cu săritură", "Jump squat", "body", "reps", "quads glutes calves", "jump squat"],
  ["pistol-squat", "legs", "Genuflexiuni pe un picior", "Pistol squat", "body", "reps", "quads glutes", "pistol squat"],
  ["wall-sit", "legs", "Scaunul la perete", "Wall sit", "body", "time", "quads", "wall sit, stat la perete"],
  ["leg-press", "legs", "Presă de picioare", "Leg press", "machine", "kg", "quads glutes", "leg press, presa picioare, presa la 45 de grade", 1],
  ["leg-extension", "legs", "Extensii pentru cvadriceps", "Leg extension", "machine", "kg", "quads", "leg extension, extensii picioare, extensii la aparat, cvadriceps, quads", 1],
  ["lying-leg-curl", "legs", "Flexii femurali culcat", "Lying leg curl", "machine", "kg", "hamstrings", "leg curl, flexii picioare, femurali", 1],
  ["seated-leg-curl", "legs", "Flexii femurali din șezut", "Seated leg curl", "machine", "kg", "hamstrings", "leg curl, seated leg curl, flexii picioare, femurali", 1],
  ["nordic-curl", "legs", "Flexii nordice", "Nordic curl", "body", "reps", "hamstrings", "nordic curl, femurali"],
  ["romanian-deadlift", "legs", "Îndreptări românești", "Romanian deadlift", "bar", "kg", "hamstrings glutes lowerBack", "romanian deadlift, rdl, indreptari cu picioarele drepte, femurali", 1],
  ["db-romanian-deadlift", "legs", "Îndreptări românești cu gantere", "Dumbbell Romanian deadlift", "dumbbell", "kg", "hamstrings glutes lowerBack", "rdl cu gantere, dumbbell rdl, femurali", 1],
  ["single-leg-rdl", "legs", "Îndreptări românești pe un picior", "Single-leg Romanian deadlift", "dumbbell", "kg", "hamstrings glutes", "single leg rdl"],
  ["lunge", "legs", "Fandări pe loc", "Lunge", "dumbbell", "kg", "quads glutes", "lunge, lunges, fandari cu gantere", 1],
  ["walking-lunge", "legs", "Fandări mergând", "Walking lunge", "dumbbell", "kg", "quads glutes", "walking lunge, walking lunges", 1],
  ["reverse-lunge", "legs", "Fandări în spate", "Reverse lunge", "dumbbell", "kg", "glutes quads", "reverse lunge, fandari inapoi"],
  ["lateral-lunge", "legs", "Fandări laterale", "Lateral lunge", "dumbbell", "kg", "glutes innerThighs quads", "side lunge"],
  ["jump-lunge", "legs", "Fandări cu săritură", "Jumping lunge", "body", "reps", "quads glutes calves", "lunge jump, jumping lunge"],
  ["bulgarian-split-squat", "legs", "Genuflexiuni bulgărești", "Bulgarian split squat", "dumbbell", "kg", "quads glutes", "bulgarian split squat, bulgaresti, split squat", 1],
  ["step-up", "legs", "Urcări pe bancă", "Step-up", "dumbbell", "kg", "quads glutes", "step up, step ups, urcari pe cutie"],
  ["adductor-machine", "legs", "Apropieri coapse la aparat (adductori)", "Hip adduction machine", "machine", "kg", "innerThighs", "adductori, interior coapse, adductor", 1],
  // glutes
  ["hip-thrust", "glutes", "Hip thrust cu bara", "Hip thrust", "bar", "kg", "glutes hamstrings", "hip thrust, impins din sold, fesieri, ridicari de bazin cu bara, fund, sold", 1],
  ["machine-hip-thrust", "glutes", "Hip thrust la aparat", "Machine hip thrust", "machine", "kg", "glutes hamstrings", "hip thrust aparat, fesieri"],
  ["glute-bridge", "glutes", "Ridicări de bazin", "Glute bridge", "body", "reps", "glutes hamstrings", "glute bridge, podul, pod, fesieri, fund, bucati", 1],
  ["single-leg-bridge", "glutes", "Ridicări de bazin pe un picior", "Single-leg glute bridge", "body", "reps", "glutes hamstrings", "single leg bridge, fesieri"],
  ["cable-kickback", "glutes", "Împins cu piciorul în spate la scripete", "Cable glute kickback", "cable", "kg", "glutes", "glute kickback, kickback fese, fesieri la cablu, fund", 1],
  ["machine-kickback", "glutes", "Împins cu piciorul în spate la aparat", "Machine glute kickback", "machine", "kg", "glutes", "glute machine, fesieri la aparat"],
  ["donkey-kick", "glutes", "Lovituri în spate din patru labe", "Donkey kick", "body", "reps", "glutes", "donkey kicks, fesieri"],
  ["abductor-machine", "glutes", "Depărtări coapse la aparat (abductori)", "Hip abduction machine", "machine", "kg", "glutes", "abductori, abductor, exterior coapse, fesieri, fund", 1],
  ["cable-pull-through", "glutes", "Tras printre picioare la scripete", "Cable pull-through", "cable", "kg", "glutes hamstrings", "pull through, fesieri"],
  ["sumo-squat", "glutes", "Genuflexiuni sumo cu gantera", "Sumo squat", "dumbbell", "kg", "glutes innerThighs quads", "sumo squat, plie"],
  ["kettlebell-swing", "glutes", "Balans cu kettlebell", "Kettlebell swing", "kettlebell", "kg", "glutes hamstrings lowerBack", "kettlebell swing, swing, swings", 1],
  ["side-band-walk", "glutes", "Pași laterali cu banda", "Lateral band walk", "band", "reps", "glutes", "band walk, crab walk, mers lateral cu elastic"],
  // calves
  ["standing-calf-raise", "calves", "Ridicări pe vârfuri în picioare", "Standing calf raise", "machine", "kg", "calves", "calf raise, calf raises, gambe, ridicari pe varfuri", 1],
  ["seated-calf-raise", "calves", "Ridicări pe vârfuri din șezut", "Seated calf raise", "machine", "kg", "calves", "seated calf raise, gambe", 1],
  ["leg-press-calf", "calves", "Ridicări pe vârfuri la presă", "Leg press calf raise", "machine", "kg", "calves", "gambe la presa"],
  ["bodyweight-calf-raise", "calves", "Ridicări pe vârfuri fără greutate", "Bodyweight calf raise", "body", "reps", "calves", "gambe acasa"],
  ["tibialis-raise", "calves", "Ridicări de vârfuri, cu spatele la perete", "Tibialis raise", "body", "reps", "shins", "tibialis, tibial"],
  // abs
  ["crunch", "abs", "Abdomene", "Crunch", "body", "reps", "abs", "crunch, crunches, burta, abs", 1],
  ["sit-up", "abs", "Ridicări de trunchi", "Sit-up", "body", "reps", "abs hips", "abdomene complete, sit up, sit ups"],
  ["bicycle-crunch", "abs", "Abdomene bicicletă", "Bicycle crunch", "body", "reps", "abs obliques", "bicycle crunch, oblici", 1],
  ["cable-crunch", "abs", "Abdomene la scripete", "Cable crunch", "cable", "kg", "abs", "cable crunch, abdomene la cablu", 1],
  ["machine-crunch", "abs", "Abdomene la aparat", "Machine crunch", "machine", "kg", "abs", "ab machine"],
  ["reverse-crunch", "abs", "Abdomene inverse", "Reverse crunch", "body", "reps", "abs", "reverse crunch, abdomen jos, burta de jos"],
  ["plank", "abs", "Plank", "Plank", "body", "time", "abs shoulders", "plank, scandura, planc, burta", 1],
  ["side-plank", "abs", "Plank lateral", "Side plank", "body", "time", "obliques", "side plank, scandura laterala, oblici", 1],
  ["plank-shoulder-tap", "abs", "Plank cu atingerea umerilor", "Plank shoulder tap", "body", "reps", "abs shoulders", "shoulder taps"],
  ["hanging-leg-raise", "abs", "Ridicări de picioare din atârnat", "Hanging leg raise", "body", "reps", "abs hips", "hanging leg raise, abdomen jos, ridicari de genunchi", 1],
  ["lying-leg-raise", "abs", "Ridicări de picioare culcat", "Lying leg raise", "body", "reps", "abs hips", "leg raise, leg raises, abdomen jos, burta de jos", 1],
  ["captains-chair", "abs", "Ridicări de genunchi la paralele", "Captain's chair knee raise", "body", "reps", "abs hips", "captain chair, knee raise, genunchi la piept"],
  ["ab-wheel", "abs", "Roata pentru abdomene", "Ab wheel rollout", "other", "reps", "abs shoulders", "ab wheel, rollout, roata"],
  ["russian-twist", "abs", "Răsuciri rusești", "Russian twist", "body", "reps", "obliques abs", "russian twist, oblici, rasuciri", 1],
  ["woodchopper", "abs", "Răsuciri la scripete", "Cable woodchopper", "cable", "kg", "obliques abs", "woodchopper, wood chop, oblici"],
  ["pallof-press", "abs", "Împins în față la scripete, fără răsucire", "Pallof press", "cable", "kg", "abs obliques", "pallof, antirotatie"],
  ["dead-bug", "abs", "Dead bug", "Dead bug", "body", "reps", "abs", "dead bug, gandacul"],
  ["hollow-hold", "abs", "Barca pe spate", "Hollow hold", "body", "time", "abs hips", "hollow body, hollow hold"],
  ["mountain-climber", "abs", "Alpinist (mountain climbers)", "Mountain climber", "body", "reps", "abs hips", "mountain climbers, alpinistul", 1],
  // full
  ["burpee", "full", "Burpees", "Burpee", "body", "reps", "wholeBody", "burpee", 1],
  ["db-thruster", "full", "Genuflexiuni cu împins deasupra capului", "Dumbbell thruster", "dumbbell", "kg", "quads shoulders glutes", "thruster, thrusters"],
  ["clean", "full", "Bara adusă la piept (power clean)", "Power clean", "bar", "kg", "wholeBody", "clean, power clean"],
  ["clean-and-press", "full", "Bara adusă la piept și împinsă sus", "Clean and press", "bar", "kg", "wholeBody", "clean and press, clean and jerk, aruncat"],
  ["turkish-get-up", "full", "Ridicare turcească", "Turkish get-up", "kettlebell", "kg", "shoulders abs glutes", "turkish get up"],
  ["box-jump", "full", "Sărituri pe cutie", "Box jump", "body", "reps", "quads glutes calves", "box jumps, pliometrie"],
  ["jumping-jack", "full", "Sărituri cu depărtarea picioarelor", "Jumping jacks", "body", "reps", "wholeBody", "jumping jacks, jumping jack"],
  ["high-knees", "full", "Alergare pe loc cu genunchii sus", "High knees", "body", "time", "hips calves", "high knees, alergare cu genunchii sus"],
  ["skater-jump", "full", "Sărituri laterale (patinator)", "Skater jump", "body", "reps", "glutes quads", "skaters"],
  ["squat-thrust", "full", "Burpees fără săritură", "Squat thrust", "body", "reps", "wholeBody", "squat thrust"],
  ["sprint-in-place", "full", "Alergare pe loc", "Sprint in place", "body", "time", "wholeBody", "sprint pe loc"],
  ["battle-rope", "full", "Frânghii (battle ropes)", "Battle ropes", "other", "time", "shoulders abs", "battle rope, corzi"],
  ["sled-push", "full", "Împins sania", "Sled push", "other", "time", "quads glutes calves", "sled, sanie"],
];

export const EXERCISES: Exercise[] = ROWS.map(([id, group, ro, en, equipment, unit, muscles, words, popular]) => ({
  id,
  group,
  ro,
  en,
  equipment,
  unit,
  muscles: muscles.split(" "),
  words: words.split(", "),
  popular: popular === 1,
}));
