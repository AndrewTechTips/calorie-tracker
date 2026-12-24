import { useEffect, useState } from "react";

const CLOCK_MS = 20_000;

/** The hour and the day, as they pass. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const tick = () =>
      setNow((was) => {
        const is = new Date();
        return is.getHours() === was.getHours() && is.toDateString() === was.toDateString() ? was : is;
      });
    const timer = setInterval(tick, CLOCK_MS);
    document.addEventListener("visibilitychange", tick); // the phone was away
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return now;
}
