// How this page load was opened, read from the address before the sign-in library
// consumes it (supabaseClient.ts imports this first): from a password
// reset link, or from a link that no longer works.
export interface Arrival {
  /** The access token of a password-reset link, else null. */
  recoveryToken: string | null;
  /** The link was refused: expired, or already used. */
  linkFailed: boolean;
}

export function readArrival(hash: string): Arrival {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  return {
    recoveryToken: params.get("type") === "recovery" ? params.get("access_token") : null,
    linkFailed: params.has("error_code") || params.has("error_description"),
  };
}

export const arrival: Arrival = readArrival(typeof window === "undefined" ? "" : window.location.hash);
