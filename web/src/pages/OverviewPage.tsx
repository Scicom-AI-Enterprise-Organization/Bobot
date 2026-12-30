import {
  Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle, KeyValueList, PageHeader, StatCell, StatStrip,
} from "@aies-application/scicom-design-system/components";
import { Info } from "lucide-react";
import { act, ago, api, jobName, runDetail, type Source, SOURCE_NAME } from "../api";
import type { PageProps } from "../App";

export function RunBadge({ status }: { status: string }) {
  const [variant, word] = status === "done" ? (["good", "Done"] as const) : status === "failed" ? (["bad", "Failed"] as const) : (["info", "Running"] as const);
  return <Badge variant={variant} dot>{word}</Badge>;
}

export function OverviewPage({ overview: o, refresh }: PageProps) {
  if (!o) return <PageHeader title="Overview" />;
  const run = async (job: string) => { await act(api(`/run/${job}`, "POST"), `${jobName(job)} started`); void refresh(); };
  const fresh = !o.sources.local.items && !o.sources.teams.items;
  const busy = o.active.length > 0;
  const waiting = (o.drafts.waiting ?? 0) + (o.drafts.failed ?? 0) + (o.drafts.unsure ?? 0);
  return (
    <>
      <PageHeader
        title="Overview"
        meta={o.me ? `Learning from ${o.me}` : "Nobody learned yet"}
        actions={fresh
          ? <Button disabled={busy} onClick={() => run("first")}>Start the first read</Button>
          : <Button disabled={busy} onClick={() => run("poll")}>Check for new messages</Button>}
      />
      {fresh && !busy && (
        <Alert>
          <Info />
          <AlertTitle>Start with the first read</AlertTitle>
          <AlertDescription>
            Bobot reads this computer, Teams and Jira, then learns how you write. Sign in to Teams in Chrome first. It takes a while, and nothing is sent to anyone.
          </AlertDescription>
        </Alert>
      )}
      <StatStrip>
        <StatCell label="Replies waiting" value={waiting} tone="warn" onClick={() => { location.hash = "#/replies"; }} hint="Look at them" />
        <StatCell label="Replies sent" value={o.drafts.sent ?? 0} tone="good" />
        <StatCell label="Chats answered" value={(o.chats.draft ?? 0) + (o.chats.auto ?? 0)} hint={`${o.chats.auto ?? 0} automatic`} />
        <StatCell label="Chats ignored" value={o.chats.ignore ?? 0} />
        <StatCell label="Files kept private" value={o.kept_private} hint="Never read" />
      </StatStrip>
      <div className="grid gap-page-gap lg:grid-cols-3">
        {(["local", "teams", "jira"] as Source[]).map((s) => {
          const x = o.sources[s];
          return (
            <Card key={s}>
              <CardHeader>
                <CardTitle>{SOURCE_NAME[s]}</CardTitle>
                <CardDescription>{x.newest ? `Last change read ${ago(x.newest)}` : "Not read yet"}</CardDescription>
                <CardAction><Button variant="outline" size="sm" disabled={busy} onClick={() => run(s)}>Read now</Button></CardAction>
              </CardHeader>
              <CardContent>
                <KeyValueList items={[
                  ...(s === "local" ? [{ label: "Folders", value: o.folders.toLocaleString("en") }, { label: "Files read", value: x.items.toLocaleString("en") }]
                    : s === "teams" ? [{ label: "Messages", value: o.messages.toLocaleString("en") }, { label: "Chat days", value: x.items.toLocaleString("en") }]
                    : [{ label: "Issues", value: x.items.toLocaleString("en") }]),
                  { label: s === "teams" ? "Chats learned" : "Projects learned", value: x.groups.toLocaleString("en") },
                  { label: "People and topics", value: x.entities.toLocaleString("en") },
                ]} />
              </CardContent>
            </Card>
          );
        })}
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Latest work</CardTitle>
          <CardAction><Button variant="link" asChild><a href="#/activity">View all</a></Button></CardAction>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          {o.runs.length === 0 && <p className="text-sm text-muted-foreground">Nothing has run yet.</p>}
          {o.runs.slice(0, 5).map((r) => (
            <div key={r.id} className="flex items-baseline gap-3 text-sm">
              <RunBadge status={r.status} />
              <span className="shrink-0 font-medium">{jobName(r.job)}</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground" title={runDetail(r)}>{runDetail(r)}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{ago(r.started)}</span>
            </div>
          ))}
        </CardContent>
      </Card>
    </>
  );
}
