import { EmptyState, PageHeader, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@aies-application/scicom-design-system/components";
import { ago, jobName, type Run, runDetail, useApi } from "../api";
import type { PageProps } from "../App";
import { RunBadge } from "./OverviewPage";

const took = (r: Run) => { const s = Math.round((r.ended ?? Date.now() / 1000) - r.started); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; };

export function ActivityPage(_: PageProps) {
  const { data } = useApi<{ runs: Run[] }>("/runs", 3000);
  return (
    <>
      <PageHeader title="Activity" description="Everything Bobot has done. Cost is what the Claude runs would cost at API prices: on a Claude plan they count towards your limits instead. Codex runs show no cost." />
      {data?.runs.length === 0 ? <EmptyState title="Nothing has run yet">Start the first read on the Overview page.</EmptyState> : (
        <Table>
          <TableHeader><TableRow><TableHead>Work</TableHead><TableHead>Status</TableHead><TableHead>Result</TableHead><TableHead>Started</TableHead><TableHead className="text-right">Took</TableHead><TableHead className="text-right">Agent runs</TableHead><TableHead className="text-right">Cost</TableHead></TableRow></TableHeader>
          <TableBody>{data?.runs.map((r) => (
            <TableRow key={r.id}>
              <TableCell className="font-medium">{jobName(r.job)}</TableCell><TableCell><RunBadge status={r.status} /></TableCell>
              <TableCell className="max-w-160 whitespace-normal text-text-2">{runDetail(r)}</TableCell><TableCell>{ago(r.started)}</TableCell>
              <TableCell className="text-right">{took(r)}</TableCell><TableCell className="text-right">{r.calls}</TableCell><TableCell className="text-right">${r.cost.toFixed(2)}</TableCell>
            </TableRow>
          ))}</TableBody>
        </Table>
      )}
    </>
  );
}
