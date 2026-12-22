// The shape of a dictionary: namespaces of texts, in both languages.
export interface Strings {
  [key: string]: string | Strings;
}

/** The same keys as `T`, with any text: what the other language must have. */
export type Translation<T> = { [K in keyof T]: T[K] extends string ? string : Translation<T[K]> };

/** One screen's words (chunks/), as registered into the live dictionary. */
export interface Chunk {
  en: Strings;
  ro: Strings;
}
