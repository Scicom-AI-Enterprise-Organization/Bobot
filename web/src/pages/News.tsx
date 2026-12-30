import { Badge, Button, Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@aies-application/scicom-design-system/components";
import { Check, Undo2 } from "lucide-react";
import { useState } from "react";
import { act, ago, api, useApi } from "../api";

type Notice = { id: number; ids: number[]; key: string; title: string; ts: number; who: string; kind: string; field: string; was: string; now: string; lines: string[]; seen: number };
const FEW = 8;
const WHAT: Record<string, string> = { description: "changed the description of", summary: "renamed", status: "moved", assignee: "changed who has", priority: "changed the priority of", labels: "changed the labels of", Attachment: "changed the files of" };

/** What other people changed or said on the person's issues: the news Jira also sends to Teams. */
export function News({ changed }: { changed: () => void }) {
  const { data, reload } = useApi<{ unread: number; items: Notice[] }>("/news", 15000);
  const [all, setAll] = useState(false);
  if (!data?.items.length) return data ? <p className="text-sm text-muted-foreground">No news from your issues.</p> : null;
  const fresh = data.items.filter((n) => !n.seen), shown = all ? data.items : fresh.length ? fresh.slice(0, FEW) : data.items.slice(0, FEW);
  const read = async (n?: Notice, to = true) => { await act(api("/news/seen", "POST", n ? { ids: n.ids, read: to } : undefined)); void reload(); changed(); };
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">News from your issues {data.unread > 0 && <Badge variant="info">{data.unread} new</Badge>}</CardTitle>
        <CardDescription>What other people changed or said in Jira. A changed description also goes to the agent that has the issue. Opening an issue from here marks that piece as read.</CardDescription>
        <CardAction className="flex gap-2">{data.unread > 0 && <Button size="sm" variant="outline" onClick={() => read()}>Mark all as read</Button>}
          {data.items.length > shown.length || all ? <Button size="sm" variant="ghost" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${data.items.length}`}</Button> : null}</CardAction>
      </CardHeader>
      <CardContent>
        <ul className="flex flex-col divide-y divide-border text-sm">
          {shown.map((n) => (
            <li key={n.id} className="flex gap-3 py-2 first:pt-0 last:pb-0">
              <span aria-hidden className={`mt-1.5 size-2.5 shrink-0 rounded-full ${n.seen ? "bg-transparent" : "bg-primary"}`} />
              <div className="min-w-0 flex-1">
                <p className={n.seen ? "" : "font-medium"}>{!n.seen && <span className="sr-only">New: </span>}{n.who} {n.kind === "comment" ? "commented on" : WHAT[n.field] ?? `changed ${n.field.toLowerCase()} of`}{" "}
                  <a className="text-primary-text hover:underline" href={`#/jira/${n.key}`} onClick={() => { if (!n.seen) void read(n); }}><span className="font-mono">{n.key}</span> {n.title}</a> <span className="text-xs font-normal text-muted-foreground">{ago(n.ts)}</span></p>
                {n.kind === "comment" && <p className="line-clamp-1 break-words text-text-2" title={n.now}>{n.now}</p>}
                {n.kind === "changed" && !n.lines.length && (n.was || n.now) && <p className="break-words text-text-2">{n.was && <><span className="line-through">{n.was}</span> to </>}<span className="font-medium text-foreground">{n.now || "nothing"}</span></p>}
                {n.lines.length > 0 && (
                  <details><summary className="cursor-pointer text-primary-text">What changed, {n.lines.length === 1 ? "1 line" : `${n.lines.length} lines`}</summary>
                    <ul className="mt-1 flex flex-col gap-0.5 font-mono text-xs">{n.lines.map((line, at) => (
                      <li key={at} className={`break-words px-2 py-0.5 ${line[0] === "+" ? "bg-good-fill/15" : "bg-bad-fill/15"}`}><span aria-hidden>{line[0] === "+" ? "+" : "−"} </span><span className="sr-only">{line[0] === "+" ? "Added: " : "Removed: "}</span>{line.slice(2)}</li>))}</ul></details>
                )}
              </div>
              <Button size="xs" variant={n.seen ? "ghost" : "outline"} className="shrink-0 self-start" aria-label={`${n.seen ? "Mark as new" : "Mark as read"}: ${n.who} on ${n.key}`} onClick={() => read(n, !n.seen)}>{n.seen ? <><Undo2 />Mark as new</> : <><Check />Mark as read</>}</Button>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
