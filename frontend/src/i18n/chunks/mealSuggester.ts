// The meal suggester. The nutrient names are in core: a copy here used to
// replace them.
import type { Translation } from "../dictionary";

export const en = {
  "mealSuggester": {
    "title": "Suggest a meal",
    "remainingHeading": "Left today",
    "filtersSectionLabel": "Filters",
    "filtersAriaLabel": "Filter meal suggestions",
    "filterHighProtein": "High Protein",
    "filterLowFat": "Low Fat",
    "filterBudget": "Budget",
    "filterFastPrep": "Fast Prep",
    "getIdeasBtn": "Get ideas",
    "loadingBtn": "Finding ideas…",
    "loadingStage1": "Consulting the AI chef…",
    "loadingStage2": "Balancing your macros…",
    "loadingStage3": "Finding the perfect meal…",
    "emptyHint": "Pick a filter (or not) and tap Get ideas.",
    "noResults": "Couldn't come up with anything that fits — try adjusting your filters.",
    "errorGeneric": "Could not get meal suggestions right now. Please try again.",
    "logBtn": "Log this Meal",
    "loggedBtn": "Logged",
    "needsWeight": "Enter a portion weight before logging",
    "weightAriaLabel": "Portion weight in grams for {{name}}",
    "ingredientsLabel": "Ingredients ({{count}})"
  }
};

export const ro: Translation<typeof en> = {
  "mealSuggester": {
    "title": "Sugerează o masă",
    "remainingHeading": "Rămas astăzi",
    "filtersSectionLabel": "Filtre",
    "filtersAriaLabel": "Filtrează sugestiile de mese",
    "filterHighProtein": "Bogat în Proteine",
    "filterLowFat": "Puține Grăsimi",
    "filterBudget": "Buget Redus",
    "filterFastPrep": "Preparare Rapidă",
    "getIdeasBtn": "Arată-mi idei",
    "loadingBtn": "Caut idei…",
    "loadingStage1": "Consult bucătarul AI…",
    "loadingStage2": "Echilibrez macronutrienții…",
    "loadingStage3": "Găsesc masa perfectă…",
    "emptyHint": "Alege un filtru (sau nu) și apasă Arată-mi idei.",
    "noResults": "Nu am găsit nimic potrivit — încearcă alte filtre.",
    "errorGeneric": "Nu am putut obține sugestii de mese acum. Încearcă din nou.",
    "logBtn": "Înregistrează masa",
    "loggedBtn": "Înregistrat",
    "needsWeight": "Introdu greutatea porției înainte de a înregistra",
    "weightAriaLabel": "Greutatea porției în grame pentru {{name}}",
    "ingredientsLabel": "Ingrediente ({{count}})"
  }
};
