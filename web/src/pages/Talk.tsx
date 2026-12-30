import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Checkbox, Input, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea } from "@aies-application/scicom-design-system/components";
import { Lightbulb } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { act, ago, api, useApi, useUnsent } from "../api";
import { RichText } from "./RichText";

type Plan = { ready: boolean; title: string; brief: string; session: string; folder: string; name: string; why: string };
type Message = { id: number; ts: number; who: "you" | "bobot"; text: string; plan: Plan | null; task: number | null; told: string };
type Has = { task: number; session: string; status: string; there: boolean; ask?: string };
type Chat = { messages: Message[]; busy: boolean; agents: { name: string; status: string; folder: string }[]; free: Record<string, boolean> };
const NEW = "a new agent", LAST = 2;
const STARTS = ["What is still open on this issue?", "I have an idea to build. Help me shape it into work for an agent.", "Which agent should take this, or does it need a new one?"];

/** Talk an issue through with Bobot. What is meant for the agent that has the issue, Bobot passes on. When a new idea is clear, Bobot writes the work down, and the person's click starts it. */
export function Talk({ id, changed, agent, url, other }: { id: string; changed: () => void; agent?: Has; url?: string; other?: () => void }) {
  const { data, reload } = useApi<Chat>(`/jira/issue/${id}/chat`, 4000);
  const [text, setText] = useUnsent(`talk-${id}`);
  const [busy, setBusy] = useState(false);
  const [whole, setWhole] = useState(false);
  const send = async (words = text) => {
    setBusy(true);
    if (await act(api(`/jira/issue/${id}/chat`, "POST", { text: words }))) { setText(""); await reload(); }
    setBusy(false);
  };
  const all = data?.messages ?? [], last = all[all.length - 1], thinking = !!data?.busy && last?.who === "you";
  const who = agent?.session || "the agent", told = all.filter((m) => m.told).length;
  const was = useRef<number | null>(null);
  useEffect(() => { // the agent got something: the page shows that it works again
    if (!data) return;
    if (was.current !== null && told > was.current) changed();
    was.current = told;
  }, [data, told]); // eslint-disable-line react-hooks/exhaustive-deps
  const ready: [string, string][] = agent?.there ? [["Fix what is left", `Tell ${who} to go on with ${id}: find out what in this issue is still not fixed, fix it on the same branch, test it and push it, and say in the card what is fixed now and what is not. ${url ?? ""}`.trim()],
    ["Find the cause", `Tell ${who} to find the cause of what is still open in ${id}, from the calls in the issue: what it checked, what the cause is, and how to fix it. ${url ?? ""}`.trim()], ["How far is it?", `Ask ${who} how far it is with ${id}, and what is still open.`]] : [];
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Lightbulb className="size-5" />{agent?.there ? `Tell Bobot, and it tells ${who}` : "Think it through with Bobot"}</CardTitle>
        <CardDescription>{agent?.there ? `Ask about this issue, or say what ${who} should do or know: Bobot passes it on at once, with your own words. ` : "Say your idea, or ask about this issue. "}When a new idea is clear, Bobot writes the work for an agent, and your click starts a new agent or hands it to one.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {agent && (agent.status === "blocked" || !agent.there) && <p className="flex flex-wrap items-center gap-x-3 gap-y-2 border border-border bg-muted p-3 text-sm" role="status">
          <span className="min-w-0 flex-1">{!agent.there ? `${who} has this issue but is not running now, so Bobot cannot pass anything on to it.` : <><span className="font-medium">{who} waits for your answer.</span> {agent.ask && <>It asks: {agent.ask} </>}Answer here and Bobot passes it on.</>}{" "}
            <a className="text-primary-text hover:underline" href={`#/agents/${agent.task}`}>See what it wrote, card #{agent.task}</a></span>
          {!agent.there && other && <Button size="sm" variant="outline" onClick={other}>Give it to another agent</Button>}</p>}
        {all.length > 0 && <ol className="flex flex-col gap-3" aria-live="polite">
          {all.length > LAST && <li><button type="button" className="cursor-pointer text-sm text-primary-text hover:underline" onClick={() => setWhole(!whole)}>{whole ? "Show only the newest" : `Show ${all.length - LAST} earlier ${all.length - LAST === 1 ? "message" : "messages"}`}</button></li>}
          {(whole ? all : all.slice(-LAST)).map((m) => (
            <li key={m.id} className={`border-l-2 py-1 pl-4 text-sm ${m.who === "you" ? "border-primary" : "border-border"}`}>
              <div><span className="font-medium">{m.who === "you" ? "You" : "Bobot"}</span> <span className="text-xs text-muted-foreground">{ago(m.ts)}</span></div>
              <div className="mt-1 break-words text-text-2">{m.who === "you" ? <span className="whitespace-pre-wrap">{m.text}</span> : <RichText text={m.text} />}
                {m.told && <details className="mt-2 border border-border bg-muted p-3"><summary className="cursor-pointer font-medium text-foreground">Passed on to {m.task === agent?.task ? who : "the agent"}</summary><p className="mt-2 whitespace-pre-wrap">{m.told}</p></details>}
                {m.task && <a className="mt-1 block text-primary-text hover:underline" href={`#/agents/${m.task}`}>{m.told ? "See its answer" : "See the work"}, card #{m.task}</a>}</div>
              {m.plan && m.id === last?.id && data && <Start key={m.id} id={id} plan={m.plan} chat={data} done={() => { void reload(); changed(); }} />}
              {m.plan && m.id !== last?.id && <p className="mt-1 text-xs text-muted-foreground">Bobot wrote the work down here: {m.plan.title}</p>}
            </li>
          ))}
          {thinking && <li className="border-l-2 border-border py-1 pl-4 text-sm" role="status"><Badge variant="info" dot>Bobot is thinking</Badge> <span className="text-muted-foreground">It reads the issue and looks things up. This takes up to a minute.</span></li>}
        </ol>}
        <div className="flex flex-col gap-2">
          <Label htmlFor="talk">{all.length ? "Answer Bobot" : "Your idea or question"}</Label>
          {ready.length > 0 ? <div className="flex flex-wrap gap-2">{ready.map(([label, words]) => <Button key={label} size="xs" variant="outline" disabled={busy} onClick={() => setText(words)}>{label}</Button>)}</div>
            : !all.length && <div className="flex flex-wrap gap-2">{STARTS.map((s) => <Button key={s} size="xs" variant="outline" disabled={busy} onClick={() => setText(s)}>{s}</Button>)}</div>}
          <Textarea id="talk" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder={agent?.there ? (agent.status === "blocked" ? `Give what ${who} needs, or say what it should do instead` : `For example: tell ${who} to also test the long numbers. Or ask Bobot what is still open`) : "For example: I want a small tool that plays every sample of this ticket through the live voice and lists the ones that sound wrong"}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (text.trim() && !busy && !thinking) void send(); } }} />
          <div className="flex flex-wrap items-center gap-2">
            <Button disabled={!text.trim() || busy || thinking} onClick={() => send()}>Send to Bobot</Button>
            {all.length > 0 && <Button variant="ghost" disabled={busy || thinking} onClick={async () => { await act(api(`/jira/issue/${id}/chat/clear`, "POST")); void reload(); }}>Start over</Button>}
            <span className="text-xs text-muted-foreground">Enter sends, Shift+Enter makes a new line. {agent?.there ? `Bobot runs nothing itself. ${who} takes what is passed on as your word, and it can run commands.` : "Bobot only talks here: it runs nothing."}</span>
          </div>
        </div>
      </CardContent>
    </Card>
  );
}

/** The work Bobot wrote down. The person changes what they like, chooses who gets it, and starts it. */
function Start({ id, plan, chat, done }: { id: string; plan: Plan; chat: Chat; done: () => void }) {
  const [title, setTitle] = useState(plan.title);
  const [brief, setBrief] = useState(plan.brief);
  const [who, setWho] = useState(chat.agents.some((a) => a.name === plan.session) ? plan.session : NEW);
  const [kind, setKind] = useState("claude");
  const [folder, setFolder] = useState(plan.folder);
  const [name, setName] = useState(plan.name);
  const [free, setFree] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const fresh = who === NEW, alone = free ?? !!chat.free[kind];
  const start = async () => {
    setBusy(true);
    if (await act(api(`/jira/issue/${id}/chat/start`, "POST", fresh ? { title, brief, folder, name, agent: kind, free: alone } : { title, brief, session: who }))) done();
    setBusy(false);
  };
  return (
    <div className="mt-3 flex flex-col gap-3 border border-border bg-card p-4">
      <div><h3 className="font-semibold text-foreground">The work, ready to start</h3>{plan.why && <p className="text-text-2">{plan.why}</p>}</div>
      <div className="flex flex-col gap-1.5"><Label htmlFor={`title-${id}`}>Title</Label><Input id={`title-${id}`} value={title} onChange={(e) => setTitle(e.target.value)} /></div>
      <div className="flex flex-col gap-1.5"><Label htmlFor={`brief-${id}`}>What the agent is told</Label><Textarea id={`brief-${id}`} rows={9} value={brief} onChange={(e) => setBrief(e.target.value)} />
        <p className="text-xs text-muted-foreground">Your rules are added to it, and that it must not merge, deploy or comment in Jira unless a rule says so.</p></div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-col gap-1.5"><Label htmlFor={`who-${id}`}>Who does it</Label>
          <Select value={who} onValueChange={setWho}><SelectTrigger id={`who-${id}`} className="w-72"><SelectValue /></SelectTrigger>
            <SelectContent><SelectItem value={NEW}>A new agent</SelectItem>{chat.agents.map((a) => <SelectItem key={a.name} value={a.name}>{a.name} ({a.status === "idle" ? "idle" : "working"})</SelectItem>)}</SelectContent></Select></div>
        {fresh && <>
          <div className="flex flex-col gap-1.5"><Label htmlFor={`kind-${id}`}>Kind</Label>
            <Select value={kind} onValueChange={setKind}><SelectTrigger id={`kind-${id}`} className="w-40"><SelectValue /></SelectTrigger><SelectContent><SelectItem value="claude">Claude Code</SelectItem><SelectItem value="codex">Codex</SelectItem></SelectContent></Select></div>
          <div className="flex flex-col gap-1.5"><Label htmlFor={`name-${id}`}>Its name</Label><Input id={`name-${id}`} className="w-56" value={name} onChange={(e) => setName(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))} /></div>
          <div className="flex min-w-72 flex-1 flex-col gap-1.5"><Label htmlFor={`folder-${id}`}>Folder it starts in</Label><Input id={`folder-${id}`} value={folder} onChange={(e) => setFolder(e.target.value)} placeholder="~/Documents/…" /></div>
        </>}
      </div>
      {fresh && <label className="flex items-start gap-2"><Checkbox className="mt-0.5" checked={alone} onCheckedChange={(c) => setFree(c === true)} />
        <span>Let it run commands without asking you each time{chat.free[kind] ? ", as your newest agent of this kind does" : ""}. <span className="text-muted-foreground">Without this, it waits in its own window until you allow each command. A folder that is not there yet is made.</span></span></label>}
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={busy || !title.trim() || !brief.trim() || (fresh && (!folder.trim() || name.length < 3))} onClick={start}>{busy ? "Starting…" : fresh ? "Start a new agent on this" : `Hand over to ${who}`}</Button>
        <span className="text-xs text-muted-foreground">{fresh ? "agent-agent opens it where its settings say terminals open. That takes up to a minute." : "It gets a card, and its result comes back to this issue."}</span>
      </div>
    </div>
  );
}
