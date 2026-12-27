// One exercise's sets: a line each, filled in ahead, ticked when done.
import { useRef } from "react";
import { CheckIcon } from "../components/icons";
import { exerciseNamed } from "./exercises/find";
import { isHelp } from "./history";
import { useGT } from "./i18n";
import type { Row } from "./rows";
import { asksWeight, type Item, stepRow, tick, typeRow, untick } from "./workout";

type Field = "w" | "r";

function Box({ at, row, field, label, done }: { at: number; row: Row; field: Field; label: string; done: boolean }) {
  const t = useGT();
  const text = row[field];
  // A done set is not changed by a stray thumb: the tick opens it again.
  if (done) return <span className="gym-box gym-box-done">{text || "0"}</span>;
  return (
    <span className="gym-box">
      <button type="button" aria-label={`${t("gym.less")}: ${label}`} onClick={() => stepRow(at, row.key, field, -1)}>
        −
      </button>
      <input
        type="text"
        inputMode={field === "w" ? "decimal" : "numeric"}
        enterKeyHint="done"
        autoComplete="off"
        data-field={field}
        aria-label={label}
        value={text}
        placeholder={field === "w" ? "kg" : ""}
        onChange={(e) => typeRow(at, row.key, field, e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
      />
      <button type="button" aria-label={`${t("gym.more")}: ${label}`} onClick={() => stepRow(at, row.key, field, 1)}>
        +
      </button>
    </span>
  );
}

function SetRow({ item, at, row, n, weight }: { item: Item; at: number; row: Row; n: number; weight: boolean }) {
  const t = useGT();
  const line = useRef<HTMLLIElement>(null);
  const time = exerciseNamed(item.name)?.unit === "time";
  const done = row.setId !== null;
  const press = () => {
    if (done) {
      untick(at, row.key);
      return;
    }
    const missing = tick(at, row.key);
    if (missing) line.current?.querySelector<HTMLInputElement>(`input[data-field="${missing}"]`)?.focus();
  };
  return (
    <li className={done ? "gym-set gym-set-done" : "gym-set"} ref={line}>
      <span className="gym-set-n" aria-hidden="true">
        {n}
      </span>
      {weight ? <Box at={at} row={row} field="w" label={t("gym.setWeightAria", { n })} done={done} /> : null}
      <Box at={at} row={row} field="r" label={t(time ? "gym.setSecondsAria" : "gym.setRepsAria", { n })} done={done} />
      <button type="button" className="gym-check" aria-pressed={done} aria-label={t(done ? "gym.untickAria" : "gym.tickAria", { n })} onClick={press}>
        <CheckIcon />
      </button>
    </li>
  );
}

export function SetRows({ item, at }: { item: Item; at: number }) {
  const t = useGT();
  const exercise = exerciseNamed(item.name);
  const weight = asksWeight(item);
  const kg = isHelp(exercise) ? "gym.colHelp" : exercise?.equipment === "dumbbell" ? "gym.colKgEach" : "gym.colKg";
  return (
    <div className={weight ? "gym-sets" : "gym-sets gym-sets-two"}>
      <div className="gym-cols" aria-hidden="true">
        <span />
        {weight ? <span>{t(kg)}</span> : null}
        <span>{t(exercise?.unit === "time" ? "gym.colSeconds" : "gym.colReps")}</span>
        <span />
      </div>
      <ol className="gym-set-list">
        {item.rows.map((row, i) => (
          <SetRow key={row.key} item={item} at={at} row={row} n={i + 1} weight={weight} />
        ))}
      </ol>
    </div>
  );
}
