import { Button, EmptyState, FilterChip, Input, PageHeader, Pagination, SegmentedControl, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, ToggleChip } from "@aies-application/scicom-design-system/components";
import { useEffect, useState } from "react";
import { ago, jobName, type Run, runDetail, useApi } from "../api";
import type { PageProps } from "../App";
import { RunBadge } from "./OverviewPage";

type Page = { runs: Run[]; total: number; jobs: Record<string, number>; statuses: Record<string, number>; quiet: number; calls: number; cost: number };
const SIZE = 15, DAY = 86400;
const took = (r: Run) => { const s = Math.round((r.ended ?? Date.now() / 1000) - r.started); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; };
const clock = (t: number) => new Date(t * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const STATUS = [["done", "Done", "good"], ["failed", "Failed", "bad"], ["running", "Running", "info"]] as const;
const RANGES = [{ value: "today", label: "Today" }, { value: "week", label: "7 days" }, { value: "month", label: "30 days" }, { value: "all", label: "All" }];
/** The start of today, or of the day 6 or 29 days back: it stays the same all day, so the list is not asked again every second. */
const from = (range: string) => { const d = new Date(); d.setHours(0, 0, 0, 0); return range === "all" ? 0 : d.getTime() / 1000 - (range === "week" ? 6 : range === "month" ? 29 : 0) * DAY; };

/** Everything Bobot has done, a page at a time. Narrow it by the kind of work, how it ended, the days, or words in the result.
 *  Runs that looked and found nothing are left out until asked for: they are most of the list and say the least. */
export function ActivityPage(_: PageProps) {
  const [page, setPage] = useState(1);
  const [kinds, setKinds] = useState<string[]>([]);
  const [states, setStates] = useState<string[]>([]);
  const [range, setRange] = useState("all");
  const [busy, setBusy] = useState(() => localStorage.getItem("bobot-activity-all") !== "1");
  const [text, setText] = useState("");
  const [words, setWords] = useState("");
  useEffect(() => { const t = setTimeout(() => { setWords(text.trim()); setPage(1); }, 300); return () => clearTimeout(t); }, [text]);
  const { data } = useApi<Page>(`/runs?page=${page}&size=${SIZE}&job=${kinds.join(",")}&status=${states.join(",")}&since=${from(range)}&q=${encodeURIComponent(words)}&busy=${busy ? 1 : 0}`, 3000);
  useEffect(() => { if (data && page > 1 && (page - 1) * SIZE >= data.total) setPage(1); }, [data, page]);
  const first = <T,>(set: (v: T) => void) => (v: T) => { set(v); setPage(1); };
  const narrowed = kinds.length > 0 || states.length > 0 || range !== "all" || !!text;
  const clear = () => { setKinds([]); setStates([]); setRange("all"); setText(""); setPage(1); };
  const jobs = [...new Set([...Object.keys(data?.jobs ?? {}), ...kinds])].sort((a, b) => (data?.jobs[b] ?? 0) - (data?.jobs[a] ?? 0));
  return (
    <>
      <PageHeader title="Activity" description="Everything Bobot has done. Cost is what the Claude runs would cost at API prices: on a Claude plan they count towards your limits instead. Codex runs show no cost." />
      <div className="flex flex-wrap items-center gap-2">
        <Input className="w-56" type="search" aria-label="Search the results" placeholder="Search the results" value={text} onChange={(e) => setText(e.target.value)} />
        <FilterChip label="Work" value={kinds} onChange={first(setKinds)} options={jobs.map((j) => ({ value: j, label: jobName(j), count: data?.jobs[j] ?? 0 }))} />
        <FilterChip label="Status" value={states} onChange={first(setStates)} options={STATUS.map(([value, label, badge]) => ({ value, label, badge, count: data?.statuses[value] ?? 0 }))} />
        <ToggleChip pressed={busy} onClick={() => { localStorage.setItem("bobot-activity-all", busy ? "1" : "0"); setBusy(!busy); setPage(1); }} title={data?.quiet ? `${data.quiet.toLocaleString("en")} runs looked and found nothing new` : undefined}>Found something</ToggleChip>
        <SegmentedControl size="sm" aria-label="From when" value={range} onValueChange={first(setRange)} options={RANGES} />
        {narrowed && <Button size="sm" variant="ghost" onClick={clear}>Clear filters</Button>}
        {data && <span className="ml-auto text-sm text-muted-foreground" role="status">{data.total.toLocaleString("en")} {data.total === 1 ? "run" : "runs"} · {data.calls.toLocaleString("en")} agent runs · ${data.cost.toFixed(2)}</span>}
      </div>
      {!data ? <p className="text-sm text-muted-foreground" role="status">Opening the list…</p> : data.total === 0 ? (
        narrowed || busy ? <EmptyState title="No run matches" action={<Button size="sm" variant="outline" onClick={() => { clear(); if (busy) { localStorage.setItem("bobot-activity-all", "1"); setBusy(false); } }}>Show every run</Button>}>{busy && data.quiet ? `${data.quiet.toLocaleString("en")} runs in these days looked and found nothing new, and are left out.` : "Nothing fits these filters."}</EmptyState>
          : <EmptyState title="Nothing has run yet">Start the first read on the Overview page.</EmptyState>
      ) : (
        <>
          <Table>
            <TableHeader><TableRow><TableHead>Work</TableHead><TableHead>Status</TableHead><TableHead>Result</TableHead><TableHead>Started</TableHead><TableHead className="text-right">Took</TableHead><TableHead className="text-right">Agent runs</TableHead><TableHead className="text-right">Cost</TableHead></TableRow></TableHeader>
            <TableBody>{data.runs.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="font-medium">{jobName(r.job)}</TableCell><TableCell><RunBadge status={r.status} /></TableCell>
                <TableCell className="max-w-160 whitespace-normal text-text-2">{runDetail(r)}</TableCell><TableCell className="whitespace-nowrap" title={clock(r.started)}>{Date.now() / 1000 - r.started < DAY ? ago(r.started) : clock(r.started)}</TableCell>
                <TableCell className="text-right">{took(r)}</TableCell><TableCell className="text-right">{r.calls}</TableCell><TableCell className="text-right">${r.cost.toFixed(2)}</TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
          {data.total > SIZE && <Pagination page={page} pageSize={SIZE} total={data.total} onPageChange={setPage} />}
        </>
      )}
    </>
  );
}
