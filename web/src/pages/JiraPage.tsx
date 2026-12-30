import { Badge, Button, EmptyState, FilterChip, PageHeader, Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@aies-application/scicom-design-system/components";
import { SquareKanban } from "lucide-react";
import { useState } from "react";
import { act, ago, api, useApi } from "../api";
import type { PageProps } from "../App";
import { HandoverSheet } from "./AgentsPage";

type Issue = { id: number; key: string; title: string; status: string; type: string; priority: string; assignee: string; project: string; url: string; updated: number };
const tone = (s: string) => (/done|closed|resolved/i.test(s) ? "good" : /progress|review|analysis/i.test(s) ? "info" : /pending|wait|block|hold/i.test(s) ? "warn" : "default");

export function JiraPage({ overview }: PageProps) {
  const { data } = useApi<Issue[]>("/jira", 15000);
  const [status, setStatus] = useState<string[]>([]);
  const [give, setGive] = useState<Issue | null>(null);
  const read = <Button size="sm" disabled={overview?.active.includes("jira")} onClick={() => act(api("/run/jira", "POST"), "Reading Jira")}>Read Jira</Button>;
  const rows = (data ?? []).filter((i) => !status.length || status.includes(i.status));
  return (
    <>
      <PageHeader title="Jira" description="Issues you have, raised or watch. Bobot reads them and never changes them." actions={data?.length ? read : undefined} />
      {data?.length === 0 ? (
        <EmptyState icon={<SquareKanban />} title="No issues yet" action={read}>Connect Jira once: run “bobot connect jira” in a terminal. Your token stays in the Keychain.</EmptyState>
      ) : (
        <div className="flex flex-col gap-3">
          <div><FilterChip label="Status" value={status} onChange={setStatus} options={[...new Set((data ?? []).map((i) => i.status))].map((s) => ({ value: s, label: s, badge: tone(s), count: data!.filter((i) => i.status === s).length }))} /></div>
          <Table>
            <TableHeader><TableRow><TableHead>Issue</TableHead><TableHead>Summary</TableHead><TableHead>Status</TableHead><TableHead>Assignee</TableHead><TableHead>Updated</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
            <TableBody>{rows.map((i) => (
              <TableRow key={i.id}>
                <TableCell className="font-mono"><a className="text-primary-text hover:underline" href={i.url} target="_blank" rel="noreferrer">{i.key}</a></TableCell>
                <TableCell className="max-w-120 truncate" title={i.title}>{i.title.slice(i.key.length + 1)}</TableCell>
                <TableCell><Badge variant={tone(i.status)} dot>{i.status}</Badge></TableCell>
                <TableCell>{i.assignee || "Nobody"}</TableCell>
                <TableCell>{ago(i.updated)}</TableCell>
                <TableCell className="text-right"><Button variant="ghost" size="xs" onClick={() => setGive(i)}>Hand over</Button></TableCell>
              </TableRow>
            ))}</TableBody>
          </Table>
        </div>
      )}
      {give && <HandoverSheet title={give.title} note={`Jira issue ${give.key}: ${give.url}`} onClose={() => setGive(null)} />}
    </>
  );
}
