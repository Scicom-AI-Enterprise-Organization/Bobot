import { Badge, Button, ConfirmDialog, EmptyState, FilterChip, Input, Label, PageHeader, SegmentedControl, StatCell, StatStrip, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@aies-application/scicom-design-system/components";
import { Play, SquareKanban } from "lucide-react";
import { useState } from "react";
import { act, ago, api, runDetail, useApi, usePart, useTab } from "../api";
import type { PageProps } from "../App";
import { HandoverSheet, State } from "./AgentsPage";
import { IssuePage } from "./IssuePage";
import { plainText } from "./RichText";
import { JiraConnect, JiraReplies } from "./JiraReplies";

type Issue = { id: number; key: string; title: string; status: string; type: string; priority: string; created?: string; agent?: { task: number | null; session: string; status: string; note: string; why: string } | null; assignee: string; project: string; url: string; updated: number;
  mine?: boolean; closed?: boolean; waiting?: { who: string; text: string; id: string } | null; answer?: { status: string; stands: string; url: string } | null };
type Stage = "new" | "working" | "you" | "reply" | "done";
/** Where one issue stands with Bobot. Exactly one of these. */
const stage = (i: Issue): Stage => {
  const a = i.agent?.status ?? "", r = i.answer?.status ?? "";
  if (a === "todo" || a === "doing") return "working";
  if (a === "blocked" || a === "person") return "you";
  if (["waiting", "failed", "unsure", "posting"].includes(r)) return "reply";
  return a === "done" || r === "posted" || r === "skipped" || i.closed ? "done" : "new";
};
const STAGES: [Stage, string, "default" | "good" | "warn" | "bad", string][] = [
  ["new", "Not started", "default", "Show these"], ["working", "Agents working", "default", "Show these"], ["you", "Needs you", "warn", "Show these"], ["reply", "Reply to post", "warn", "Read and post"], ["done", "Done", "good", "Show these"]];
const tone = (s: string) => (/done|closed|resolved/i.test(s) ? "good" : /progress|review|analysis/i.test(s) ? "info" : /pending|wait|block|hold/i.test(s) ? "warn" : "default");

const MOST = 40; // one card holds about this many

/** #/jira is the list, #/jira/connect the list with the form to connect, #/jira/OPS-7 one issue. */
export function JiraPage(p: PageProps) {
  const part = usePart();
  return /^[A-Z][A-Z0-9_]*-\d+$/.test(part) ? <IssuePage key={part} id={part} {...p} /> : <Issues connecting={part === "connect"} {...p} />;
}

function Issues({ overview, refresh, connecting }: PageProps & { connecting: boolean }) {
  const { data } = useApi<Issue[]>("/jira", 15000);
  const [status, setStatus] = useState<string[]>([]);
  const [view, setView] = useTab(["mine", "waiting", "all", "replies"]);
  const [give, setGive] = useState<Issue[]>([]);
  const from = String(overview?.settings.jira_from ?? ""), until = String(overview?.settings.jira_until ?? "");
  const range = async (change: { jira_from?: string; jira_until?: string }) => { await act(api("/settings", "PUT", change)); void refresh(); };
  const ranged = (data ?? []).filter((i) => (!from || (i.created ?? "").slice(0, 10) >= from) && (!until || (!!i.created && i.created.slice(0, 10) <= until)));
  const auto = !!overview?.settings.jira_auto, most = Number(overview?.settings.jira_auto_at_once ?? 3);
  const [asking, setAsking] = useState(false);
  const [only, setOnly] = useState<Stage | null>(null);
  const { data: link, reload: again } = useApi<{ connected: boolean }>("/jira/connected", 20000);
  const turn = async (on: boolean) => {
    setTurning(true);
    if (await act(api("/settings", "PUT", { jira_auto: on })) && on && overview?.settings.autopilot) void act(api("/run/tickets", "POST"));
    await refresh(); setTurning(false);
  };
  const left = ranged.filter((i) => i.mine && !i.closed && !i.agent && !/reject|cancel|declin|duplicate|won.?t/i.test(i.status)).length;
  const looking = overview?.runs.find((r) => r.job === "tickets" && r.status === "running"), looked = overview?.runs.find((r) => r.job === "tickets");
  const [turning, setTurning] = useState(false);
  const state = !from ? "Choose a from date first." : auto && !overview?.settings.autopilot ? "Autopilot is off, so nothing starts. Turn it on in Settings."
    : !left ? "Every issue in these dates has been given to an agent. New ones are picked up as they come in."
    : `${left} ${left === 1 ? "issue" : "issues"} in these dates ${left === 1 ? "has" : "have"} no agent yet. ${auto ? "They start when an agent that fits is free" : "Press Start and they go to free agents that fit"}, at most ${most} at a time.`;
  const read = <Button size="sm" variant={data?.length ? "outline" : undefined} disabled={overview?.active.includes("jira")} onClick={() => { if (link && !link.connected) location.hash = "#/jira/connect"; else void act(api("/run/jira", "POST")); }}>Read Jira</Button>;
  const views: Record<string, Issue[]> = {
    mine: ranged.filter((i) => i.mine && !i.closed), waiting: ranged.filter((i) => i.waiting), all: ranged,
  };
  const inView = views[view] ?? [];
  const rows = inView.filter((i) => (!status.length || status.includes(i.status)) && (!only || stage(i) === only));
  const work = rows.filter((i) => !i.closed && !i.agent?.session).slice(0, MOST); // not what an agent has already
  return (
    <>
      <PageHeader title="Jira" description="Issues you have, raised or watch. Bobot posts a reply there only when you press Post." actions={data?.length ? read : undefined} />
      {(data?.length === 0 || (connecting && !link?.connected)) && <JiraConnect focus={connecting} overview={overview} done={() => { void again(); void refresh(); if (connecting) location.hash = "#/jira"; }} />}
      {data?.length === 0 ? (
        <EmptyState icon={<SquareKanban />} title="No issues yet" action={read}>Connect Jira once, then read your issues.</EmptyState>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1.5"><Label htmlFor="jira-from">Raised from</Label><Input id="jira-from" type="date" className="w-44" value={from} max={until || undefined} onChange={(e) => range({ jira_from: e.target.value })} /></div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="jira-until">Until</Label><Input id="jira-until" type="date" className="w-44" value={until} min={from || undefined} onChange={(e) => range({ jira_until: e.target.value })} /></div>
            {(from || until) && <Button variant="ghost" onClick={() => range({ jira_from: "", jira_until: "" })}>Any date</Button>}
            {work.length > 1 && <Button className="ml-auto" onClick={() => setGive(work)}>{work.length === MOST ? `Hand over the newest ${MOST}` : `Hand over these ${work.length}`}</Button>}
          </div>
          {view !== "replies" && <><section aria-label="Automatic" className="flex flex-col gap-3 border border-border bg-card p-5">
            <div className="flex flex-wrap items-start gap-3">
              <div className="min-w-0 flex-1">
                <h2 className="flex items-center gap-2 font-semibold">Solve my issues by itself <Badge variant={auto ? "good" : "default"} dot>{auto ? "On" : "Off"}</Badge></h2>
                <p className="mt-1 text-sm text-text-2">{state}</p>
                {auto && looking && <p className="mt-1 text-sm" role="status"><Badge variant="info" dot>{looking.detail || "Looking at your issues"}</Badge></p>}
                {auto && !looking && looked && <p className="mt-1 text-sm text-muted-foreground">Last look {ago(looked.ended)}: {runDetail(looked)}</p>}
              </div>
              {auto ? <Button variant="outline" disabled={turning} onClick={() => void turn(false)}>Stop</Button> : <Button disabled={!from || turning} onClick={() => setAsking(true)}><Play />{turning ? "Starting…" : "Start"}</Button>}
            </div>
            <ol className="flex list-decimal flex-col gap-x-8 gap-y-1 pl-5 text-sm text-muted-foreground lg:flex-row lg:flex-wrap">
              <li>Bobot reads your new issues</li><li>An agent fixes each one on its own branch and tests it</li><li>What needs a decision comes to you</li><li>Bobot writes the Jira reply, and you press Post</li>
            </ol>
            {link && !link.connected && <p className="text-sm"><Badge variant="warn" dot>New issues do not come in</Badge> <a className="text-primary-text hover:underline" href="#/jira/connect">Connect Jira with your token</a> so Bobot can read them.</p>}
          </section>
          <StatStrip>{STAGES.map(([s, label, color, hint]) => <StatCell key={s} label={label} value={s === "reply" ? overview?.answers ?? 0 : views.mine.filter((i) => stage(i) === s).length} tone={color} hint={hint} pressed={only === s}
            onClick={() => { if (s === "reply") { setOnly(null); setView("replies"); } else { setView("mine"); setStatus([]); setOnly(only === s ? null : s); } }} />)}</StatStrip></>}
          <div className="flex flex-wrap items-center gap-3">
            <SegmentedControl aria-label="Which issues" value={view} onValueChange={(v) => { setView(v); setStatus([]); setOnly(null); }} options={[
              { value: "mine", label: `Assigned to you (${views.mine.length})` }, { value: "waiting", label: `Mentions you (${views.waiting.length})` }, { value: "all", label: `All (${views.all.length})` }, { value: "replies", label: `Replies to post (${overview?.answers ?? 0})` }]} />
            {view !== "replies" && <FilterChip label="Status" value={status} onChange={setStatus} options={[...new Set(inView.map((i) => i.status))].map((s) => ({ value: s, label: s, badge: tone(s), count: inView.filter((i) => i.status === s).length }))} />}
          </div>
          {view === "replies" && <JiraReplies overview={overview} refresh={refresh} />}
          {view !== "replies" && data && !rows.length && <p className="text-sm text-muted-foreground">{view === "waiting" ? "No comment that mentions you is waiting for an answer." : "No issues here."}</p>}
          {view !== "replies" && <Table>
            <TableHeader><TableRow><TableHead>Issue</TableHead><TableHead>Summary</TableHead><TableHead>Status</TableHead><TableHead>What Bobot did</TableHead>{view !== "mine" && <TableHead>Assignee</TableHead>}<TableHead>Updated</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
            <TableBody>{rows.map((i) => (
              <TableRow key={i.id}>
                <TableCell className="font-mono"><a className="text-primary-text hover:underline" href={`#/jira/${i.key}`}>{i.key}</a></TableCell>
                <TableCell className="max-w-96">
                  <a className="block truncate hover:underline" title={i.title} href={`#/jira/${i.key}`}>{i.title.slice(i.key.length + 1)}</a>
                  {i.waiting && (
                    <a className="block truncate text-xs text-primary-text hover:underline" title={i.waiting.text} href={`#/jira/${i.key}`}>
                      {i.waiting.who} mentioned you: {plainText(i.waiting.text)}
                    </a>
                  )}
                </TableCell>
                <TableCell><Badge variant={tone(i.status)} dot>{i.status}</Badge></TableCell>
                <TableCell className="max-w-120 whitespace-normal">
                  {i.agent && <><State s={i.agent.status} />{i.agent.task
                    ? <a className="mt-1 block truncate text-xs text-primary-text hover:underline" href={`#/agents/${i.agent.task}`}>{i.agent.session}: {i.agent.status === "done" ? "see the result" : "see the news"}</a>
                    : <div className="mt-1 text-xs whitespace-normal text-text-2">{i.agent.why}</div>}</>}
                  {i.answer?.stands && <p className="mt-1 line-clamp-3 text-xs text-text-2" title={i.answer.stands}>{i.answer.stands}</p>}
                  {stage(i) === "reply" && <a className="mt-1 block text-xs text-primary-text hover:underline" href={`#/jira/${i.key}`}>Read the reply and post it</a>}
                  {i.answer?.status === "posted" && <a className="mt-1 block text-xs text-primary-text hover:underline" href={i.answer.url || i.url} target="_blank" rel="noreferrer">Reply posted, see it in Jira</a>}
                  {stage(i) === "new" && !i.answer?.stands && <span className="text-xs text-muted-foreground">Nothing yet</span>}
                </TableCell>
                {view !== "mine" && <TableCell>{i.assignee || "Nobody"}</TableCell>}
                <TableCell>{ago(i.updated)}</TableCell>
                <TableCell className="text-right"><Button variant="ghost" size="xs" onClick={() => setGive([i])}>Hand over</Button></TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>}
        </div>
      )}
      <ConfirmDialog tone="primary" open={asking} onOpenChange={setAsking} title={`Let agents work on ${left} ${left === 1 ? "issue" : "issues"} without asking you?`}
        description="New issues in these dates are included. The agents run commands and change files on this computer. They are told to push only a new branch, and not to merge, deploy or comment in Jira. That is an instruction, not a lock, and other people write the issues."
        confirmLabel="Let agents start" onConfirm={() => turn(true)} />
      {give.length > 0 && <HandoverSheet onClose={() => setGive([])} title={give.length === 1 ? give[0].title : `Solve ${give.length} Jira issues`}
        note={give.length === 1 ? `Jira issue ${give[0].key}: ${give[0].url}`
          : `Solve these Jira issues, newest first. Check first which are done already. Work on a new branch, and do not merge, deploy or comment in Jira. Say in the result what you did for each.\nThey are at ${give[0].url.replace(give[0].key, "")}\n${give.map((i) => `${i.key} ${i.title.slice(i.key.length + 1, i.key.length + 66)}`).join("\n")}`} />}
    </>
  );
}
