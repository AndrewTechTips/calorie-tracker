// The muscles of a Discover exercise, in Romanian. The catalogue behind them
// (backend/routers/discover.py) is in English only, everyday words and Latin
// terms mixed; one that is not here stays as it came.
const IN_ROMANIAN: Record<string, string> = {
  chest: "Piept",
  "pectoralis major": "Piept (pectoral mare)",
  back: "Spate",
  "upper back": "Spate sus",
  "lower back": "Spate jos",
  "latissimus dorsi": "Marele dorsal",
  lats: "Dorsali",
  trapezius: "Trapez",
  "erector spinae": "Erectori spinali",
  shoulders: "Umeri",
  "rear delts": "Deltoid posterior",
  "deltoideus anterior": "Deltoid anterior",
  "deltoideus lateralis": "Deltoid lateral",
  "deltoideus posterior": "Deltoid posterior",
  biceps: "Biceps",
  "biceps brachii": "Biceps",
  triceps: "Triceps",
  "triceps brachii": "Triceps",
  brachialis: "Brahial",
  forearms: "Antebrațe",
  abs: "Abdomen",
  core: "Trunchi",
  "rectus abdominis": "Drepți abdominali",
  "obliquus externus abdominis": "Oblici externi",
  obliques: "Oblici",
  glutes: "Fesieri",
  "gluteus maximus": "Fesier mare",
  quadriceps: "Cvadriceps",
  "quadriceps femoris": "Cvadriceps",
  hamstrings: "Ischiogambieri",
  calves: "Gambe",
  gastrocnemius: "Gambier (gastrocnemian)",
  soleus: "Solear",
  "serratus anterior": "Dințat anterior",
  "hip flexors": "Flexori de șold",
  adductors: "Adductori",
  abductors: "Abductori",
};

export function translateMuscle(muscle: string, lang: string): string {
  const key = muscle.trim().toLowerCase();
  return (lang === "ro" && Object.hasOwn(IN_ROMANIAN, key) ? IN_ROMANIAN[key] : undefined) ?? muscle;
}
