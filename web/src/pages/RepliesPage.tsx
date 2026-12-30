import {
  Alert, AlertDescription, AlertTitle, Badge, Button, Card, EmptyState, Label, PageHeader, SegmentedControl, Textarea,
} from "@aies-application/scicom-design-system/components";
import { ArrowLeft, Inbox, MessageSquareReply, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { act, ago, api, type Draft, type Group, type InboxChat, type InboxRow, useApi, useEdit, useTab } from "../api";
import type { PageProps } from "../App";
import { State } from "./AgentsPage";

const STATE: Record<string, ["default" | "good" | "warn" | "bad" | "info", string]> = {
  waiting: ["warn", "Reply ready"], sending: ["info", "Sending"], failed: ["bad", "Not sent"], unsure: ["bad", "Check the chat"], none: ["info", "No draft yet"],
  sent: ["good", "Sent by Bobot"], answered: ["good", "You replied"], skipped: ["default", "No reply needed"], discarded: ["default", "Put aside"], checked: ["default", "May have been sent"],
};
const GROUPS: [Group, string][] = [["waiting", "Waiting for you"], ["open", "They wrote last, no draft yet"], ["sent", "Answered"], ["aside", "No reply needed"]];
const TABS = ["all", "new", "waiting", "sent", "aside"] as const;
const EMPTY: Record<string, string> = { all: "No chats yet", new: "Nothing new", waiting: "No replies waiting", sent: "Nothing answered yet", aside: "Nothing here" };
const clock = (ts: number) => {
  const d = new Date(ts), today = new Date().toDateString() === d.toDateString();
  return d.toLocaleString("en-GB", today ? { hour: "2-digit", minute: "2-digit" } : { day: "numeric", month: "short" });
};
const Status = ({ s }: { s: string }) => { const [tone, word] = STATE[s] ?? (["default", s] as const); return <Badge variant={tone} dot>{word}</Badge>; };

/** The open chat is in the address too: #/replies/waiting/<chat>. */
function useOpen(tab: string): [string, (chat: string) => void] {
  const read = () => { try { return decodeURIComponent(location.hash.split("/")[3] ?? ""); } catch { return ""; } };
  const [open, setOpen] = useState(read);
  useEffect(() => {
    const go = () => setOpen(read());
    addEventListener("hashchange", go);
    return () => removeEventListener("hashchange", go);
  }, []);
  return [open, (chat) => { location.hash = chat ? `#/replies/${tab}/${encodeURIComponent(chat)}` : `#/replies/${tab}`; }];
}

/** Every chat once, with one state. What is new is bold, what waits for the person comes first. */
export function RepliesPage({ overview, refresh }: PageProps) {
  const [tab, setTab] = useTab(TABS);
  const [open, setOpen] = useOpen(tab);
  const { data, error, reload } = useApi<InboxRow[]>("/inbox", 4000);
  const all = data ?? [];
  const isIn = (t: string) => all.filter((r) => t === "all" || (t === "new" ? r.new > 0 : r.group === t));
  // The open chat stays in its list after it was read or answered, so it does not jump away
  const rows = all.filter((r) => isIn(tab).includes(r) || r.chat === open);
  const option = (value: string, label: string) => ({ value, label: `${label} ${isIn(value).length}` });
  const changed = () => { void reload(); void refresh(); };
  return (
    <>
      <PageHeader title="Replies" description="Every chat Bobot answers, once. Nothing is sent until you press Send, unless you set a chat to automatic."
        actions={isIn("new").length > 0 && <Button size="sm" variant="outline" onClick={async () => {
          await Promise.all(isIn("new").map((r) => act(api(`/looked/${encodeURIComponent(r.chat)}`, "POST", { ts: r.last?.ts ?? 0 })))); changed();
        }}>Mark all as read</Button>} />
      <SegmentedControl className="max-w-full self-start overflow-x-auto" aria-label="Which chats" value={tab} onValueChange={setTab}
        options={[option("all", "All"), option("new", "Unread"), option("waiting", "Waiting"), option("sent", "Answered"), option("aside", "No reply needed")]} />
      {error && <Alert variant="destructive"><TriangleAlert /><AlertTitle>Could not load the chats</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>}
      {data && !rows.length && !open ? (
        <EmptyState icon={<Inbox />} title={EMPTY[tab]} action={<Button size="sm" asChild><a href="#/people">Choose who Bobot answers</a></Button>}>Bobot drafts a reply when someone writes to a chat you answer.</EmptyState>
      ) : data && (
        <Card className="grid gap-0 overflow-hidden p-0 lg:h-[calc(100dvh-17rem)] lg:min-h-[28rem] lg:grid-cols-[22rem_minmax(0,1fr)]">
          <nav aria-label="Chats" className={`overflow-y-auto border-border lg:border-r ${open ? "hidden lg:block" : ""}`}>
            {GROUPS.map(([g, label]) => {
              const own = rows.filter((r) => r.group === g);
              return own.length > 0 && (
                <section key={g} aria-label={label}>
                  <h2 className="sticky top-0 z-10 flex justify-between border-b border-border bg-background px-4 py-2 text-xs font-medium text-muted-foreground"><span>{label}</span><span>{own.length}</span></h2>
                  <ul>{own.map((r) => <Row key={r.chat} r={r} open={r.chat === open} choose={() => setOpen(r.chat)} />)}</ul>
                </section>
              );
            })}
          </nav>
          {open ? <Conversation key={open} chat={open} overview={overview} changed={changed} close={() => setOpen("")} />
            : <div className="hidden place-items-center p-6 lg:grid"><EmptyState icon={<MessageSquareReply />} title="Choose a chat">The conversation and the reply show here.</EmptyState></div>}
        </Card>
      )}
      {overview && <HowAutomatic overview={overview} />}
    </>
  );
}

function Row({ r, open, choose }: { r: InboxRow; open: boolean; choose: () => void }) {
  return (
    <li className="border-b border-border">
      <button type="button" onClick={choose} aria-current={open || undefined} className={`flex w-full cursor-pointer flex-col gap-1 px-4 py-3 text-left text-sm hover:bg-muted ${open ? "bg-muted" : ""}`}>
        <span className="flex w-full items-center gap-2">
          {r.new > 0 && <span className="size-2 shrink-0 rounded-full bg-primary" aria-hidden />}
          <span className={`min-w-0 flex-1 truncate ${r.new ? "font-semibold" : "font-medium"}`}>{r.title}</span>
          <span className="shrink-0 text-xs text-muted-foreground">{clock(r.at * 1000)}</span>
        </span>
        {r.last && <span className={`line-clamp-1 ${r.new ? "" : "text-muted-foreground"}`}>{r.last.me ? "You: " : r.kind !== "dm" ? `${r.last.who}: ` : ""}{r.last.text}</span>}
        {r.reply && <span className="line-clamp-1 text-primary-text">Draft: {r.reply}</span>}
        <span className="flex items-center gap-2"><Status s={r.state} />{r.new > 0 && <span className="text-xs font-medium text-primary-text">{r.new} unread</span>}</span>
      </button>
    </li>
  );
}

function Conversation({ chat, overview, changed, close }: { chat: string; overview: PageProps["overview"]; changed: () => void; close: () => void }) {
  const { data: c, error, reload } = useApi<InboxChat>(`/inbox/${encodeURIComponent(chat)}`, 4000);
  const end = useRef<HTMLDivElement>(null);
  const newest = c?.messages[c.messages.length - 1]?.ts ?? 0;
  const isNew = c?.new ?? 0;
  const refreshAll = () => { void reload(); changed(); };
  useEffect(() => { if (end.current) end.current.scrollTop = end.current.scrollHeight; }, [newest]);
  useEffect(() => { // it is on the screen, so it is read
    if (isNew && !document.hidden) void api(`/looked/${encodeURIComponent(chat)}`, "POST", { ts: newest }).then(changed, () => undefined);
  }, [newest, isNew]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!c) return <p className="p-6 text-sm text-muted-foreground" role="status">{error || "Opening the chat…"}</p>;
  return (
    <section aria-label={c.title} className="flex min-h-0 flex-col">
      <header className="flex flex-wrap items-center gap-2 border-b border-border px-5 py-3">
        <Button className="lg:hidden" size="sm" variant="ghost" onClick={close}><ArrowLeft />All chats</Button>
        <h2 className="min-w-0 flex-1 truncate font-semibold">{c.title}</h2>
        {c.policy === "auto" && <Badge variant="info">Automatic</Badge>}
        {c.state && <Status s={c.state} />}
      </header>
      <div ref={end} className="min-h-40 flex-1 overflow-y-auto px-5 py-4" tabIndex={0} aria-label="Messages">
        <ol className="flex flex-col gap-3">
          {c.messages.map((m) => (
            <li key={m.ts} className={`flex max-w-[85%] flex-col gap-0.5 text-sm ${m.me ? "items-end self-end" : "self-start"}`}>
              <span className="text-xs text-muted-foreground">{m.me ? "You" : m.who} · {new Date(m.ts).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</span>
              <span className={`border border-border px-3 py-2 break-words whitespace-pre-wrap ${m.me ? "bg-muted" : ""}`}>{m.text}</span>
            </li>
          ))}
        </ol>
      </div>
      <div className="max-h-[60%] shrink-0 overflow-y-auto border-t border-border px-5 py-4">
        <Reply key={c.draft?.id ?? 0} c={c} d={c.draft} writing={!!overview?.active.includes(`draft ${c.title.slice(0, 40)}`)} changed={refreshAll} />
      </div>
    </section>
  );
}

function Reply({ c, d, writing, changed }: { c: InboxChat; d: Draft | null; writing: boolean; changed: () => void }) {
  const [text, setText] = useEdit(`draft-${d?.id ?? 0}`);
  const [busy, setBusy] = useState(false);
  const shown = text ?? d?.text ?? "";
  const live = c.group === "waiting" && d;
  const open = live && (d.status === "waiting" || d.status === "failed");
  const problems = d?.trace.problems ?? [], found = d?.trace.found ?? [], offer = d?.trace.handover;
  const run = async (work: Promise<unknown>, forget = false) => { setBusy(true); const ok = await act(work.then(() => true)); if (ok && forget) setText(null); setBusy(false); changed(); };
  const write = () => run(api("/drafts", "POST", { chat: c.chat }), true);
  return (
    <div className="flex flex-col gap-3 text-sm">
      {live ? (
        <>
          {!open && d.status === "unsure" && <Alert variant="destructive"><TriangleAlert /><AlertTitle>This may have been sent</AlertTitle><AlertDescription>{d.why}</AlertDescription></Alert>}
          {d.status === "failed" && <Alert variant="destructive"><TriangleAlert /><AlertTitle>This was not sent</AlertTitle><AlertDescription>{d.why}</AlertDescription></Alert>}
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="reply">Your reply <span className="font-normal text-muted-foreground">Bobot is {Math.round(d.confidence * 100)}% sure</span></Label>
            <Textarea id="reply" value={shown} readOnly={!open || writing} rows={Math.min(8, Math.max(2, shown.split("\n").length + Math.floor(shown.length / 90)))} onChange={(e) => setText(e.target.value)} />
          </div>
          {open && problems.length > 0 && <Alert variant="warn"><TriangleAlert /><AlertTitle>Check before you send</AlertTitle><AlertDescription><ul className="list-disc pl-4">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul></AlertDescription></Alert>}
          <div className="flex flex-wrap items-center gap-2">
            {open && <Button disabled={!shown.trim() || busy || writing} onClick={() => run(api(`/drafts/${d.id}/send`, "POST", { text: shown, updated: d.updated }), true)}>Send</Button>}
            {open && <Button variant="outline" disabled={busy || writing} onClick={write}>{writing ? "Writing…" : "Draft again"}</Button>}
            {d.status === "sending" ? <span className="text-muted-foreground" role="status">Sending in Teams…</span> : <>
              <Button variant="ghost" disabled={busy} onClick={() => run(api(`/drafts/${d.id}/answered`, "POST"), true)}>I replied already</Button>
              <Button variant="ghost" disabled={busy} onClick={() => run(api(`/drafts/${d.id}/discard`, "POST"))}>Put aside</Button></>}
          </div>
        </>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <p className="min-w-0 flex-1 text-muted-foreground">{writing ? "Bobot is writing a reply…" : c.state === "skipped" ? d?.why || "Bobot thinks no reply is needed." : c.state === "sent" ? "Bobot sent your reply." : c.state === "answered" ? "You answered here."
            : c.state === "none" ? "No reply is written yet." : c.state === "checked" ? "This reply may have been sent." : "You put the reply aside."}</p>
          <Button size="sm" variant="outline" disabled={busy || writing || !c.messages.length} onClick={write}>{writing ? "Writing…" : "Write a reply"}</Button>
        </div>
      )}
      {offer && (open || d?.handed) && (
        <Alert><AlertTitle className="flex items-center gap-2">{d?.handed ? <>{offer.session} has this work <State s={d.handed.status} /></> : `${offer.session} could do this work`}</AlertTitle>
          <AlertDescription>
            <p className="font-medium">{offer.title}</p><p className="line-clamp-3 whitespace-pre-wrap">{d?.handed ? d.handed.note || "No news yet." : offer.note}</p>
            {d?.handed ? <a className="text-primary-text hover:underline" href={`#/agents${d.handed.task ? `/${d.handed.task}` : ""}`}>Open and reply to {offer.session}</a>
              : <Button className="mt-2" size="sm" variant="outline" disabled={busy} onClick={() => run(api("/agents/handover", "POST", { ...offer, chat: c.chat }))}>Hand over to {offer.session}</Button>}
          </AlertDescription></Alert>
      )}
      {found.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium">What {found.length === 1 ? "1 agent" : `${found.length} agents`} looked up</summary>
          <ul className="mt-2 flex flex-col gap-3">
            {found.map((f, i) => (
              <li key={i} className="flex flex-col gap-1">
                <span className="flex flex-wrap items-center gap-2"><Badge variant="outline">{f.source}</Badge><span className="font-medium">{f.question}</span>{!f.sure && <Badge variant="warn" dot>Not sure</Badge>}</span>
                <span className="text-text-2">{f.answer}</span>
                {f.facts.length > 0 && <span className="font-mono text-xs break-all text-muted-foreground">{[...new Set(f.facts.map((x) => x.ref))].join(" ")}</span>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {c.earlier.length > 0 && (
        <details>
          <summary className="cursor-pointer font-medium">Sent by Bobot before ({c.earlier.length})</summary>
          <ul className="mt-2 flex flex-col gap-2">{c.earlier.map((e) => <li key={e.id}><span className="text-muted-foreground">{ago(e.updated)}</span> <span className="whitespace-pre-wrap">{e.text}</span></li>)}</ul>
        </details>
      )}
    </div>
  );
}

/** The three switches for replies without a click, and which of them are still off. Gone once all are on. */
function HowAutomatic({ overview }: { overview: NonNullable<PageProps["overview"]> }) {
  const steps: [boolean, string, string, string][] = [
    [(overview.chats.auto ?? 0) > 0, "#/people", "People and chats", "set “What Bobot does” to “Reply automatically” for each chat you want"],
    [overview.settings.reply_mode === "auto", "#/settings", "Settings", "set “Replies” to “Automatic where allowed”"],
    [Boolean(overview.settings.autopilot), "#/settings", "Settings", "turn on “Autopilot”, so Bobot checks Teams by itself in working hours"],
  ];
  if (steps.every(([on]) => on)) return null;
  return (
    <details className="text-sm"><summary className="cursor-pointer text-muted-foreground">How to let Bobot reply without you</summary>
      <ol className="mt-1 list-decimal pl-5">
        {steps.map(([on, href, page, what]) => <li key={what}><a className="text-primary-text hover:underline" href={href}>{page}</a>: {what}{on && <strong> (on)</strong>}</li>)}
      </ol></details>
  );
}
