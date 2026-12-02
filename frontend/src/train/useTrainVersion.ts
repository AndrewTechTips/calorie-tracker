import { useSyncExternalStore } from "react";
import { subscribeTrain, trainVersion } from "./sessionsSignal";

/** Re-renders the caller on every notifyTrainChanged(); the value is only a
 *  change counter. */
export function useTrainVersion(): number {
  return useSyncExternalStore(subscribeTrain, trainVersion);
}
