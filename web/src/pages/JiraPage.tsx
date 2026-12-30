import { Badge, Button, ConfirmDialog, EmptyState, FilterChip, Input, Label, PageHeader, SegmentedControl, SettingRow, Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, Switch, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@aies-application/scicom-design-system/components";
import { SquareKanban } from "lucide-react";
import { useState } from "react";
import { act, ago, api, useApi, useTab } from "../api";
import type { PageProps } from "../App";
import { HandoverSheet, State } from "./AgentsPage";

type Issue = { id: number; key: string; title: string; status: string; type: string; priority: string; created?: string; agent?: { session: string; status: string; note: string; why: string } | null; assignee: string; project: string; url: string; updated: number;
  mine?: boolean; closed?: boolean; waiting?: { who: string; text: string; id: string } | null };
const tone = (s: string) => (/done|closed|resolved/i.test(s) ? "good" : /progress|review|analysis/i.test(s) ? "info" : /pending|wait|block|hold/i.test(s) ? "warn" : "default");

const MOST = 40; // one card holds about this many

export function JiraPage({ overview, refresh }: PageProps) {
  const { data } = useApi<Issue[]>("/jira", 15000);
  const [status, setStatus] = useState<string[]>([]);
  const [view, setView] = useTab(["mine", "waiting", "all"]);
  const [give, setGive] = useState<Issue[]>([]);
  const [look, setLook] = useState<Issue | null>(null);
  const from = String(overview?.settings.jira_from ?? ""), until = String(overview?.settings.jira_until ?? "");
  const range = async (change: { jira_from?: string; jira_until?: string }) => { await act(api("/settings", "PUT", change)); void refresh(); };
  const ranged = (data ?? []).filter((i) => (!from || (i.created ?? "").slice(0, 10) >= from) && (!until || (!!i.created && i.created.slice(0, 10) <= until)));
  const auto = !!overview?.settings.jira_auto, most = Number(overview?.settings.jira_auto_at_once ?? 3);
  const [asking, setAsking] = useState(false);
  const turn = async (on: boolean) => {
    if (await act(api("/settings", "PUT", { jira_auto: on }), on ? "Agents start on your issues" : "Agents get no new issues") && on && overview?.settings.autopilot) void act(api("/run/tickets", "POST"));
    void refresh();
  };
  const left = ranged.filter((i) => i.mine && !i.closed && !i.agent && !/reject|cancel|declin|duplicate|won.?t/i.test(i.status)).length;
  const state = !from ? "Choose a from date first." : auto && !overview?.settings.autopilot ? "Autopilot is off, so nothing starts. Turn it on in Settings."
    : `${left} ${left === 1 ? "issue" : "issues"} in these dates ${left === 1 ? "has" : "have"} no agent yet. Each goes to a free agent that fits, at most ${most} at a time. What needs a decision is marked for you.`;
  const read = <Button size="sm" variant={data?.length ? "outline" : undefined} disabled={overview?.active.includes("jira")} onClick={() => act(api("/run/jira", "POST"), "Reading Jira")}>Read Jira</Button>;
  const views: Record<string, Issue[]> = {
    mine: ranged.filter((i) => i.mine && !i.closed), waiting: ranged.filter((i) => i.waiting), all: ranged,
  };
  const inView = views[view];
  const rows = inView.filter((i) => !status.length || status.includes(i.status));
  const work = rows.filter((i) => !i.closed && !i.agent?.session).slice(0, MOST); // not what an agent has already
  return (
    <>
      <PageHeader title="Jira" description="Issues you have, raised or watch. Bobot reads them and never changes them." actions={data?.length ? read : undefined} />
      {data?.length === 0 ? (
        <EmptyState icon={<SquareKanban />} title="No issues yet" action={read}>Connect Jira once: run “bobot connect jira” in a terminal. Your token stays in the Keychain.</EmptyState>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="flex flex-col gap-1.5"><Label htmlFor="jira-from">Raised from</Label><Input id="jira-from" type="date" className="w-44" value={from} max={until || undefined} onChange={(e) => range({ jira_from: e.target.value })} /></div>
            <div className="flex flex-col gap-1.5"><Label htmlFor="jira-until">Until</Label><Input id="jira-until" type="date" className="w-44" value={until} min={from || undefined} onChange={(e) => range({ jira_until: e.target.value })} /></div>
            {(from || until) && <Button variant="ghost" onClick={() => range({ jira_from: "", jira_until: "" })}>Any date</Button>}
            {work.length > 1 && <Button className="ml-auto" onClick={() => setGive(work)}>{work.length === MOST ? `Hand over the newest ${MOST}` : `Hand over these ${work.length}`}</Button>}
          </div>
          <div className="border border-border bg-card">
            <SettingRow title="Let agents do these by themselves" description={state}
              control={<Switch checked={auto} disabled={!from && !auto} onCheckedChange={(on) => (on ? setAsking(true) : void turn(false))} aria-label="Let agents do these by themselves" />} />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <SegmentedControl aria-label="Which issues" value={view} onValueChange={(v) => { setView(v); setStatus([]); }} options={[
              { value: "mine", label: `Assigned to you (${views.mine.length})` }, { value: "waiting", label: `Mentions you (${views.waiting.length})` }, { value: "all", label: `All (${views.all.length})` }]} />
            <FilterChip label="Status" value={status} onChange={setStatus} options={[...new Set(inView.map((i) => i.status))].map((s) => ({ value: s, label: s, badge: tone(s), count: inView.filter((i) => i.status === s).length }))} />
          </div>
          {data && !rows.length && <p className="text-sm text-muted-foreground">{view === "waiting" ? "No comment that mentions you is waiting for an answer." : "No issues here."}</p>}
          <Table>
            <TableHeader><TableRow><TableHead>Issue</TableHead><TableHead>Summary</TableHead><TableHead>Status</TableHead><TableHead>Agent</TableHead><TableHead>Assignee</TableHead><TableHead>Updated</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
            <TableBody>{rows.map((i) => (
              <TableRow key={i.id}>
                <TableCell className="font-mono"><a className="text-primary-text hover:underline" href={i.url} target="_blank" rel="noreferrer">{i.key}</a></TableCell>
                <TableCell className="max-w-120">
                  <div className="truncate" title={i.title}>{i.title.slice(i.key.length + 1)}</div>
                  {i.waiting && (
                    <a className="block truncate text-xs text-primary-text hover:underline" title={i.waiting.text} href={`${i.url}?focusedCommentId=${i.waiting.id}`} target="_blank" rel="noreferrer">
                      {i.waiting.who} mentioned you: {i.waiting.text}
                    </a>
                  )}
                </TableCell>
                <TableCell><Badge variant={tone(i.status)} dot>{i.status}</Badge></TableCell>
                <TableCell className="max-w-72">
                  {i.agent && <><State s={i.agent.status} /><button type="button" className="mt-1 block max-w-full truncate text-left text-xs text-primary-text hover:underline" onClick={() => setLook(i)}>{i.agent.session ? `${i.agent.session}: ${i.agent.status === "done" ? "result, not replied by Bobot" : "latest news"}` : i.agent.why}</button></>}
                </TableCell>
                <TableCell>{i.assignee || "Nobody"}</TableCell>
                <TableCell>{ago(i.updated)}</TableCell>
                <TableCell className="text-right"><Button variant="ghost" size="xs" onClick={() => setGive([i])}>Hand over</Button></TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
        </div>
      )}
      <ConfirmDialog tone="primary" open={asking} onOpenChange={setAsking} title={`Let agents work on ${left} ${left === 1 ? "issue" : "issues"} without asking you?`}
        description="New issues in these dates are included. The agents run commands and change files on this computer. They are told to push only a new branch, and not to merge, deploy or comment in Jira. That is an instruction, not a lock, and other people write the issues."
        confirmLabel="Let agents start" onConfirm={() => turn(true)} />
      {look?.agent && (
        <Sheet open onOpenChange={(o) => { if (!o) setLook(null); }}>
          <SheetContent>
            <SheetHeader><SheetTitle>{look.title}</SheetTitle>
              <SheetDescription>{look.agent.session ? `What ${look.agent.session} says about its work.` : "Why this one needs you."} Bobot does not write in Jira: the reply is yours to post.</SheetDescription></SheetHeader>
            <div className="flex flex-1 flex-col gap-3 overflow-auto px-6 py-4" tabIndex={0}>
              <div><State s={look.agent.status} /></div>
              <p className="text-sm break-words whitespace-pre-wrap">{look.agent.note || look.agent.why || "No news yet."}</p>
            </div>
            <SheetFooter><Button variant="ghost" onClick={() => setLook(null)}>Close</Button><Button asChild><a href={look.url} target="_blank" rel="noreferrer">Reply in Jira</a></Button></SheetFooter>
          </SheetContent>
        </Sheet>
      )}
      {give.length > 0 && <HandoverSheet onClose={() => setGive([])} title={give.length === 1 ? give[0].title : `Solve ${give.length} Jira issues`}
        note={give.length === 1 ? `Jira issue ${give[0].key}: ${give[0].url}`
          : `Solve these Jira issues, newest first. Check first which are done already. Work on a new branch, and do not merge, deploy or comment in Jira. Say in the result what you did for each.\nThey are at ${give[0].url.replace(give[0].key, "")}\n${give.map((i) => `${i.key} ${i.title.slice(i.key.length + 1, i.key.length + 66)}`).join("\n")}`} />}
    </>
  );
}
