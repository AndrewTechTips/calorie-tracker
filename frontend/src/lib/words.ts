// What somebody types, made comparable: for finding an exercise and for
// knowing a question. Pure.

/** Lower case, no accents, words only: "Împins la piept" → impins, la, piept. */
export function words(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
}

/** Romanian and English endings: "genuflexiuni" and "genuflexiune" meet. */
export const stem = (word: string) => (word.length > 4 ? word.replace(/(ilor|elor|ile|ele|uri|ii|ei|ea|le|ul|i|e|a|s)$/, "") : word);

/** How many letters apart two words are. */
export function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next.push(Math.min((row[j] as number) + 1, (next[j - 1] as number) + 1, (row[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1)));
    }
    row = next;
  }
  return row[b.length] as number;
}
