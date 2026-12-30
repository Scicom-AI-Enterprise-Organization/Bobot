import { ChartCard, type ChartColor, ChartLegend, SegmentedControl, StatCell, StatStrip, Tooltip, TooltipContent, TooltipTrigger } from "@aies-application/scicom-design-system/components";
import { useState } from "react";
import { jobName, type Run, type Work } from "../api";

const MINUTE = 60, HOUR = 3600, DAY = 86400, ROWS = 12;
export const spent = (s: number) =>
  s < 90 ? `${Math.max(1, Math.round(s))} s` : s < HOUR ? `${Math.round(s / MINUTE)} min` : s < 2 * DAY ? `${Math.floor(s / HOUR)} h ${Math.floor((s % HOUR) / MINUTE)} min` : `${Math.round(s / DAY)} days`;
/** From start until it was finished or blocked, or until now. */
export const worked = (w: Work, now = Date.now() / 1000) => (w.started ? (w.ended ?? now) - w.started : null);
export const clock = (t: number, days = false) => new Date(t * 1000).toLocaleString("en-GB", days ? { day: "numeric", month: "short" } : { hour: "2-digit", minute: "2-digit" });

export const LOOK: Record<string, { name: string; color: ChartColor; fill: string }> = {
  wait: { name: "Waiting to start", color: "muted", fill: "bg-muted-foreground/40" }, doing: { name: "Working", color: "primary", fill: "bg-primary" },
  done: { name: "Finished", color: "good", fill: "bg-good-fill" }, blocked: { name: "Stopped to ask, or failed", color: "bad", fill: "bg-bad-fill" },
  mark: { name: "A moment", color: "muted", fill: "bg-foreground" }, // a dot on top of a bar must not take the bar's colour
};
/** `dot`: a moment, not a stretch of time. */
export type Bar = { from: number; to: number; look: string; tip: string; dot?: boolean };
export type Line = { key: string; who: string; what: string; href?: string; bars: Bar[]; time: number | null; side?: string };

/** One piece of work as a line: how long it waited, and from when to when an agent had it. */
export function workLine(w: Work, now: number): Line {
  const begun = w.started ?? w.ended ?? now, bars: Bar[] = [];
  if (begun - w.given > 1) bars.push({ from: w.given, to: begun, look: "wait", tip: `Waited ${spent(begun - w.given)}` });
  if (w.started) {
    const until = w.ended ? ` to ${clock(w.ended)}` : "";
    bars.push({ from: w.started, to: w.ended ?? now, look: LOOK[w.status] ? w.status : "doing", tip: `${w.session}: ${spent(worked(w, now) ?? 0)}, from ${clock(w.started)}${until}` });
  }
  return { key: String(w.task), who: w.session, what: w.title, href: `#/agents/${w.task}`, bars, time: worked(w, now) };
}

/** Lines of bars over time, from `first` until now. */
export function Lanes({ rows, first, now }: { rows: Line[]; first: number; now: number }) {
  const step = [5, 10, 15, 30, 60, 120, 240, 720, 1440, 2880, 10080].map((m) => m * MINUTE).find((s) => (now - first) / s <= 7) ?? 30 * DAY;
  const base = new Date(first * 1000).setHours(0, 0, 0, 0) / 1000, start = base + Math.floor((first - base) / step) * step;
  const at = (t: number) => Math.max(0, Math.min(100, ((t - start) / (now - start)) * 100));
  const ticks = Array.from({ length: Math.floor((now - start) / step) + 1 }, (_, i) => start + i * step);
  return (
    <div className="grid grid-cols-[minmax(8rem,18rem)_1fr_5.5rem] items-center gap-x-4 text-sm">
      {rows.map((l) => (
        <div key={l.key} className="contents">
          <div className="min-w-0 py-1.5"><div className="truncate font-medium">{l.who}</div>{l.href ? <a className="block truncate text-xs text-primary-text hover:underline" href={l.href} title={l.what}>{l.what}</a> : <div className="truncate text-xs text-muted-foreground">{l.what}</div>}</div>
          <div className="relative h-full min-h-11">
            {ticks.map((t) => <span key={t} aria-hidden className="absolute inset-y-0 w-px bg-border" style={{ left: `${at(t)}%` }} />)}
            {l.bars.filter((b) => b.to >= start).map((b, i) => (
              <Tooltip key={i}>
                <TooltipTrigger asChild>
                  <button type="button" aria-label={b.tip} className={`absolute inset-y-0 cursor-default ${b.dot ? "w-5 -translate-x-1/2" : "min-w-1"}`} style={{ left: `${at(b.from)}%`, width: b.dot ? undefined : `${at(b.to) - at(b.from)}%` }}>
                    <span className={`absolute top-1/2 -translate-y-1/2 ${b.dot ? "left-1/2 size-2.5 -translate-x-1/2 rounded-full ring-2 ring-card" : `inset-x-0 ${b.look === "wait" ? "h-1.5" : "h-4"}`} ${LOOK[b.look].fill}`} />
                  </button>
                </TooltipTrigger>
                <TooltipContent className="max-w-80">{b.tip}</TooltipContent>
              </Tooltip>
            ))}
          </div>
          <div className="text-right font-medium tabular-nums">{l.side ?? (l.time === null ? "Not started" : spent(l.time))}</div>
        </div>
      ))}
      <span />
      <div className="relative h-5 text-xs text-muted-foreground">
        {ticks.filter((t) => at(t) < 93).map((t, i) => <span key={t} className={`absolute whitespace-nowrap ${i ? "-translate-x-1/2" : ""}`} style={{ left: `${at(t)}%` }}>{clock(t, step >= DAY)}</span>)}
        <span className="absolute right-0">Now</span>
      </div>
      <span />
    </div>
  );
}

/** Who works for Bobot, on what, since when and for how long. */
/** `part` is the numbers or the chart: the page puts them in different places, and both follow the same time range. */
export function WorkChart({ work, runs, part, range, setRange }: { work: Work[]; runs: Run[]; part: "numbers" | "chart"; range: string; setRange: (r: string) => void }) {
  const now = Date.now() / 1000, midnight = new Date().setHours(0, 0, 0, 0) / 1000;
  const since = range === "today" ? midnight : range === "week" ? midnight - 6 * DAY : 0;
  const shown = work.filter((w) => (w.ended ?? now) >= since);
  const own = runs.filter((r) => (r.ended ?? now) >= since);
  const doing = work.filter((w) => w.status === "doing");
  const total = shown.reduce((a, w) => a + (worked(w, now) ?? 0), 0), ownTime = own.reduce((a, r) => a + (r.ended ?? now) - r.started, 0);

  const lines = shown.map((w) => workLine(w, now));
  const ownLook = (r: Run) => (r.status === "failed" ? "blocked" : r.status === "running" ? "doing" : "done");
  if (own.length) {
    lines.push({ key: "own", who: "Bobot itself", what: "Reading, checking and writing", time: ownTime,
      bars: own.map((r) => ({ from: r.started, to: r.ended ?? now, look: ownLook(r), tip: `${jobName(r.job)}: ${spent((r.ended ?? now) - r.started)}, from ${clock(r.started)}` })) });
  }
  const rows = lines.length > ROWS ? [...lines.slice(0, ROWS - 1), lines[lines.length - 1]] : lines;

  const first = Math.max(since, Math.min(now - 10 * MINUTE, ...rows.flatMap((l) => l.bars.map((b) => b.from))));
  const looks = ["wait", "doing", "done", "blocked"].filter((k) => rows.some((l) => l.bars.some((b) => b.look === k)));
  const minutes = (s: number) => Math.round(s / 6) / 10;

  if (part === "numbers") return (
      <StatStrip>
        <StatCell label="Working for Bobot now" value={doing.length} hint={doing.map((w) => w.session).join(", ") || "nobody"} />
        <StatCell label="Needs you" value={work.filter((w) => w.status === "blocked").length} tone="warn" hint="an agent waits for your answer" />
        <StatCell label="Waiting to start" value={work.filter((w) => w.status === "todo").length} hint="given, not started" />
        <StatCell label="Finished" value={shown.filter((w) => w.status === "done").length} hint={`of ${shown.length} given`} />
        <StatCell label="Agents' time" value={total ? spent(total) : "None"} hint="start to finish, added up" />
        <StatCell label="Bobot's own time" value={ownTime ? spent(ownTime) : "None"} hint={`${own.length} runs, $${own.reduce((a, r) => a + r.cost, 0).toFixed(2)}`} />
      </StatStrip>
  );
  return (
      <ChartCard title="Who works for Bobot, and for how long" description={lines.length > ROWS ? `The newest ${ROWS - 1} pieces of work. The table has all.` : "One line for each piece of work"}
        legend={
          <div className="flex flex-wrap items-center gap-4">
            <SegmentedControl size="sm" aria-label="How far back" value={range} onValueChange={setRange} options={[{ value: "today", label: "Today" }, { value: "week", label: "7 days" }, { value: "all", label: "30 days" }]} />
            {looks.length > 1 && <ChartLegend items={looks.map((k) => ({ label: LOOK[k].name, color: LOOK[k].color }))} />}
          </div>
        }
        chart={rows.length === 0 ? <p className="text-sm text-muted-foreground">No work in this time.</p> : (
          <Lanes rows={rows} first={first} now={now} />
        )}
        table={{ columns: ["Work", "Who", "Status", "Minutes waited", "Minutes worked"], rows: [
          ...shown.map((w) => [w.title, w.session, LOOK[w.status === "todo" ? "wait" : w.status]?.name ?? "Not known", minutes((w.started ?? w.ended ?? now) - w.given), minutes(worked(w, now) ?? 0)]),
          ...own.map((r) => [jobName(r.job), "Bobot itself", LOOK[ownLook(r)].name, 0, minutes((r.ended ?? now) - r.started)]),
        ] }} />
  );
}
