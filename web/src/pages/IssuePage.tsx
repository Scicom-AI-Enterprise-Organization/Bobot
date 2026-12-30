import {
  Badge, Button, Card, CardContent, CardHeader, CardTitle, ChartCard, ChartLegend, Checkbox, EmptyState, PageHeader, Pagination, SegmentedControl, Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
  Tabs, TabsContent, TabsCount, TabsList, TabsTrigger,
} from "@aies-application/scicom-design-system/components";
import { ArrowLeft, Check, ExternalLink, Hand, Minus } from "lucide-react";
import { useState } from "react";
import { act, ago, api, useApi, useSubTab, type Work } from "../api";
import type { PageProps } from "../App";
import { HandoverSheet, State } from "./AgentsPage";
import { type Answer, AnswerCard, Correct, WAITS } from "./JiraReplies";
import { plainText, RichText } from "./RichText";
import { type Clip, Sounds } from "./Sound";
import { Talk } from "./Talk";
import { type Branch, type Issue, type ReplyNow, StepLine, type Verdict } from "./Steps";
import { clock, Lanes, type Line, LOOK, spent, workLine } from "./WorkChart";

type Event = { ts: number; kind: string; who: string; text: string; task: number | null; link?: string };
type Full = { key: string; title: string; status: string; type: string; priority: string; assignee: string; project: string; url: string; mine: boolean; closed: boolean; updated: number; raised: number | null; about: string;
  comments: { who: string; at: string; text: string }[]; agent: { task: number | null; session: string; status: string; note: string; why: string; there: string; ask: string } | null; reply: ReplyNow; work: Work[]; answer: Answer | null; events: Event[]; connected: boolean; move_live: string; check: (Verdict & { ts: number }) | null; read: { at: number | null; why: string | null } };
const when = (t: number) => new Date(t * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const DAY = 86400;

/** One issue. How far it is and what waits for the person are on the first screen; the code, the history, Jira's own text and the sound are tabs. */
export function IssuePage({ id, overview, refresh }: { id: string } & PageProps) {
  const { data: i, error, reload } = useApi<Full>(`/jira/issue/${id}`, 6000);
  const [give, setGive] = useState(false);
  const [tab, setTab] = useSubTab(["now", "code", "history", "jira", "sound"]);
  const { data: code } = useApi<Branch[]>(`/jira/issue/${id}/code`, 15000);
  const { data: clips } = useApi<Clip[]>(`/jira/issue/${id}/sounds`, 60000);
  const back = <a className="inline-flex items-center gap-1 self-start text-sm text-primary-text hover:underline" href="#/jira"><ArrowLeft className="size-4" />All issues</a>;
  if (!i) return <>{back}{error ? <EmptyState title="This issue is not here" action={<Button size="sm" asChild><a href="#/jira">See your issues</a></Button>}>{error}</EmptyState> : <p className="text-sm text-muted-foreground" role="status">Opening {id}…</p>}</>;
  const changed = () => { void reload(); void refresh(); };
  const waits = i.answer && WAITS.includes(i.answer.status);
  const posted = i.answer?.status === "posted" && i.answer.posted.includes("focusedCommentId"), alone = !i.agent?.task && !i.closed;
  const side = posted || alone || waits;
  return (
    <>
      {back}
      <PageHeader title={i.title.slice(i.key.length + 1)} description={[i.key, i.type, i.priority && `${i.priority} priority`, i.project, `assigned to ${i.assignee || "nobody"}`].filter(Boolean).join(" · ")}
        actions={<><Button variant="outline" asChild><a href={i.url} target="_blank" rel="noreferrer">Open in Jira<ExternalLink /></a></Button><Button variant="outline" onClick={() => setGive(true)}>Hand over</Button></>} />
      <Steps i={i} code={code ?? []} changed={changed} />
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="now">Now {waits && <TabsCount>1</TabsCount>}</TabsTrigger>
          <TabsTrigger value="code">Code and deployment</TabsTrigger>
          <TabsTrigger value="history">History <TabsCount>{i.events.length}</TabsCount></TabsTrigger>
          <TabsTrigger value="jira">What Jira says {i.comments.length > 0 && <TabsCount>{i.comments.length}</TabsCount>}</TabsTrigger>
          {!!clips?.length && <TabsTrigger value="sound">Listen <TabsCount>{clips.length}</TabsCount></TabsTrigger>}
        </TabsList>
        <TabsContent value="now" className={`grid items-start gap-page-gap pt-4 ${side ? "xl:grid-cols-2" : ""}`}>
      <Talk id={i.key} changed={changed} agent={i.agent?.task ? { task: i.agent.task, session: i.agent.session, status: i.agent.status, there: !!i.agent.there, ask: i.agent.ask } : undefined} url={i.url} other={() => setGive(true)} />
      {side && <div className="flex flex-col gap-page-gap">
      {posted && <div className="flex flex-col gap-2 border border-border bg-card p-4 text-sm">
        <div className="flex flex-wrap items-center gap-3"><span className="font-medium">Your reply in Jira</span><SeeIt url={i.answer!.posted} /><span className="ml-auto"><Correct id={i.key} changed={changed} /></span></div>
        <div className="min-w-0 break-words text-text-2"><RichText text={i.answer?.text ?? ""} /></div></div>}
      {alone && <div className="flex flex-wrap items-center gap-3 border border-border bg-card p-4 text-sm"><span className="min-w-0 flex-1">{i.agent?.why || "No agent has this issue yet."}</span><Button onClick={() => setGive(true)}>Give it to an agent</Button></div>}
      {waits && <AnswerCard a={i.answer!} connected={i.connected} busy={!!overview?.active.includes("answers")} changed={changed} title="The reply that waits for you" />}
      {waits && !i.connected && <p className="text-sm text-muted-foreground">To post from here, <a className="text-primary-text hover:underline" href="#/jira/connect">connect Jira once</a>.</p>}
      </div>}
        </TabsContent>
        <TabsContent value="code" className="pt-4"><Code data={code} /></TabsContent>
        <TabsContent value="history" className="flex flex-col gap-page-gap pt-4">
      <Chart i={i} />
        <Card>
          <CardHeader><CardTitle>What happened</CardTitle></CardHeader>
          <CardContent><HappenedList events={i.events} posted={i.answer?.posted || i.url} /></CardContent>
        </Card>
        </TabsContent>
        <TabsContent value="jira" className="pt-4">
        <Card>
          <CardHeader><CardTitle>What Jira says</CardTitle><p className="text-xs text-muted-foreground">{i.read.why ? `Could not read Jira: ${i.read.why}` : i.read.at ? `Read from Jira ${ago(i.read.at)}` : i.connected ? "Reading Jira…" : "Jira is not connected"}</p></CardHeader>
          <CardContent className="flex flex-col gap-4 text-sm">
            <div className="break-words"><RichText text={i.about || "No description."} /></div>
            {i.comments.length > 0 && (
              <details open><summary className="cursor-pointer font-medium">{i.comments.length === 1 ? "1 comment" : `${i.comments.length} comments`}</summary>
                <ol className="mt-3 flex flex-col gap-3">{i.comments.map((c, n) => (
                  <li key={n} className="border-l-2 border-border pl-4"><span className="font-medium">{c.who}</span> {c.at && <span className="text-xs text-muted-foreground">{when(new Date(c.at.replace(/([+-]\d\d)(\d\d)$/, "$1:$2")).getTime() / 1000)}</span>}
                    <div className="break-words text-text-2"><RichText text={c.text} /></div></li>))}</ol></details>
            )}
          </CardContent>
        </Card>
        </TabsContent>
        <TabsContent value="sound" className="pt-4"><Sounds clips={clips ?? []} /></TabsContent>
      </Tabs>
      {give && <HandoverSheet onClose={() => setGive(false)} title={i.title} note={`Jira issue ${i.key}: ${i.url}`} />}
    </>
  );
}

type Step = { name: string; look: "done" | "now" | "you" | "later" | "skip"; text: string; link?: string };
const SeeIt = ({ url }: { url: string }) => <a className="inline-flex items-center gap-1 text-primary-text hover:underline" href={url} target="_blank" rel="noreferrer">{url.includes("atlassian.net") ? "See it in Jira" : "See it"}<ExternalLink className="size-3" /></a>;
function steps(i: Full): Step[] {
  const a = i.agent?.status ?? "", r = i.answer?.status ?? "", w = i.work, last = w[w.length - 1];
  const working = a === "todo" || a === "doing", stuck = a === "blocked" || a === "person", written = !!i.answer?.text && r !== "none";
  const at = i.answer?.updated ?? 0, now = i.reply;
  const written_ = (look: Step["look"]): Step => ({ name: "Reply written", look, text: look === "done" ? when(at) : "Not yet" });
  const reply: Step[] = now.kind === "posted" ? [written_("done"), { name: "Reply posted", look: "done", text: when(at), link: now.url }]
    : now.kind === "waits" ? [written_("done"), { name: "Reply posted", look: "you", text: "Waits for your click" }]
    : now.kind === "asked" ? [{ name: `${now.who || "Someone"} asked you`, look: "you", text: "No reply is written yet" }, { name: "Reply posted", look: "later", text: "Not yet" }]
    : now.kind === "own" ? [{ name: "You commented in Jira", look: "done", text: `${when(now.at!)}${r === "none" && at > now.at! ? ". Bobot has nothing new to add" : ""}`, link: now.url }]
    : now.kind === "aside" ? [written_("done"), { name: "Reply posted", look: "skip", text: "You put it aside" }]
    : now.kind === "none" ? [{ name: "No reply needed", look: "skip", text: `Bobot found nothing new to tell, ${when(at)}` }]
    : [written_("later"), { name: "Reply posted", look: "later", text: "Not yet" }];
  const total = w.reduce((n, x) => n + (x.started ? (x.ended ?? Date.now() / 1000) - x.started : 0), 0);
  return [
    { name: "Raised", look: "done", text: i.raised ? when(i.raised) : "Date not known" },
    w.length ? { name: "Given to an agent", look: "done", text: `${[...new Set(w.map((x) => x.session))].join(", ")}, ${when(w[0].given)}` } : { name: "Given to an agent", look: stuck ? "you" : written ? "skip" : "later", text: stuck ? i.agent!.why || "Needs you" : written ? "Not needed so far" : "Not yet" },
    working ? { name: "Agent works on it", look: "now", text: last?.started ? `${spent(total)} so far` : "Not started yet" }
      : stuck && w.length ? { name: "Agent waits for you", look: "you", text: i.agent?.ask ? `It asks: ${i.agent.ask}` : "It needs your answer" }
      : { name: "Work finished", look: a === "done" ? "done" : written ? "skip" : "later", text: a === "done" ? `After ${spent(total)}` : written ? "No agent work" : "Not yet" },
    ...reply,
  ];
}
const DOT = { done: "border-good-fill bg-good-fill text-white", now: "border-primary bg-primary text-white", you: "border-warn-fill bg-warn-fill text-white", later: "border-border bg-card", skip: "border-border bg-muted text-muted-foreground" };
const SAID = { done: "done", now: "now", you: "needs you", later: "not yet", skip: "not needed" };

/** Move the issue to another status in Jira: the ones Jira offers from where it is. */
function Move({ id, status, auto, changed }: { id: string; status: string; auto: string; changed: () => void }) {
  const { data, reload } = useApi<{ id: string; name: string; to: string; kind: string; via: string }[]>(`/jira/issue/${id}/moves`);
  const { data: code } = useApi<Branch[]>(`/jira/issue/${id}/code`);
  const [pick, setPick] = useState("");
  const [always, setAlways] = useState(false);
  const [busy, setBusy] = useState(false);
  const offered = (data ?? []).filter((t, n, all) => t.to !== status && all.findIndex((x) => x.to === t.to) === n);
  const chosen = offered.find((t) => t.to === pick), live = !!code?.some((b) => b.live?.has);
  if (!offered.length) return null;
  const move = async () => {
    setBusy(true);
    if (chosen && await act(api(`/jira/issue/${id}/move`, "POST", { to: chosen.to, via: chosen.via, always }))) { setPick(""); setAlways(false); changed(); void reload(); }
    setBusy(false);
  };
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
      <Select value={pick} onValueChange={setPick}>
        <SelectTrigger className="w-64" aria-label="Move it in Jira to"><SelectValue placeholder="Move it in Jira to…" /></SelectTrigger>
        <SelectContent>{offered.map((t) => <SelectItem key={t.to} value={t.to}>{t.to}{t.via && `, through ${t.via}`}</SelectItem>)}</SelectContent>
      </Select>
      {chosen && <Button size="sm" disabled={busy} onClick={move}>{busy ? "Moving…" : `Move to ${chosen.to}`}</Button>}
      {chosen && live && chosen.to !== auto && <label className="flex items-center gap-2"><Checkbox checked={always} onCheckedChange={(c) => setAlways(c === true)} />From now on, do this by itself once a fix is live and your reply is posted</label>}
      {!chosen && auto && <span className="text-muted-foreground">Goes to {auto} by itself once the fix is live and your reply is posted.</span>}
    </div>
  );
}

function Steps({ i, code, changed }: { i: Full; code: Branch[]; changed: () => void }) {
  const all = steps(i);
  const line = { ...i, id: 0, code, answer: i.answer && { status: i.answer.status, stands: i.answer.stands, url: i.answer.posted } } as unknown as Issue;
  return (
    <Card>
      <CardHeader><CardTitle className="flex flex-wrap items-center gap-2">How far it is <Badge dot>{i.status} in Jira</Badge></CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ol className="grid gap-4 sm:auto-cols-fr sm:grid-flow-col sm:gap-0">
          {all.map((s, n) => (
            <li key={s.name} className="relative flex gap-3 pr-4 sm:flex-col sm:gap-2">
              {n < all.length - 1 && <span aria-hidden className={`absolute top-3 right-0 left-6 hidden h-0.5 sm:block ${all[n + 1].look === "later" ? "bg-border" : "bg-good-fill"}`} />}
              <span aria-hidden className={`relative grid size-6 shrink-0 place-items-center rounded-full border-2 ${DOT[s.look]}`}>
                {s.look === "done" ? <Check className="size-3.5" /> : s.look === "you" ? <Hand className="size-3.5" /> : s.look === "skip" ? <Minus className="size-3.5" /> : s.look === "now" ? <span className="size-2 animate-pulse rounded-full bg-white" /> : null}
              </span>
              <span className="min-w-0 text-sm"><span className={`block ${s.look === "later" || s.look === "skip" ? "text-muted-foreground" : "font-medium"}`}>{s.name}<span className="sr-only">: {SAID[s.look]}</span></span><span className="line-clamp-3 text-xs text-muted-foreground" title={s.text}>{s.text}</span>{s.link && <span className="block text-xs"><SeeIt url={s.link} /></span>}</span>
            </li>
          ))}
        </ol>
        {i.answer?.stands && <p className="border-l-2 border-primary pl-4 text-sm">{i.answer.stands}</p>}
        <StepLine i={line} />
        {i.connected && !i.closed && <Move id={i.key} status={i.status} auto={i.move_live} changed={changed} />}
        {i.check && i.agent && <p className="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
          <Badge variant={i.check.complete ? "good" : "warn"} dot>{i.check.complete ? "Checked by Bobot" : "Not complete"}</Badge>
          <span className="min-w-0 flex-1">{i.check.complete ? `Bobot read the result of ${i.agent.session} against your rules ${ago(i.check.ts)}: it is complete.` : `${i.check.missing} ${i.check.rounds ? `Bobot sent it back to ${i.agent.session}${i.check.rounds > 1 ? " twice" : ""}.` : ""}`}
            {i.check.person && <span className="block font-medium">For you: {i.check.person}</span>}</span></p>}
      </CardContent>
    </Card>
  );
}

function Chart({ i }: { i: Full }) {
  const now = Date.now() / 1000, given = i.work.length ? Math.min(...i.work.map((w) => w.given)) : null;
  const [range, setRange] = useState("all");
  const dots = (kinds: string[], look: string) => i.events.filter((e) => kinds.includes(e.kind)).map((e) => ({ from: e.ts, to: e.ts, look, dot: true,
    tip: `${e.kind === "raised" ? "Raised" : e.kind === "closed" ? "Closed" : e.kind === "reply" ? "Reply written" : e.kind === "posted" ? "Reply posted" : e.who}, ${when(e.ts)}${e.kind === "comment" ? `: ${plainText(e.text).slice(0, 160)}` : ""}` }));
  const jira = dots(["raised", "comment", "closed"], "wait"), reply = dots(["reply", "posted"], "done"), n = i.events.filter((e) => e.kind === "comment").length;
  const rows: Line[] = [{ key: "jira", who: "In Jira", what: "Raised and commented", bars: jira, time: 0, side: n === 1 ? "1 comment" : `${n} comments` }, ...i.work.map((w) => workLine(w, now)),
    ...(reply.length ? [{ key: "reply", who: "Reply", what: i.answer?.status === "posted" ? "Posted" : "Written, not posted", bars: reply, time: 0, side: "" }] : [])];
  const from = range === "agents" && given ? given - 300 : Math.min(i.raised ?? now, given ?? now, now - 600);
  const looks = ["wait", "doing", "done", "blocked"].filter((k) => i.work.some((w) => workLine(w, now).bars.some((b) => b.look === k)));
  return (
    <ChartCard title="Timeline" description="Dots are moments, bars are the time an agent had it. Point at one to read more."
      legend={<div className="flex flex-wrap items-center gap-4">
        {given && now - from > 0 && <SegmentedControl size="sm" aria-label="From when" value={range} onValueChange={setRange} options={[{ value: "all", label: "Since it was raised" }, { value: "agents", label: "Since an agent has it" }]} />}
        {looks.length > 1 && <ChartLegend items={looks.map((k) => ({ label: LOOK[k].name, color: LOOK[k].color }))} />}</div>}
      chart={<Lanes rows={rows.map((l) => ({ ...l, bars: l.bars.filter((b) => b.to >= from) }))} first={from} now={now} />}
      table={{ columns: ["When", "What", "Who"], rows: i.events.map((e) => [clock(e.ts, now - e.ts > DAY), TITLE[e.kind] ?? e.kind, e.who]) }} />
  );
}

const TITLE: Record<string, string> = { raised: "Raised in Jira", comment: "Comment", given: "Given to an agent", started: "Agent started", stuck: "Agent waits for you", finished: "Agent finished", note: "Agent wrote", you: "You wrote", reply: "Reply written", posted: "Reply posted", closed: "Closed in Jira",
  pull: "Pull request opened", merged: "Pull request merged", ready: "Pull request is ready for review", passed: "Checks passed", failed: "Checks failed", conflict: "Pull request conflicts", live: "Went live in production",
  moved: "Status changed in Jira", "auto-posted": "Bobot posted your reply by itself", news: "Bobot told the agent what changed", "sent-back": "Bobot sent it back to the agent", nudged: "Bobot reminded the agent", checked: "Bobot checked the result" };
const COLOR: Record<string, string> = { finished: "bg-good-fill", posted: "bg-good-fill", closed: "bg-good-fill", stuck: "bg-warn-fill", started: "bg-primary", given: "bg-primary", note: "bg-primary", you: "bg-primary", reply: "bg-warn-fill",
  pull: "bg-primary", ready: "bg-primary", merged: "bg-good-fill", passed: "bg-good-fill", live: "bg-good-fill", checked: "bg-good-fill", "auto-posted": "bg-good-fill", failed: "bg-bad-fill", conflict: "bg-bad-fill", "sent-back": "bg-warn-fill", nudged: "bg-warn-fill" };

const To = ({ href, children }: { href: string; children: React.ReactNode }) => <a className="inline-flex max-w-full items-center gap-1 break-all text-primary-text hover:underline" href={href} target="_blank" rel="noreferrer">{children}<ExternalLink className="size-3 shrink-0" /></a>;

/** The proof: the branch, its pull request, and what production runs, looked up now. */
function Code({ data }: { data: Branch[] | null }) {
  if (!data?.length) return <p className="text-sm text-muted-foreground">{data ? "No branch has been pushed for this issue yet." : "Looking up the code…"}</p>;
  return (
    <Card>
      <CardHeader><CardTitle>Code and deployment</CardTitle></CardHeader>
      <CardContent className="flex flex-col gap-6">
        {data.map((b) => (
          <dl key={b.repo + b.branch} className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[8rem_minmax(0,1fr)]">
            <dt className="text-muted-foreground">Branch</dt>
            <dd className="flex flex-wrap items-center gap-x-3 gap-y-1"><To href={b.url}>{b.branch}</To><span className="text-muted-foreground">in {b.repo.split("/")[1]}, newest commit</span><To href={b.commit_url}>{b.commit}</To></dd>
            <dt className="text-muted-foreground">Pull request</dt>
            <dd className="flex flex-col gap-1">
              {b.pulls === null ? <span>GitHub did not answer, so Bobot does not know.</span> : b.pulls.length === 0
                ? <span className="flex flex-wrap items-center gap-x-3 gap-y-1"><Badge>None</Badge><To href={b.open_url}>Open one on GitHub</To></span>
                : b.pulls.map((p) => <span key={p.number} className="flex flex-wrap items-center gap-x-3 gap-y-1"><To href={p.url}>#{p.number}</To><Badge variant={p.state === "MERGED" ? "good" : p.state === "CLOSED" ? "default" : "info"} dot>{p.state === "MERGED" ? "Merged" : p.state === "CLOSED" ? "Closed" : p.isDraft ? "Draft" : "Open"}</Badge><span className="text-muted-foreground">into {p.baseRefName}</span>
                  {p.state === "OPEN" && p.conflict && <Badge variant="bad" dot>Conflicts with {p.baseRefName}</Badge>}</span>)}
              {b.also.length > 0 && <span className="flex flex-wrap gap-x-3 text-muted-foreground">Also in {b.also.map((o) => <To key={o.name} href={o.url}>{o.name}</To>)}</span>}
            </dd>
            {b.pulls?.some((p) => p.state === "OPEN") && <><dt className="text-muted-foreground">Checks</dt>
            <dd className="flex flex-col gap-1">{b.pulls.filter((p) => p.state === "OPEN").map((p) => (
              <span key={p.number} className="flex flex-wrap items-center gap-x-3 gap-y-1">
                {p.checks === "none" ? <><Badge>{p.conflict ? "Not started" : "None"}</Badge><span className="text-muted-foreground">{p.conflict ? "They do not start while it conflicts." : "No checks ran on it."}</span></>
                  : <><Badge variant={p.checks === "passed" ? "good" : p.checks === "failed" ? "bad" : "info"} dot>{p.checks === "passed" ? "Passed" : p.checks === "failed" ? "Failed" : "Running"}</Badge>{p.failed.length > 0 && <span>{p.failed.join(", ")}</span>}<To href={`${p.url}/checks`}>See them</To></>}
              </span>))}</dd></>}
            <dt className="text-muted-foreground">Production</dt>
            <dd className="flex flex-col gap-1">
              {!b.live ? <span className="text-muted-foreground">Bobot has no way to check this one.</span> : !b.live.commit ? <span>Production did not answer{b.live.why ? `: ${b.live.why}` : ""}. Bobot does not know.</span> : <>
                <span className="flex flex-wrap items-center gap-x-3 gap-y-1"><Badge variant={b.live.has ? "good" : b.live.has === false ? "warn" : "default"} dot>{b.live.has ? "Live" : b.live.has === false ? "Not live" : "Not known"}</Badge><span>runs</span><To href={b.live.url}>{b.live.commit.slice(0, 7)}</To>{b.live.has === false && <span>without this fix</span>}</span>
                {b.live.by && <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">Put live {when(b.live.by.at)} by <To href={b.live.by.url}>{b.live.by.repo.split("/")[1]} {b.live.by.commit}</To></span>}
              </>}
              {b.live && <details className="text-xs text-muted-foreground"><summary className="cursor-pointer">How this was checked, {ago(b.live.checked)}</summary><p className="mt-1">Bobot asked the running service which version it is:</p><code className="mt-1 block break-all">{b.live.command}</code></details>}
            </dd>
          </dl>
        ))}
      </CardContent>
    </Card>
  );
}

const PAGE = 8;

/** What happened, newest first, a page at a time. */
function HappenedList({ events, posted }: { events: Event[]; posted: string }) {
  const [page, setPage] = useState(1);
  const all = [...events].reverse(), at = Math.min(page, Math.max(1, Math.ceil(all.length / PAGE))), shown = all.slice((at - 1) * PAGE, at * PAGE);
  return (
    <div className="flex flex-col gap-2">
      <ol className="flex flex-col">{shown.map((e, n) => <Happened key={`${e.ts}${e.kind}${at}-${n}`} link={e.kind === "posted" ? posted : e.link || undefined} e={e} last={n === shown.length - 1} />)}</ol>
      {all.length > PAGE && <Pagination page={at} pageSize={PAGE} total={all.length} onPageChange={setPage} />}
    </div>
  );
}

function Happened({ e, last, link }: { e: Event; last: boolean; link?: string }) {
  const [all, setAll] = useState(false);
  const title = e.kind === "comment" ? `${e.who} commented` : e.kind === "changed" ? `${e.who} changed the issue` : e.kind === "given" ? `Given to ${e.who}` : ["started", "stuck", "finished", "note"].includes(e.kind) ? `${e.who} ${{ started: "started", stuck: "stopped and asks you", finished: "finished", note: "wrote" }[e.kind]}` : TITLE[e.kind];
  return (
    <li className="relative flex gap-3 pb-5 text-sm">
      {!last && <span aria-hidden className="absolute top-3 bottom-0 left-[4.5px] w-px bg-border" />}
      <span aria-hidden className={`relative mt-1.5 size-2.5 shrink-0 rounded-full ${COLOR[e.kind] ?? "bg-muted-foreground"}`} />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2"><span className="font-medium">{title}</span><span className="text-xs text-muted-foreground" title={when(e.ts)}>{Date.now() / 1000 - e.ts < DAY ? ago(e.ts) : when(e.ts)}</span>
          {e.task && <a className="text-xs text-primary-text hover:underline" href={`#/agents/${e.task}`}>card #{e.task}</a>}{link && <span className="text-xs"><SeeIt url={link} /></span>}</div>
        {e.text && <div className={`mt-0.5 break-words text-text-2 ${all ? "" : "line-clamp-2"}`}>{all ? <RichText text={e.text} /> : plainText(e.text)}</div>}
        {e.text.length > 180 && <button type="button" className="cursor-pointer text-primary-text hover:underline" onClick={() => setAll(!all)}>{all ? "Show less" : "Show all"}</button>}
      </div>
    </li>
  );
}
