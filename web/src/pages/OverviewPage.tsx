import {
  Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle, KeyValueList, PageHeader, Pagination, StatCell, StatStrip,
  Table, Tabs, TabsContent, TabsCount, TabsList, TabsTrigger, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from "@aies-application/scicom-design-system/components";
import { CircleCheck, ExternalLink, Info } from "lucide-react";
import { useState } from "react";
import { act, ago, api, type Source, SOURCE_NAME, useApi, useTab } from "../api";
import type { PageProps } from "../App";
import { News } from "./News";
import { type Issue, mineInDates, pullOf, settled, StepCells, StepHeads } from "./Steps";

type Need = { kind: string; tone: "bad" | "warn" | "info"; title: string; text: string; action: string; href: string; link: string };
type Health = { name: string; state: "good" | "warn" | "bad" | "off"; text: string; href?: string; fix?: string; at?: number | null };
type Did = { ts: number; kind: string; key: string; text: string; link: string; task: number | null };
type Home = { needs: Need[]; health: Health[]; today: Did[] };
const TONE = { bad: ["bg-bad-fill", "Urgent"], warn: ["bg-warn-fill", "Needs you"], info: ["bg-primary", "Ready"] } as const;
const STATE = { good: "good", warn: "warn", bad: "bad", off: "default" } as const;
const COLOR: Record<string, string> = { finished: "bg-good-fill", passed: "bg-good-fill", merged: "bg-good-fill", live: "bg-good-fill", posted: "bg-good-fill", "auto-posted": "bg-good-fill", checked: "bg-good-fill",
  failed: "bg-bad-fill", conflict: "bg-bad-fill", stuck: "bg-warn-fill", "sent-back": "bg-warn-fill", decide: "bg-warn-fill", nudged: "bg-warn-fill" };
const SHOWN = 12, DAY_ROWS = 14;
const clock = (t: number) => new Date(t * 1000).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });

export function RunBadge({ status }: { status: string }) {
  const [variant, word] = status === "done" ? (["good", "Done"] as const) : status === "failed" ? (["bad", "Failed"] as const) : (["info", "Running"] as const);
  return <Badge variant={variant} dot>{word}</Badge>;
}

/** The first page. What waits for the person is on the first screen; where every issue stands, the news, what happened and Bobot's own state are tabs. */
export function OverviewPage({ overview: o, refresh }: PageProps) {
  const { data: home } = useApi<Home>("/home", 5000);
  const { data: all } = useApi<Issue[]>("/jira", 15000);
  const [tab, setTab] = useTab(["issues", "news", "day", "bobot"]);
  const [day, setDay] = useState(1);
  if (!o) return <PageHeader title="Overview" />;
  const run = async (job: string) => { await act(api(`/run/${job}`, "POST")); void refresh(); };
  const fresh = !o.sources.local.items && !o.sources.teams.items;
  const busy = o.active.length > 0;
  const waiting = (o.drafts.waiting ?? 0) + (o.drafts.failed ?? 0) + (o.drafts.unsure ?? 0);
  const issues = mineInDates(all ?? [], String(o.settings.jira_from ?? ""), String(o.settings.jira_until ?? ""));
  const pulls = issues.map((i) => pullOf(i.code)).filter((p) => p?.state === "OPEN");
  const count = (f: (i: Issue) => unknown) => issues.filter(f).length;
  const left = issues.filter((i) => !settled(i)), finished = issues.length - left.length;
  const broken = pulls.filter((p) => p!.conflict || p!.checks === "failed").length, wrong = (home?.health ?? []).filter((h) => h.state === "bad" || h.state === "warn").length;
  return (
    <>
      <PageHeader
        title="Overview"
        meta={o.me ? `Learning from ${o.me}` : "Nobody learned yet"}
        actions={fresh
          ? <Button disabled={busy} onClick={() => run("first")}>Start the first read</Button>
          : <Button variant="outline" disabled={busy} onClick={() => run("poll")}>Check for new messages</Button>}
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
        <StatCell label="Waiting for you" value={home?.needs.length ?? 0} tone={home?.needs.some((n) => n.tone === "bad") ? "bad" : home?.needs.length ? "warn" : "good"} hint={home?.needs.length ? "Listed below" : "Nothing"} />
        <StatCell label="Agents working" value={count((i) => ["todo", "doing"].includes(i.agent?.status ?? ""))} hint={`of ${issues.length} open issues`} onClick={() => { location.hash = "#/agents"; }} />
        <StatCell label="Pull requests open" value={pulls.length} tone={broken ? "bad" : undefined} hint={broken ? `${broken} with a conflict or failed checks` : "waiting for review"} />
        <StatCell label="Live" value={count((i) => i.code.some((b) => b.live?.has))} tone="good" hint="asked of production" />
        <StatCell label="Replies to post" value={o.answers} tone="warn" hint="Read and post" onClick={() => { location.hash = "#/jira/replies"; }} />
      </StatStrip>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">Waiting for you {!!home?.needs.length && <Badge variant={home.needs.some((n) => n.tone === "bad") ? "bad" : "warn"}>{home.needs.length}</Badge>}</CardTitle>
          <CardDescription>Everything else goes on by itself.</CardDescription>
        </CardHeader>
        <CardContent>
          {home && !home.needs.length && <p className="flex items-center gap-2 text-sm text-text-2"><CircleCheck className="size-4 text-good-text" />Nothing waits for you.</p>}
          <ul className="flex flex-col divide-y divide-border">
            {home?.needs.map((n, at) => (
              <li key={`${n.kind}${n.title}${at}`} className="flex items-center gap-3 py-2 first:pt-0 last:pb-0">
                <span aria-hidden className={`size-2.5 shrink-0 rounded-full ${TONE[n.tone][0]}`} />
                <p className="min-w-0 flex-1 truncate text-sm" title={n.text}><span className="sr-only">{TONE[n.tone][1]}: </span><span className="font-medium">{n.title}</span>{n.text && <span className="text-text-2"> · {n.text}</span>}</p>
                {n.action && <Button size="xs" variant={n.tone === "info" ? "outline" : undefined} asChild><a href={n.link || n.href} {...(n.link ? { target: "_blank", rel: "noreferrer" } : {})}>{n.action}{n.link && <ExternalLink />}</a></Button>}
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="issues">Issues not finished <TabsCount>{left.length}</TabsCount></TabsTrigger>
          <TabsTrigger value="news">News <TabsCount>{o.news ?? 0}</TabsCount></TabsTrigger>
          <TabsTrigger value="day">Last 24 hours</TabsTrigger>
          <TabsTrigger value="bobot">Bobot itself {wrong > 0 && <TabsCount>{wrong}</TabsCount>}</TabsTrigger>
        </TabsList>
        <TabsContent value="issues" className="flex flex-col gap-3 pt-4">
          {issues.length > 0 && <Table>
            <TableHeader><TableRow><TableHead>Issue</TableHead><TableHead>Summary</TableHead><StepHeads /></TableRow></TableHeader>
            <TableBody>{left.slice(0, SHOWN).map((i) => (
              <TableRow key={i.id}>
                <TableCell className="font-mono"><a className="text-primary-text hover:underline" href={`#/jira/${i.key}`}>{i.key}</a></TableCell>
                <TableCell className="w-full max-w-0"><a className="block truncate hover:underline" title={i.title} href={`#/jira/${i.key}`}>{i.title.slice(i.key.length + 1)}</a></TableCell>
                <StepCells i={i} />
              </TableRow>
            ))}</TableBody>
          </Table>}
          {left.length === 0 && <p className="flex items-center gap-2 text-sm text-text-2"><CircleCheck className="size-4 text-good-text" />Nothing is left on any of your issues.</p>}
          <p className="text-sm text-muted-foreground">Each issue goes from an agent to a fix, a pull request, its checks, production and your reply. A dash is a step that has not come yet. {left.length > SHOWN && `These are the newest ${SHOWN} of ${left.length}. `}{finished > 0 && `${finished} more ${finished === 1 ? "is" : "are"} finished on your side. `}<a className="text-primary-text hover:underline" href="#/jira">See all issues</a></p>
        </TabsContent>
        <TabsContent value="news" className="pt-4"><News changed={() => void refresh()} /></TabsContent>
        <TabsContent value="day" className="pt-4">
          <Card>
            <CardHeader><CardTitle>The last 24 hours</CardTitle><CardDescription>What agents, Bobot and you did, newest first.</CardDescription><CardAction><Button variant="link" asChild><a href="#/activity">Bobot's own runs</a></Button></CardAction></CardHeader>
            <CardContent className="flex flex-col gap-3">
              {home && !home.today.length && <p className="text-sm text-muted-foreground">Nothing happened yet.</p>}
              <ol className="flex flex-col gap-2 text-sm">
                {home?.today.slice((day - 1) * DAY_ROWS, day * DAY_ROWS).map((e, at) => (
                  <li key={`${e.ts}${at}`} className="flex items-baseline gap-3">
                    <span className="w-11 shrink-0 text-xs text-muted-foreground tabular-nums" title={ago(e.ts)}>{clock(e.ts)}</span>
                    <span aria-hidden className={`size-2 shrink-0 translate-y-[-1px] rounded-full ${COLOR[e.kind] ?? "bg-primary"}`} />
                    <span className="min-w-0 flex-1 truncate" title={e.text}>{e.key && <a className="mr-1.5 font-mono text-primary-text hover:underline" href={`#/jira/${e.key}`}>{e.key}</a>}{e.text.slice(0, 240)}</span>
                    {e.link ? <a className="inline-flex shrink-0 items-center gap-1 text-xs text-primary-text hover:underline" href={e.link} target="_blank" rel="noreferrer">See it<ExternalLink className="size-3" /></a>
                      : e.task && <a className="shrink-0 text-xs text-primary-text hover:underline" href={`#/agents/${e.task}`}>card #{e.task}</a>}
                  </li>
                ))}
              </ol>
              {(home?.today.length ?? 0) > DAY_ROWS && <Pagination page={day} pageSize={DAY_ROWS} total={home!.today.length} onPageChange={setDay} />}
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="bobot" className="flex flex-col gap-page-gap pt-4">
          <Card>
            <CardHeader><CardTitle>What autopilot depends on</CardTitle><CardDescription>When one of these is not right, Bobot cannot go on by itself, and it is also listed under Waiting for you.</CardDescription></CardHeader>
            <CardContent>
              <ul className="flex flex-col gap-2.5 text-sm">
                {home?.health.map((h) => (
                  <li key={h.name} className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="w-28 shrink-0 text-muted-foreground">{h.name}</span>
                    <Badge variant={STATE[h.state]} dot>{h.state === "good" ? "Good" : h.state === "bad" ? "Not working" : h.state === "warn" ? "Look at this" : "Not set up"}</Badge>
                    <span className="min-w-0 flex-1">{h.href ? <a className="hover:underline" href={h.href}>{h.text}</a> : h.text}{h.at ? <span className="text-muted-foreground"> · {ago(h.at)}</span> : null}
                      {h.fix && <span className="block text-muted-foreground">Run this in a terminal: <code className="text-foreground">{h.fix}</code></span>}</span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
          <StatStrip>
            <StatCell label="Teams replies waiting" value={waiting} tone="warn" onClick={() => { location.hash = "#/replies"; }} hint="Look at them" />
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
        </TabsContent>
      </Tabs>
    </>
  );
}
