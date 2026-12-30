import { BarList, ChartCard, ChartLegend, SegmentedControl } from "@aies-application/scicom-design-system/components";
import { useState } from "react";
import { useApi, type Work } from "../api";
import { type Issue, pullOf } from "./Steps";
import { type Bar, Lanes, type Line, LOOK, spent, worked, workLine } from "./WorkChart";

type Flow = { key: string; title: string; raised: number | null; cards: Work[]; pull: number | null; merged: number | null; live: number | null; reply: { status: string; ts: number } | null };
const ROWS = 14;
const middle = (all: number[]) => { const s = all.filter((x) => x >= 0).sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
const at = (t: number) => new Date(t * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const agentTime = (f: Flow, now: number) => f.cards.reduce((a, w) => a + (worked(w, now) ?? 0), 0);

/** How many issues reached each step, and how long the steps take. */
export function JiraNumbers({ issues }: { issues: Issue[] }) {
  const { data } = useApi<Flow[]>("/jira/flow", 30000);
  const n = issues.length, now = Date.now() / 1000;
  const reached: [string, number][] = [
    ["Given to an agent", issues.filter((i) => i.agent?.task).length], ["Fix pushed", issues.filter((i) => i.code.length).length], ["Pull request opened", issues.filter((i) => pullOf(i.code)).length],
    ["Checks passed", issues.filter((i) => { const p = pullOf(i.code); return p && (p.state === "MERGED" || p.checks === "passed"); }).length],
    ["Live in production", issues.filter((i) => i.code.some((b) => b.live?.has)).length], ["Reply posted", issues.filter((i) => i.answer?.status === "posted").length]];
  const flows = (data ?? []).filter((f) => issues.some((i) => i.key === f.key));
  const first = (f: Flow) => Math.min(...f.cards.map((w) => w.started ?? Infinity)), last = (f: Flow) => Math.max(...f.cards.map((w) => w.ended ?? 0));
  const took: [string, number | null, string][] = [
    ["Raised, until an agent starts", middle(flows.filter((f) => f.raised && Number.isFinite(first(f))).map((f) => first(f) - f.raised!)), "from the day it was raised"],
    ["An agent works on it", middle(flows.filter((f) => f.cards.some((w) => w.started)).map((f) => agentTime(f, now))), "all its agents, added up"],
    ["Work finished, until your reply is posted", middle(flows.filter((f) => f.reply?.status === "posted" && last(f)).map((f) => f.reply!.ts - last(f))), "your turn"],
    ["Raised, until the fix is live", middle(flows.filter((f) => f.raised && f.live).map((f) => f.live! - f.raised!)), "start to finish"]];
  const known = took.filter((t): t is [string, number, string] => t[1] !== null);
  if (!n) return null;
  return (
    <div className="grid items-start gap-page-gap lg:grid-cols-2">
      <ChartCard title="How far your issues are" description={`Of your ${n} open ${n === 1 ? "issue" : "issues"} in these dates, how many reached each step`}
        chart={<BarList max={n} items={reached.map(([label, value]) => ({ label, value, display: `${value} of ${n}` }))} />}
        table={{ columns: ["Step", "Issues that reached it", "Of"], rows: reached.map(([label, value]) => [label, value, n]) }} />
      <ChartCard title="How long each part takes" description="The middle value over the same issues. Half of them took less, half took more."
        chart={known.length ? <BarList items={known.map(([label, value]) => ({ label, value, display: spent(value) }))} /> : <p className="text-sm text-muted-foreground">Not enough has happened yet.</p>}
        table={{ columns: ["Part", "Minutes", "What it counts"], rows: known.map(([label, value, what]) => [label, Math.round(value / 60), what]) }} />
    </div>
  );
}

/** Every issue as a line over time: when agents had it, and the moments that matter. */
export function JiraTimeline({ issues }: { issues: Issue[] }) {
  const { data } = useApi<Flow[]>("/jira/flow", 30000);
  const [range, setRange] = useState("agents");
  const now = Date.now() / 1000;
  const flows = (data ?? []).filter((f) => issues.some((i) => i.key === f.key)).sort((a, b) => (b.raised ?? 0) - (a.raised ?? 0));
  if (!flows.length) return null;
  const dot = (t: number | null, look: string, what: string): Bar[] => (t ? [{ from: t, to: t, look, dot: true, tip: `${what}, ${at(t)}` }] : []);
  const lines: Line[] = flows.slice(0, ROWS).map((f) => ({
    key: f.key, who: f.key, what: f.title.slice(f.key.length + 1), href: `#/jira/${f.key}`, time: f.cards.some((w) => w.started) ? agentTime(f, now) : null,
    bars: [...f.cards.flatMap((w) => workLine(w, now).bars), ...dot(f.raised, "mark", "Raised"), ...dot(f.pull, "mark", "Pull request opened"), ...dot(f.merged, "mark", "Pull request merged"), ...dot(f.live, "mark", "Went live"),
      ...dot(f.reply?.status === "posted" ? f.reply.ts : null, "mark", "Reply posted")] }));
  const given = Math.min(...flows.flatMap((f) => f.cards.map((w) => w.given))), raised = Math.min(...flows.map((f) => f.raised ?? now));
  const from = range === "agents" && Number.isFinite(given) ? given - 600 : Math.min(raised, now - 600);
  const looks = ["wait", "doing", "done", "blocked"].filter((k) => lines.some((l) => l.bars.some((b) => b.look === k && !b.dot)));
  return (
    <ChartCard title="Your issues over time" description={`${flows.length > ROWS ? `The newest ${ROWS} of ${flows.length} issues. ` : ""}Bars are the time an agent had the issue. Dark dots are moments: raised, pull request opened or merged, live, reply posted. Point at one to read it.`}
      legend={<div className="flex flex-wrap items-center gap-4">
        {Number.isFinite(given) && <SegmentedControl size="sm" aria-label="From when" value={range} onValueChange={setRange} options={[{ value: "agents", label: "Since agents have them" }, { value: "all", label: "Since they were raised" }]} />}
        {looks.length > 1 && <ChartLegend items={looks.map((k) => ({ label: LOOK[k].name, color: LOOK[k].color }))} />}</div>}
      chart={<Lanes rows={lines.map((l) => ({ ...l, bars: l.bars.filter((b) => b.to >= from) }))} first={from} now={now} />}
      table={{ columns: ["Issue", "Raised", "Agents worked, minutes", "Pull request", "Live", "Reply"],
        rows: flows.map((f) => [f.key, f.raised ? at(f.raised) : "", Math.round(agentTime(f, now) / 60), f.pull ? at(f.pull) : "None", f.live ? at(f.live) : "Not live", f.reply?.status === "posted" ? at(f.reply.ts) : f.reply ? "Not posted" : "None"]) }} />
  );
}
