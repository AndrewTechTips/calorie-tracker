// The Journal's glyphs (UPGRADE_PLAN.md Phase 3.8d). Each macro's is the food,
// not the nutrient: a drumstick, a wheat stalk, half an avocado. Filled, so
// they still read at 15px.
export const SaveIcon = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M6 4h12v16l-6-4-6 4V4z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/></svg>
);
export const DeleteIcon = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M5 7h14M9 7V5a1 1 0 011-1h4a1 1 0 011 1v2m-8 0v12a1 1 0 001 1h6a1 1 0 001-1V7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/></svg>
);
export const FlameIcon = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M12 3s-5 5.5-5 9.5a5 5 0 0010 0c0-1.5-.7-2.8-1.5-3.8.2 1-.2 2-1 2.3C15 9 14 6.5 12 3z" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round"/></svg>
);
export const CameraIcon = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M4 8V6a2 2 0 012-2h2M20 8V6a2 2 0 00-2-2h-2M4 16v2a2 2 0 002 2h2M20 16v2a2 2 0 01-2 2h-2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round"/><circle cx="12" cy="12" r="3.5" stroke="currentColor" strokeWidth="1.6"/></svg>
);
const SparkleIcon = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="none"><path d="M12 2.5l2.4 5.9 6.1.9-4.5 4.2 1.2 6-5.2-3-5.2 3 1.2-6-4.5-4.2 6.1-.9L12 2.5z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round"/></svg>
);
const ProteinIcon = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><ellipse cx="15.9" cy="8.1" rx="6.1" ry="5.3" transform="rotate(-40 15.9 8.1)"/><path stroke="currentColor" strokeWidth="2.9" strokeLinecap="round" fill="none" d="M12.4 11.6l-3.9 3.9"/><circle cx="9.4" cy="17.6" r="2.4"/><circle cx="6.4" cy="14.6" r="2.4"/></svg>
);
const CarbsIcon = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor"><rect x="11.25" y="4.2" width="1.5" height="16.6" rx="0.75"/><path d="M12 1.5c1.35 1.25 1.35 3.2 0 4.45-1.35-1.25-1.35-3.2 0-4.45z"/><ellipse cx="9.2" cy="7.6" rx="1.35" ry="2.45" transform="rotate(-34 9.2 7.6)"/><ellipse cx="14.8" cy="7.6" rx="1.35" ry="2.45" transform="rotate(34 14.8 7.6)"/><ellipse cx="9.2" cy="11.9" rx="1.35" ry="2.45" transform="rotate(-34 9.2 11.9)"/><ellipse cx="14.8" cy="11.9" rx="1.35" ry="2.45" transform="rotate(34 14.8 11.9)"/><ellipse cx="9.2" cy="16.2" rx="1.35" ry="2.45" transform="rotate(-34 9.2 16.2)"/><ellipse cx="14.8" cy="16.2" rx="1.35" ry="2.45" transform="rotate(34 14.8 16.2)"/></svg>
);
const FatsIcon = () => (
  <svg aria-hidden="true" viewBox="0 0 24 24"><path fill="currentColor" fillRule="evenodd" clipRule="evenodd" d="M12 2.2c2.2 0 3.6 3 3.9 6.4.3 2.8 3.3 4 3.3 7.5 0 3.4-3.2 5.9-7.2 5.9s-7.2-2.5-7.2-5.9c0-3.5 3-4.7 3.3-7.5C8.4 5.2 9.8 2.2 12 2.2zm0 10.6a2.9 2.9 0 100 5.8 2.9 2.9 0 000-5.8z"/></svg>
);

/** How an entry came to be, on a card with no photo. Typed in: nothing. */
export const BADGE_ICONS = { ai: SparkleIcon, saved_meal: SaveIcon };
export const MACRO_ICONS = { protein: ProteinIcon, carbs: CarbsIcon, fats: FatsIcon };
