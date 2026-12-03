// The Progress tab's one-line training card, #workout-diary-card
// (UPGRADE_PLAN.md Phase 3.2f; was js/workouts/card.js). Plain DOM, no React:
// the Progress tab is still legacy markup until Phase 3.4, and a React root
// for one line of text would cost more than the line.
//
// It follows the sessions by itself (subscribeSessions) and the language, so
// no write path has to remember to repaint it, which every one used to.
import { translateExerciseName } from "../../js/exerciseI18n.js";
import { getLanguage, onLanguageChange, t } from "../../js/i18n.js";
import { trainingSummary } from "./sessionModel";
import { getSessions, subscribeSessions } from "./sessionsStore";

export function renderTrainingCard(): void {
  const empty = document.getElementById("workout-diary-card-empty");
  const line = document.getElementById("workout-diary-card-summary");
  if (!empty || !line) return;
  const summary = trainingSummary(getSessions());
  empty.hidden = Boolean(summary);
  line.hidden = !summary;
  if (!summary) return;
  const parts = [t("workouts.cardSessionsThisWeek", { count: summary.sessionsThisWeek })];
  if (summary.streak > 0) parts.push(t("workouts.cardStreak", { days: summary.streak }));
  if (summary.burnedToday > 0) parts.push(t("workouts.cardBurnedToday", { kcal: Math.round(summary.burnedToday) }));
  if (summary.lastExercise) parts.push(t("workouts.cardLastExercise", { name: translateExerciseName(summary.lastExercise, getLanguage()) }));
  line.textContent = parts.join(" · ");
}

/** `openTrain` switches to the Train tab: the card's button lands there, on
 *  the Today card, rather than three screens deeper in the calendar. */
export function initTrainingCard(openTrain: () => void): void {
  renderTrainingCard();
  subscribeSessions(renderTrainingCard);
  onLanguageChange(renderTrainingCard);
  document.getElementById("workout-diary-open-btn")?.addEventListener("click", openTrain);
}
