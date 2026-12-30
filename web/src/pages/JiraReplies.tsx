import {
  Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle, EmptyState, Input, Label, Textarea,
} from "@aies-application/scicom-design-system/components";
import { ExternalLink, Inbox, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { act, ago, api, useApi, useEdit, useUnsent } from "../api";
import type { PageProps } from "../App";
import { State } from "./AgentsPage";
import { plainText } from "./RichText";

export type Answer = { key: string; title: string; url: string; state: string; asked: { who: string; text: string } | null; work: { task: number | null; session: string; status: string } | null;
  text: string; stands: string; status: string; why: string; updated: number; posted: string };
type Answers = { connected: boolean; issues: Answer[] };
export const WAITS = ["waiting", "failed", "unsure", "posting"];
const copy = async (text: string) => { await navigator.clipboard.writeText(text); };

/** Every issue in the chosen dates: where it stands, and the reply that waits for the person's click. */
export function JiraReplies({ overview, refresh }: Pick<PageProps, "overview" | "refresh">) {
  const { data, reload } = useApi<Answers>("/jira/answers", 5000);
  const changed = () => { void reload(); void refresh(); };
  if (!data) return null;
  const waiting = data.issues.filter((i) => WAITS.includes(i.status)), rest = data.issues.filter((i) => !WAITS.includes(i.status));
  const busy = !!overview?.active.includes("answers");
  return (
    <div className="flex flex-col gap-4">
      {!data.connected && <JiraConnect overview={overview} done={changed} />}
      <div className="flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
        <span>Nothing is posted until you press Post. New replies are written when an agent finishes or someone mentions you.</span>
        <Button className="ml-auto" size="sm" variant="outline" disabled={busy || !overview?.settings.jira_from} onClick={async () => { await act(api("/run/answers", "POST")); changed(); }}>{busy ? "Writing…" : "Write missing replies"}</Button>
      </div>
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
                <Badge variant={a.status === "posted" ? "good" : "default"} dot>{a.status === "posted" ? `Replied ${ago(a.updated)}` : a.status === "skipped" ? "Put aside" : a.updated ? "No reply needed" : "Not written yet"}</Badge>
                <Button size="xs" variant="ghost" disabled={busy} onClick={async () => { await act(api(`/jira/answers/${a.key}/again`, "POST")); changed(); }}>Write a reply</Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

export function AnswerCard({ a, connected, busy, changed, title }: { a: Answer; connected: boolean; busy: boolean; changed: () => void; title?: string }) {
  const [text, setText] = useEdit(`jira-${a.key}`);
  const [posting, setPosting] = useState(false);
  const [copied, setCopied] = useState(false);
  const shown = text ?? a.text;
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
          <Label htmlFor={`answer-${a.key}`}>Reply</Label>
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
          ? <Button disabled={!shown.trim() || posting || a.status === "posting"} onClick={post}>{posting ? "Posting…" : "Post"}</Button>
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
