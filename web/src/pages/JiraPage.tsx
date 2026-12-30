import { Badge, Button, EmptyState, FilterChip, Input, Label, PageHeader, SegmentedControl, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@aies-application/scicom-design-system/components";
import { SquareKanban } from "lucide-react";
import { useState } from "react";
import { act, ago, api, useApi } from "../api";
import type { PageProps } from "../App";
import { HandoverSheet } from "./AgentsPage";

type Issue = { id: number; key: string; title: string; status: string; type: string; priority: string; created?: string; assignee: string; project: string; url: string; updated: number;
  mine?: boolean; closed?: boolean; waiting?: { who: string; text: string; id: string } | null };
const tone = (s: string) => (/done|closed|resolved/i.test(s) ? "good" : /progress|review|analysis/i.test(s) ? "info" : /pending|wait|block|hold/i.test(s) ? "warn" : "default");

const MOST = 40; // one card holds about this many

export function JiraPage({ overview, refresh }: PageProps) {
  const { data } = useApi<Issue[]>("/jira", 15000);
  const [status, setStatus] = useState<string[]>([]);
  const [view, setView] = useState("mine");
  const [give, setGive] = useState<Issue[]>([]);
  const from = String(overview?.settings.jira_from ?? ""), until = String(overview?.settings.jira_until ?? "");
  const range = async (change: { jira_from?: string; jira_until?: string }) => { await act(api("/settings", "PUT", change)); void refresh(); };
  const ranged = (data ?? []).filter((i) => (!from || (i.created ?? "").slice(0, 10) >= from) && (!until || (!!i.created && i.created.slice(0, 10) <= until)));
  const read = <Button size="sm" variant={data?.length ? "outline" : undefined} disabled={overview?.active.includes("jira")} onClick={() => act(api("/run/jira", "POST"), "Reading Jira")}>Read Jira</Button>;
  const views: Record<string, Issue[]> = {
    mine: ranged.filter((i) => i.mine && !i.closed), waiting: ranged.filter((i) => i.waiting), all: ranged,
  };
  const inView = views[view];
  const rows = inView.filter((i) => !status.length || status.includes(i.status));
  const work = rows.filter((i) => !i.closed).slice(0, MOST);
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
          <div className="flex flex-wrap items-center gap-3">
            <SegmentedControl aria-label="Which issues" value={view} onValueChange={(v) => { setView(v); setStatus([]); }} options={[
              { value: "mine", label: `Assigned to you (${views.mine.length})` }, { value: "waiting", label: `Mentions you (${views.waiting.length})` }, { value: "all", label: `All (${views.all.length})` }]} />
            <FilterChip label="Status" value={status} onChange={setStatus} options={[...new Set(inView.map((i) => i.status))].map((s) => ({ value: s, label: s, badge: tone(s), count: inView.filter((i) => i.status === s).length }))} />
          </div>
          {data && !rows.length && <p className="text-sm text-muted-foreground">{view === "waiting" ? "No comment that mentions you is waiting for an answer." : "No issues here."}</p>}
          <Table>
            <TableHeader><TableRow><TableHead>Issue</TableHead><TableHead>Summary</TableHead><TableHead>Status</TableHead><TableHead>Assignee</TableHead><TableHead>Updated</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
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
                <TableCell>{i.assignee || "Nobody"}</TableCell>
                <TableCell>{ago(i.updated)}</TableCell>
                <TableCell className="text-right"><Button variant="ghost" size="xs" onClick={() => setGive([i])}>Hand over</Button></TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
        </div>
      )}
      {give.length > 0 && <HandoverSheet onClose={() => setGive([])} title={give.length === 1 ? give[0].title : `Solve ${give.length} Jira issues`}
        note={give.length === 1 ? `Jira issue ${give[0].key}: ${give[0].url}`
          : `Solve these Jira issues, newest first. Check first which are done already. Work on a new branch, and do not merge, deploy or comment in Jira. Say in the result what you did for each.\nThey are at ${give[0].url.replace(give[0].key, "")}\n${give.map((i) => `${i.key} ${i.title.slice(i.key.length + 1, i.key.length + 66)}`).join("\n")}`} />}
    </>
  );
}
