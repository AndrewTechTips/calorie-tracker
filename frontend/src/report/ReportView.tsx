// The report, read in the app before it is saved or sent. It shows what
// contents.ts says, as pdf.ts does on paper.
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CloseThinIcon } from "../components/icons";
import { useFullscreenDialog } from "../components/dialogFocus";
import { Logo } from "../components/Logo";
import { showToast } from "../components/toast";
import { useT } from "../i18n";
import { lockAppScroll, unlockAppScroll } from "../shell/scrollLock";
import type { Block, Report, Row, Section } from "./contents";
import { closeReport, savePdf, sharePdf, useReport } from "./reportStore";

type Of<K extends Block["kind"]> = Extract<Block, { kind: K }>;

/** A range and a number's unit stay on one line. */
const unbroken = (text: string) => text.replaceAll("–", "\u2060–\u2060").replace(/(\d) (?=(kg|g|min|kcal)\b)/g, "$1\u00a0");

function Rows({ rows }: { rows: Row[] }) {
  return (
    <ul className="report-rows">
      {rows.map((row, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a report never changes once made
        <li key={i}>
          <span className="report-row-name">{row.name}</span>
          {row.value ? <span className="report-row-value">{row.value}</span> : null}
          {row.about ? <span className="report-row-about">{unbroken(row.about)}</span> : null}
          {row.note ? <span className="report-row-note">{row.note}</span> : null}
        </li>
      ))}
    </ul>
  );
}

function Bars({ bars, caption, ends }: Of<"bars">) {
  const highest = Math.max(...bars.map((b) => Math.max(b.calories ?? 0, (b.target ?? 0) * 1.12)), 1);
  const percent = (kcal: number) => `${(kcal / highest) * 100}%`;
  const named = bars.some((b) => b.label);
  return (
    <figure className="report-bars" data-named={named || undefined}>
      <figcaption>{caption}</figcaption>
      <div className="report-bars-plot">
        {bars.map((b) => (
          <div key={b.date} className="report-bar">
            <div className="report-bar-room">
              {b.target ? <i className="report-band" style={{ bottom: percent(b.target * 0.9), height: percent(b.target * 0.2) }} /> : null}
              {b.calories ? (
                <i className="report-bar-fill" style={{ height: percent(b.calories) }}>
                  {named ? <b data-low={b.calories / highest < 0.2 || undefined}>{b.written}</b> : null}
                </i>
              ) : null}
            </div>
            {named ? (
              <span className="report-bar-day">
                <b>{b.label}</b>
                {Number(b.date.slice(8))}
              </span>
            ) : null}
          </div>
        ))}
      </div>
      {named ? null : (
        <div className="report-ends">
          <span>{ends[0]}</span>
          <span>{ends[1]}</span>
        </div>
      )}
    </figure>
  );
}

function Line({ points, from, to }: Of<"line">) {
  const days = points.map((p) => p.day);
  const values = points.map((p) => p.value);
  const [start, end] = [Math.min(...days), Math.max(...days)];
  // Less than a kilo is drawn as the little it is.
  const spare = Math.max(1 - (Math.max(...values) - Math.min(...values)), 0) / 2;
  const [low, high] = [Math.min(...values) - spare, Math.max(...values) + spare];
  const at = points.map((p) => [((p.day - start) / (end - start || 1)) * 100, 6 + ((high - p.value) / (high - low || 1)) * 70] as const);
  const path = at.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)} ${y.toFixed(2)}`).join("");
  const last = at.at(-1);
  return (
    <figure className="report-line">
      <div className="report-line-plot">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
          <path className="report-line-under" d={`${path}L100 100L0 100Z`} />
          <path className="report-line-path" d={path} vectorEffect="non-scaling-stroke" />
        </svg>
        {last ? <i style={{ left: `${last[0]}%`, top: `${last[1]}%` }} /> : null}
      </div>
      <figcaption className="report-ends">
        <span>
          {from.label} <b>{from.value}</b>
        </span>
        <span>
          {to.label} <b>{to.value}</b>
        </span>
      </figcaption>
    </figure>
  );
}

function Table({ head, rows, words }: Of<"table">) {
  return (
    <table className="report-table">
      <thead>
        <tr>
          {head.map((title, i) => (
            <th key={title} scope="col" data-words={i < words || undefined}>
              {title}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, r) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a report never changes once made
          <tr key={r}>
            {row.map((cell, i) =>
              i === 0 ? (
                <th key={head[i]} scope="row">
                  {cell}
                </th>
              ) : (
                <td key={head[i]} data-words={i < words || undefined}>
                  {cell}
                </td>
              ),
            )}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function BlockView({ block }: { block: Block }): ReactNode {
  switch (block.kind) {
    case "lead":
    case "text":
      return <p className={`report-${block.kind}`}>{block.text}</p>;
    case "heading":
      return (
        <div className="report-heading">
          <h4>{block.text}</h4>
          {block.note ? <p>{block.note}</p> : null}
        </div>
      );
    case "figures":
      return (
        <dl className="report-figures">
          {block.items.map((item) => (
            <div key={item.label}>
              <dt>{item.label}</dt>
              <dd>{item.value}</dd>
            </div>
          ))}
        </dl>
      );
    case "bars":
      return <Bars {...block} />;
    case "meters":
      return (
        <ul className="report-meters">
          {block.rows.map((m) => (
            <li key={m.name}>
              <span>{m.name}</span>
              <b>{m.value}</b>
              <small>{m.target}</small>
              {m.part === undefined ? null : (
                <i>
                  <i style={{ width: `${m.part * 100}%` }} />
                </i>
              )}
            </li>
          ))}
        </ul>
      );
    case "table":
      return <Table {...block} />;
    case "line":
      return <Line {...block} />;
    case "readings":
      return (
        <dl className="report-readings">
          {block.items.map((item, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: two on one day look the same
            <div key={i}>
              <dt>{item.label}</dt>
              <dd>{item.value}</dd>
            </div>
          ))}
        </dl>
      );
    case "rows":
      return <Rows rows={block.rows} />;
    case "groups":
      return block.groups.map((group, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a report never changes once made
        <section key={i} className="report-group" data-tone={block.tone}>
          <header>
            <h4>{group.title}</h4>
            {group.value ? <span>{group.value}</span> : null}
          </header>
          <Rows rows={group.rows} />
        </section>
      ));
  }
}

const Blocks = ({ section }: { section: Section }) =>
  // biome-ignore lint/suspicious/noArrayIndexKey: a report never changes once made
  section.blocks.map((block, i) => <BlockView key={i} block={block} />);

function Pages({ report }: { report: Report }) {
  const [summary, ...rest] = report.sections;
  return (
    // In the report's own language, which can differ from the app's.
    <article className="report" lang={report.lang}>
      <header className="report-top">
        <Logo />
        <b>Iron Log</b>
        <span>{report.period}</span>
      </header>
      {summary ? (
        <section>
          <h2 id="report-title">{summary.title}</h2>
          <Blocks section={summary} />
        </section>
      ) : null}
      {rest.map((section) => (
        <section key={section.id} className={section.id === "about" ? "report-about" : undefined}>
          <h3>{section.title}</h3>
          {section.note ? <p className="report-note">{section.note}</p> : null}
          <Blocks section={section} />
        </section>
      ))}
    </article>
  );
}

export function ReportView() {
  const t = useT();
  const open = useReport();
  const view = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);
  useFullscreenDialog(view, open !== null, closeReport);
  useEffect(() => {
    if (!open) return;
    lockAppScroll("report");
    return () => unlockAppScroll("report");
  }, [open]);
  useLayoutEffect(() => {
    if (open && body.current) body.current.scrollTop = 0;
  }, [open]);

  const run = async (what: () => Promise<unknown>) => {
    if (busy) return;
    setBusy(true);
    try {
      const how = await what();
      if (how === true || how === "saved") showToast(t("export.exportSuccess"), "success");
    } catch {
      showToast(t("export.exportFailed"), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div id="report-view" className="fullscreen-view over-sheets" ref={view} role="dialog" aria-modal="true" aria-labelledby="report-title" tabIndex={-1} hidden={!open}>
      <div className="fullscreen-view-header">
        <button type="button" className="fullscreen-view-close" aria-label={t("common.close")} onClick={closeReport}>
          <CloseThinIcon />
        </button>
        <span className="report-actions">
          {typeof navigator.canShare === "function" ? (
            <button type="button" className="btn" id="report-share" aria-disabled={busy} onClick={() => run(sharePdf)}>
              {t("export.send")}
            </button>
          ) : null}
          <button type="button" className="btn btn-primary" id="report-save" aria-disabled={busy} onClick={() => run(savePdf)}>
            {t("export.save")}
          </button>
        </span>
      </div>
      <div className="fullscreen-view-body" ref={body}>
        {open ? <Pages report={open.report} /> : null}
      </div>
    </div>
  );
}
