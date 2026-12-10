// The name and photo given at sign-up (typed here, or Google's own) become
// the profile's, but only where it is still empty: a later change in Settings
// is never overwritten. Checked once per account on each device.
import type { components } from "../api/schema";
import { api } from "../../js/api.js";
import { bootKeys, queryClient } from "../data/queryClient";
import { targetsPayload } from "../settings/targetsPayload";

type Targets = components["schemas"]["TargetsResponse"];

export interface SignedInUser {
  id: string;
  app_metadata?: { provider?: string };
  user_metadata?: Record<string, unknown>;
}

const CHECKED_KEY = "ironlog_google_profile_synced:"; // every provider's, since 3.9a
const NAME_MAX = 40; // the backend's limit for display_name

let pickedPhoto: string | null = null;
/** The photo chosen on the sign-up form, kept until its account exists. */
export function keepSignupPhoto(dataUrl: string | null): void {
  pickedPhoto = dataUrl;
}

const text = (value: unknown): string => (typeof value === "string" ? value.trim() : "");

/** What this profile is missing and the account can give. */
export function missingFromProfile(user: SignedInUser, targets: Pick<Targets, "display_name" | "avatar_url">, photo: string | null = null) {
  const meta = user.user_metadata ?? {};
  const google = user.app_metadata?.provider === "google";
  const name = (text(meta.full_name) || text(meta.name)).slice(0, NAME_MAX);
  // Only Google's own address: one typed into an account's metadata is not ours to load.
  const avatar = photo || (google ? text(meta.avatar_url) || text(meta.picture) : "");
  return {
    ...(name && !targets.display_name ? { display_name: name } : {}),
    ...(avatar && !targets.avatar_url ? { avatar_url: avatar } : {}),
  };
}

const checked = (id: string): boolean => {
  try {
    return localStorage.getItem(CHECKED_KEY + id) === "1";
  } catch {
    return false;
  }
};

/** `loaded` is the account's first load of its data; `stillHere` answers
 *  whether the same account is signed in. Best-effort: Settings is always
 *  there to do it by hand. */
export async function fillProfile(user: SignedInUser, loaded: Promise<unknown>, stillHere: () => boolean): Promise<void> {
  const photo = pickedPhoto;
  pickedPhoto = null;
  const meta = user.user_metadata ?? {};
  if (!photo && !text(meta.full_name) && !text(meta.name) && !text(meta.avatar_url) && !text(meta.picture)) return;
  if (!photo && checked(user.id)) return;
  try {
    await loaded.catch(() => {});
    if (!stillHere()) return;
    const targets = (queryClient.getQueryData<Targets>(bootKeys.targets) ?? (await api.getTargets())) as Targets;
    if (!stillHere()) return;
    const missing = missingFromProfile(user, targets, photo);
    if (Object.keys(missing).length > 0) {
      const updated = (await api.updateTargets({ ...targetsPayload(targets), ...missing })) as Targets;
      if (stillHere()) queryClient.setQueryData(bootKeys.targets, updated);
    }
    localStorage.setItem(CHECKED_KEY + user.id, "1");
  } catch {
    /* tried again on the next sign-in */
  }
}
