import {
  Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle, Checkbox, EmptyState, Input, Label, Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, Textarea,
} from "@aies-application/scicom-design-system/components";
import { ExternalLink, Inbox, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { act, ago, api, forget, unsent, useApi, useEdit, useUnsent } from "../api";
import type { PageProps } from "../App";
import { State } from "./AgentsPage";
import { plainText } from "./RichText";
import type { ReplyNow } from "./Steps";

export type Answer = { key: string; title: string; url: string; state: string; asked: { who: string; text: string } | null; work: { task: number | null; session: string; status: string } | null;
  text: string; stands: string; status: string; why: string; updated: number; posted: string; fixes: string; was: string; reply: ReplyNow };
type Answers = { connected: boolean; issues: Answer[] };
export const WAITS = ["waiting", "failed", "unsure", "posting"];

/** Where the reply stands, in the same words as the Reply column of the list of issues. */
function ReplyBadge({ a }: { a: Answer }) {
  const r = a.reply;
  return <Badge variant={r.kind === "posted" || r.kind === "own" ? "good" : r.kind === "asked" ? "warn" : "default"} dot>
    {r.kind === "posted" ? `Replied ${ago(r.at)}` : r.kind === "own" ? `You commented ${ago(r.at)}` : r.kind === "asked" ? `${r.who || "Someone"} asked you` : r.kind === "aside" ? "Put aside" : r.kind === "none" ? "No reply needed" : "Not written yet"}</Badge>;
}
const copy = async (text: string) => { await navigator.clipboard.writeText(text); };

/** Every issue in the chosen dates: where it stands, and the reply that waits for the person's click. */
export function JiraReplies({ overview, refresh }: Pick<PageProps, "overview" | "refresh">) {
  const { data, reload } = useApi<Answers>("/jira/answers", 5000);
  const [all, setAll] = useState<Ready[] | null>(null);
  const changed = () => { void reload(); void refresh(); };
  if (!data) return null;
  const waiting = data.issues.filter((i) => WAITS.includes(i.status)), rest = data.issues.filter((i) => !WAITS.includes(i.status));
  const busy = !!overview?.active.includes("answers"), ready = waiting.filter((a) => a.status === "waiting" || a.status === "failed");
  return (
    <div className="flex flex-col gap-4">
      {!data.connected && <JiraConnect overview={overview} done={changed} />}
      <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
        <span>Nothing is posted until you press Post. New replies are written when an agent finishes or someone mentions you.</span>
        <Button className="ml-auto" size="sm" variant="outline" disabled={busy || !overview?.settings.jira_from} onClick={async () => { await act(api("/run/answers", "POST")); changed(); }}>{busy ? "Writing…" : "Draft missing replies"}</Button>
        {ready.length > 1 && <Button size="sm" onClick={() => setAll(ready.map((a) => ({ key: a.key, title: a.title, updated: a.updated, text: changedText(unsent(`jira-${a.key}`), unsent(`jira-${a.key}-at`), a.updated) ?? a.text, working: ["todo", "doing"].includes(a.work?.status ?? "") })))}>Post all {ready.length}</Button>}
      </div>
      {all && <PostAll list={all} connected={data.connected} changed={changed} onClose={() => setAll(null)} />}
      {waiting.length === 0 && <EmptyState icon={<Inbox />} title="No replies waiting">{overview?.settings.jira_from ? "Everything in these dates is answered." : "Choose a from date first."}</EmptyState>}
      {waiting.map((a) => <AnswerCard key={a.key} a={a} connected={data.connected} busy={busy} changed={changed} />)}
      {rest.length > 0 && (
        <section aria-label="Other issues" className="flex flex-col gap-2">
          <h2 className="font-medium">No reply waiting</h2>
          <ul className="flex flex-col divide-y divide-border border border-border bg-card">
            {rest.map((a) => (
              <li key={a.key} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                <div className="min-w-0 flex-1"><a className="font-medium text-primary-text hover:underline" href={`#/jira/${a.key}`}>{a.title}</a>{a.stands && <p className="text-text-2">{a.stands}</p>}</div>
                {a.work && <State s={a.work.status} />}
                <ReplyBadge a={a} />
                {a.status === "posted" && a.posted.includes("focusedCommentId") && <Correct id={a.key} changed={changed} />}
                {["posted", "own"].includes(a.reply.kind) && <a className="inline-flex items-center gap-1 text-primary-text hover:underline" href={a.reply.url} target="_blank" rel="noreferrer">See it in Jira<ExternalLink className="size-3" /></a>}
                <Button size="xs" variant="ghost" disabled={busy} onClick={async () => { await act(api(`/jira/answers/${a.key}/again`, "POST")); changed(); }}>Write a reply</Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** Brings a posted reply back to the ones that wait, to change it in Jira. */
export function Correct({ id, changed }: { id: string; changed: () => void }) {
  return <Button size="xs" variant="ghost" onClick={async () => { await act(api(`/jira/answers/${id}/correct`, "POST")); changed(); }}>Correct it</Button>;
}

type Ready = { key: string; title: string; text: string; updated: number; working: boolean };

/** Every reply as it will be posted. The list is taken when it opens: what the person reads is what goes out, and a reply that changed since is refused. */
function PostAll({ list, connected, changed, onClose }: { list: Ready[]; connected: boolean; changed: () => void; onClose: () => void }) {
  const [on, setOn] = useState(() => new Set(list.filter((r) => !r.working && r.text.trim()).map((r) => r.key)));
  const [was, setWas] = useState<Record<string, string>>({}); // "" is on its way, "ok" is posted, anything else is why not
  const [busy, setBusy] = useState(false);
  const todo = list.filter((r) => on.has(r.key) && was[r.key] !== "ok"), done = Object.values(was).filter((w) => w === "ok").length;
  const post = async () => {
    setBusy(true);
    for (const r of todo) { // one after the other. The first that fails stops the rest: the next would most likely fail too
      setWas((w) => ({ ...w, [r.key]: "" }));
      try {
        await api(`/jira/answers/${r.key}/post`, "POST", { text: r.text, updated: r.updated });
        forget(`jira-${r.key}`); forget(`jira-${r.key}-at`);
        setWas((w) => ({ ...w, [r.key]: "ok" }));
      } catch (e) {
        setWas((w) => ({ ...w, [r.key]: (e as Error).message }));
        break;
      }
    }
    setBusy(false); changed();
  };
  const failed = Object.values(was).some((w) => w && w !== "ok");
  return (
    <Sheet open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <SheetContent className="sm:max-w-2xl">
        <SheetHeader><SheetTitle>Post these replies in Jira</SheetTitle><SheetDescription>They go out in your name, exactly as they stand here. Untick what should wait. To change one, close this and edit it in the list.</SheetDescription></SheetHeader>
        <ul className="flex flex-1 flex-col divide-y divide-border overflow-auto px-6">
          {list.map((r) => (
            <li key={r.key} className="flex gap-3 py-4 text-sm">
              <Checkbox id={`post-${r.key}`} className="mt-0.5" checked={on.has(r.key)} disabled={busy || r.key in was || !r.text.trim()} onCheckedChange={(c) => setOn((s) => { const n = new Set(s); if (c) n.add(r.key); else n.delete(r.key); return n; })} />
              <div className="min-w-0 flex-1">
                <label htmlFor={`post-${r.key}`} className="font-medium">{r.title}</label>
                <p className="mt-1 break-words whitespace-pre-wrap text-text-2">{r.text}</p>
                {r.working && !(r.key in was) && <Badge className="mt-2" variant="warn" dot>An agent still works on this. The reply may change</Badge>}
                {r.key in was && <p className="mt-2" role="status">{was[r.key] === "" ? <Badge variant="info" dot>Posting</Badge> : was[r.key] === "ok" ? <Badge variant="good" dot>Posted</Badge> : <><Badge variant="bad" dot>Stopped here</Badge> {was[r.key]}</>}</p>}
              </div>
            </li>
          ))}
        </ul>
        <SheetFooter>
          {!connected && <span className="mr-auto self-center text-sm text-muted-foreground">Connect Jira first, with the form on this page.</span>}
          <Button variant="ghost" disabled={busy} onClick={onClose}>{done ? "Close" : "Cancel"}</Button>
          {!failed && !(done && !todo.length) && <Button disabled={!connected || busy || !todo.length} onClick={post}>{busy ? `Posting ${done + 1} of ${done + todo.length}…` : `Post ${todo.length} ${todo.length === 1 ? "reply" : "replies"}`}</Button>}
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

/** What the person changed in a reply. It counts while it belongs to the reply that is shown: not once Bobot has written a newer one, and not an emptied box left from before. */
const changedText = (kept: string | null, at: string | null, updated: number) => (kept !== null && (at === String(updated) || (at === null && kept.trim() !== "")) ? kept : null);

export function AnswerCard({ a, connected, busy, changed, title }: { a: Answer; connected: boolean; busy: boolean; changed: () => void; title?: string }) {
  const [kept, keep] = useEdit(`jira-${a.key}`);
  const [at, setAt] = useEdit(`jira-${a.key}-at`);
  const [posting, setPosting] = useState(false);
  const [copied, setCopied] = useState(false);
  const text = changedText(kept, at, a.updated), shown = text ?? a.text;
  const older = kept !== null && text === null && kept.trim() !== "" && kept !== a.text; // the person changed a reply that Bobot has rewritten since
  const setText = (t: string | null) => { keep(t); setAt(t === null ? null : String(a.updated)); };
  const done = async (what: "posted" | "skipped") => { if (await act(api(`/jira/answers/${a.key}/${what}`, "POST", { text: shown }))) setText(null); changed(); };
  const post = async () => {
    setPosting(true);
    if (await act(api(`/jira/answers/${a.key}/post`, "POST", { text: shown, updated: a.updated }))) setText(null);
    setPosting(false); changed();
  };
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title ?? <a className="hover:underline" href={`#/jira/${a.key}`}>{a.title}</a>}</CardTitle>
        <CardDescription>{a.state} · written {ago(a.updated)}</CardDescription>
        {a.work && <CardAction>{a.work.task ? <a href={`#/agents/${a.work.task}`} title={`${a.work.session}: open the work`}><State s={a.work.status} /></a> : <State s={a.work.status} />}</CardAction>}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {a.stands && !title && <p className="text-sm">{a.stands}</p>}
        {a.asked && <p className="border-l-2 border-border pl-4 text-sm text-text-2"><span className="font-medium">{a.asked.who}</span> {plainText(a.asked.text)}</p>}
        <div className="flex flex-col gap-1.5">
          {a.fixes && <p className="border-l-2 border-primary pl-4 text-sm">Corrects <a className="text-primary-text hover:underline" href={a.fixes} target="_blank" rel="noreferrer">your comment in Jira</a>: “{a.was}” Post changes that comment, it adds no new one.</p>}
          <Label htmlFor={`answer-${a.key}`}>Reply</Label>
          {older && <p className="text-sm text-text-2">Bobot wrote this again after you changed the one before. <button type="button" className="cursor-pointer text-primary-text hover:underline" onClick={() => setText(kept)}>Use my text instead</button></p>}
          <Textarea id={`answer-${a.key}`} value={shown} rows={Math.min(10, Math.max(2, shown.split("\n").length + Math.floor(shown.length / 110)))} readOnly={a.status === "posting"} onChange={(e) => setText(e.target.value)} />
        </div>
        {(a.status === "failed" || a.status === "unsure") && (
          <Alert variant="destructive"><TriangleAlert /><AlertTitle>{a.status === "failed" ? "This was not posted" : "This may have been posted"}</AlertTitle><AlertDescription>{a.why}</AlertDescription></Alert>
        )}
      </CardContent>
      <CardFooter className="flex-wrap justify-end gap-2">
        {copied && <span className="mr-auto text-sm text-muted-foreground" role="status">Copied. Paste it as a comment, then press “I replied already”.</span>}
        <Button variant="ghost" onClick={() => done("skipped")}>Put aside</Button>
        <Button variant="ghost" onClick={() => done("posted")}>I replied already</Button>
        {a.status !== "unsure" && <Button variant="outline" disabled={busy} onClick={async () => { if (await act(api(`/jira/answers/${a.key}/again`, "POST"))) setText(null); changed(); }}>Write again</Button>}
        {a.status !== "unsure" && (connected
          ? <Button disabled={!shown.trim() || posting || a.status === "posting"} onClick={post}>{posting ? "Posting…" : a.fixes ? "Post correction" : "Post"}</Button>
          : <Button disabled={!shown.trim()} onClick={async () => { if (await act(copy(shown).then(() => true))) setCopied(true); window.open(a.url, "_blank", "noopener"); }}>Copy and open in Jira</Button>)}
      </CardFooter>
    </Card>
  );
}

/** The person's own token, typed by them. It goes straight to the Keychain. */
export function JiraConnect({ overview, done, focus }: { overview: PageProps["overview"]; done: () => void; focus?: boolean }) {
  const [site, setSite] = useUnsent("jira-site");
  const [email, setEmail] = useState<string | null>(null);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const s = site || String(overview?.settings.jira_site ?? ""), e = email ?? String(overview?.settings.jira_email ?? "");
  return (
    <Card>
      <CardHeader><CardTitle>Connect Jira</CardTitle>
        <CardDescription>Needed once, to read new issues and to post your replies. Create a token at Atlassian, then paste it here. It is kept in your Keychain, not in Bobot.</CardDescription></CardHeader>
      <form onSubmit={async (ev) => {
        ev.preventDefault(); setBusy(true);
        const out = await act(api<{ name: string }>("/jira/connect", "POST", { site: s, email: e, token }));
        setToken(""); setBusy(false);
        if (out) { setSite(""); await act(api("/run/jira", "POST")); done(); }
      }}>
        <CardContent className="flex flex-wrap items-end gap-3">
          <div className="flex flex-col gap-1.5"><Label htmlFor="jira-site">Site</Label><Input id="jira-site" className="w-64" value={s} placeholder="company.atlassian.net" onChange={(ev) => setSite(ev.target.value)} /></div>
          <div className="flex flex-col gap-1.5"><Label htmlFor="jira-email">Your Atlassian email</Label><Input id="jira-email" type="email" className="w-72" value={e} onChange={(ev) => setEmail(ev.target.value)} /></div>
          <div className="flex flex-col gap-1.5"><Label htmlFor="jira-token">API token</Label><Input id="jira-token" type="password" autoFocus={focus} autoComplete="off" className="w-72" value={token} onChange={(ev) => setToken(ev.target.value)} /></div>
          <Button type="submit" disabled={busy || !s || !e || !token}>{busy ? "Connecting…" : "Connect"}</Button>
          <a className="inline-flex items-center gap-1 py-2 text-sm text-primary-text hover:underline" href="https://id.atlassian.com/manage-profile/security/api-tokens" target="_blank" rel="noreferrer">Create a token<ExternalLink className="size-3.5" /></a>
        </CardContent>
      </form>
    </Card>
  );
}
