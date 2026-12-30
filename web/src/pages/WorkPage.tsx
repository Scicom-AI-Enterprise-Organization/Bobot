import { Alert, AlertDescription, Badge, Button, EmptyState, PageHeader } from "@aies-application/scicom-design-system/components";
import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { act, type Agent, ago, api, useApi, type Work } from "../api";
import { HandoverSheet, State } from "./AgentsPage";
import { Commands, type Offer, type Ran } from "./Commands";
import { RichText } from "./RichText";
import { SayBox } from "./SayBox";
import { type Clip, Player, Sounds } from "./Sound";
import { spent, worked } from "./WorkChart";

type News = { ts: number; who: string; status: string; text: string };
type Full = Work & { asked: string; chat: string; news: News[]; agent: Agent | null; talk: { ts: number; me: boolean; text: string }[]; commands: Offer[]; ran: Ran[]; sounds: Clip[]; issues: { key: string; title: string; url: string }[] };
const when = (t: number) => new Date(t * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const DID: Record<string, string> = { doing: "started", done: "finished", blocked: "is stuck and needs you" };

/** One piece of work: how it stands, everything said about it, and a box to write to the agent. */
export function WorkPage({ task }: { task: string }) {
  const { data: w, error, reload } = useApi<Full>(`/agents/work/${task}`, 5000);
  const [other, setOther] = useState(false);
  const back = <a className="inline-flex items-center gap-1 text-sm text-primary-text hover:underline" href="#/agents"><ArrowLeft className="size-4" />All work</a>;
  if (!w) return <>{back}{error ? <EmptyState title="This work is not here">{error}</EmptyState> : <p className="text-sm text-muted-foreground" role="status">Asking the agent how it goes…</p>}</>;
  // The card, and the agent's own window: the same news is often in both, so the note is folded when the agent wrote to the person right after it
  const said = [
    ...w.news.map((n) => ({ mine: n.who === "you", ts: n.ts, text: n.text, fold: n.who !== "you" && w.talk.some((t) => !t.me && t.ts >= n.ts && t.ts - n.ts < 180),
      who: n.who === "you" ? (n.status === "done" ? "You marked it as finished" : "You") : n.who === "bobot" ? "Bobot, by itself, wrote" : `${n.who} ${n.text && n.status === "doing" ? "wrote" : DID[n.status] ?? "wrote"}` })),
    ...w.talk.map((t) => ({ mine: t.me, ts: t.ts, text: t.text, fold: false, who: t.me ? `You, in ${w.session}'s own window` : `${w.session}, in its own window` })),
  ].sort((a, b) => a.ts - b.ts);
  // A player right under the line that names the file, the first time each is named in a message
  const players = (line: string) => { const here = w.sounds.filter((c) => c.said && line.includes(c.said)); return here.length ? <div className="my-1 border border-border bg-card px-3">{here.map((c) => <Player key={c.id} task={w.task} clip={c} />)}</div> : null; };
  const told = w.status === "todo" && w.news[w.news.length - 1]?.who === "you";
  return (
    <>
      {back}
      <PageHeader title={w.title} description={`Card #${w.task}, with ${w.session || "nobody"}. Given ${ago(w.given)}${w.started ? `, worked ${spent(worked(w) ?? 0)}` : ", not started"}.`}
        actions={w.status !== "done" && <Button variant="outline" onClick={async () => { await act(api(`/agents/work/${task}/close`, "POST")); void reload(); }}>Mark as finished</Button>} />
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {told ? <Badge variant="info" dot>Your message is with {w.session}</Badge> : <State s={w.status} />}
        <span className="text-muted-foreground">{!w.agent ? `${w.session || "The agent"} is not running now` : w.agent.status === "busy" ? `${w.session} is working now` : `${w.session} is idle now`}</span>
      </div>
      {w.issues.length > 0 && (
        <Alert><AlertDescription>
          Nothing is posted in Jira by itself. <a className="text-primary-text hover:underline" href="#/jira/replies">See the replies that wait for you</a>
          <ul className="mt-1">{w.issues.map((i) => <li key={i.key}><a className="inline-flex items-center gap-1 text-primary-text hover:underline" href={`#/jira/${i.key}`}>{i.title}</a></li>)}</ul>
        </AlertDescription></Alert>
      )}
      <Sounds clips={w.sounds} task={w.task} who={w.session} />
      <ol className="flex flex-col gap-3">
        <Said who="Asked" ts={w.given} text={w.asked || w.title} fold />
        {said.map((s) => <Said key={`${s.ts}${s.who}`} {...s} after={s.mine ? undefined : players} />)}
      </ol>
      <Commands task={w.task} who={w.session || "The agent"} offers={w.commands} ran={w.ran} changed={reload} />
      <SayBox task={w.task} who={w.session} there={!!w.agent} sent={reload} other={() => setOther(true)}
        hint={w.status === "blocked" ? "Give what it needs, or tell it what to do instead" : "Ask how it goes, or change what it should do"} />
      {other && <HandoverSheet title={w.title} note={`${w.asked}\n\nWhat was found so far, on card #${w.task}:\n${w.note}`.trim()} onClose={() => setOther(false)} />}
    </>
  );
}

function Said({ who, ts, text, mine, fold, after }: { who: string; ts: number; text: string; mine?: boolean; fold?: boolean; after?: (line: string) => React.ReactNode }) {
  const [all, setAll] = useState(!fold);
  return (
    <li className={`border-l-2 py-1 pl-4 ${mine ? "border-primary" : "border-border"}`}>
      <div className="text-sm"><span className="font-medium">{who}</span> <span className="text-xs text-muted-foreground">{when(ts)}</span></div>
      {text && <div className={`mt-1 text-sm break-words text-text-2 ${all ? "" : "max-h-16 overflow-hidden"}`}><RichText text={text} after={all ? after : undefined} /></div>}
      {fold && text.length > 240 && <button type="button" className="text-sm text-primary-text hover:underline" onClick={() => setAll(!all)}>{all ? "Show less" : "Show all"}</button>}
    </li>
  );
}
