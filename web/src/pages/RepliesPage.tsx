import {
  Alert, AlertDescription, AlertTitle, Badge, Button, Card, CardAction, CardContent, CardDescription, CardFooter, CardHeader, CardTitle, EmptyState, Label, PageHeader,
  SegmentedControl, Textarea,
} from "@aies-application/scicom-design-system/components";
import { Bot, Inbox, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { act, ago, api, type Draft, useApi, useEdit, useTab } from "../api";
import type { PageProps } from "../App";
import { State } from "./AgentsPage";

const STATUS: Record<string, ["default" | "good" | "warn" | "bad" | "info", string]> = {
  waiting: ["warn", "Waiting for you"], sending: ["info", "Sending"], sent: ["good", "Sent"], failed: ["bad", "Not sent"], unsure: ["bad", "Check the chat"],
  discarded: ["default", "Put aside"], checked: ["default", "May have been sent"], skipped: ["default", "No reply needed"], replaced: ["default", "Replaced"], answered: ["good", "You replied"],
};

export function RepliesPage({ overview, refresh }: PageProps) {
  const [view, setView] = useTab(["waiting", "sent", "aside"]);
  const { data, error, reload } = useApi<Draft[]>(`/drafts?status=${view}`, 4000);
  const changed = () => { void reload(); void refresh(); };
  return (
    <>
      <PageHeader title="Replies" description="Drafts written in your style. Nothing is sent until you press Send, unless you set a chat to automatic."
        actions={<SegmentedControl aria-label="Which replies" value={view} onValueChange={setView}
          options={[{ value: "waiting", label: "Waiting" }, { value: "sent", label: "Sent" }, { value: "aside", label: "Not sent" }]} />} />
      {overview && view === "waiting" && <HowAutomatic overview={overview} />}
      {error && <Alert variant="destructive"><TriangleAlert /><AlertTitle>Could not load replies</AlertTitle><AlertDescription>{error}</AlertDescription></Alert>}
      {data?.length === 0 && (
        <EmptyState icon={<Inbox />} title={view === "waiting" ? "No replies waiting" : "Nothing here yet"} action={<Button size="sm" asChild><a href="#/people">Choose a chat</a></Button>}>
          Bobot drafts a reply when someone writes to a chat you answer. You can also ask for one from People and chats.
        </EmptyState>
      )}
      {data?.map((d) => <DraftCard key={d.id} d={d} changed={changed} />)}
    </>
  );
}

/** The three switches for replies without a click, and which of them are still off. Gone once all are on. */
function HowAutomatic({ overview }: { overview: NonNullable<PageProps["overview"]> }) {
  const chats = overview.chats.auto ?? 0;
  const steps: [boolean, string, string, string][] = [
    [chats > 0, "#/people", "People and chats", "set “What Bobot does” to “Reply automatically” for each chat you want"],
    [overview.settings.reply_mode === "auto", "#/settings", "Settings", "set “Replies” to “Automatic where allowed”"],
    [Boolean(overview.settings.autopilot), "#/settings", "Settings", "turn on “Autopilot”, so Bobot checks Teams by itself in working hours"],
  ];
  if (steps.every(([on]) => on)) return null;
  return (
    <Alert><Bot /><AlertTitle>To let Bobot reply without you</AlertTitle>
      <AlertDescription>
        <ol className="mt-1 list-decimal pl-5">
          {steps.map(([on, href, page, what]) => <li key={what}><a className="text-primary-text hover:underline" href={href}>{page}</a>: {what}{on && <strong> (on)</strong>}</li>)}
        </ol>
      </AlertDescription></Alert>
  );
}

function DraftCard({ d, changed }: { d: Draft; changed: () => void }) {
  const [text, setText] = useEdit(`draft-${d.id}`);
  const [handing, setHanding] = useState(false);
  const shown = text ?? d.text;
  const open = d.status === "waiting" || d.status === "failed";
  const [variant, word] = STATUS[d.status] ?? (["default", d.status] as const);
  const problems = d.trace.problems ?? [];
  const offer = d.trace.handover;
  const found = d.trace.found ?? [];
  return (
    <Card>
      <CardHeader>
        <CardTitle>{d.title}</CardTitle>
        <CardDescription>{ago(d.updated)}{d.text && ` · ${Math.round(d.confidence * 100)}% sure`}</CardDescription>
        <CardAction><Badge variant={variant} dot>{word}</Badge></CardAction>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <ol className="flex flex-col gap-1.5 border-l-2 border-border pl-4 text-sm" aria-label="Latest messages">
          {d.last.map((m) => (
            <li key={m.ts}><span className="font-medium">{m.me ? "You" : m.who}</span> <span className="whitespace-pre-wrap text-text-2">{m.text.slice(0, 600)}</span></li>
          ))}
        </ol>
        {d.status === "skipped" ? <p className="text-sm text-muted-foreground">{d.why}</p> : (
          <div className="flex flex-col gap-1.5">
            <Label htmlFor={`draft-${d.id}`}>Reply</Label>
            <Textarea id={`draft-${d.id}`} value={shown} readOnly={!open} rows={Math.min(10, Math.max(2, shown.split("\n").length + Math.floor(shown.length / 110)))}
              onChange={(e) => setText(e.target.value)} />
          </div>
        )}
        {(d.status === "failed" || d.status === "unsure") && (
          <Alert variant="destructive"><TriangleAlert /><AlertTitle>{d.status === "failed" ? "This was not sent" : "This may have been sent"}</AlertTitle><AlertDescription>{d.why}</AlertDescription></Alert>
        )}
        {open && problems.length > 0 && (
          <Alert variant="warn"><TriangleAlert /><AlertTitle>Check before you send</AlertTitle>
            <AlertDescription><ul className="list-disc pl-4">{problems.map((p, i) => <li key={i}>{p}</li>)}</ul></AlertDescription></Alert>
        )}
        {found.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer font-medium">What {found.length === 1 ? "1 agent" : `${found.length} agents`} looked up</summary>
            <ul className="mt-2 flex flex-col gap-3">
              {found.map((f, i) => (
                <li key={i} className="flex flex-col gap-1">
                  <span className="flex flex-wrap items-center gap-2"><Badge variant="outline">{f.source}</Badge><span className="font-medium">{f.question}</span>{!f.sure && <Badge variant="warn" dot>Not sure</Badge>}</span>
                  <span className="text-text-2">{f.answer}</span>
                  {f.facts.length > 0 && <span className="font-mono text-xs text-muted-foreground">{[...new Set(f.facts.map((x) => x.ref))].join(" ")}</span>}
                </li>
              ))}
            </ul>
          </details>
        )}
        {offer && (open || d.handed) && (
          <Alert><AlertTitle className="flex items-center gap-2">{d.handed ? <>{offer.session} has this work <State s={d.handed.status} /></> : `${offer.session} could do this work`}</AlertTitle>
            <AlertDescription>
              <p className="font-medium">{offer.title}</p><p className="whitespace-pre-wrap">{d.handed ? d.handed.note || "No news yet." : offer.note}</p>
              {d.handed ? <a className="text-primary-text hover:underline" href={`#/agents${d.handed.task ? `/${d.handed.task}` : ""}`}>Open and reply to {offer.session}</a> : (
                <Button className="mt-2" size="sm" variant="outline" disabled={handing} onClick={async () => {
                  setHanding(true);
                  await act(api("/agents/handover", "POST", { ...offer, chat: d.chat }), `Handed over to ${offer.session}`);
                  setHanding(false); changed();
                }}>Hand over to {offer.session}</Button>
              )}
            </AlertDescription></Alert>
        )}
      </CardContent>
      {(open || d.status === "unsure") && (
        <CardFooter className="justify-end gap-2">
          <Button variant="ghost" onClick={async () => { await act(api(`/drafts/${d.id}/answered`, "POST"), "Marked as answered by you"); changed(); }}>I replied already</Button>
          <Button variant="ghost" onClick={async () => { await act(api(`/drafts/${d.id}/discard`, "POST"), "Put aside"); changed(); }}>Put aside</Button>
          {open && <Button variant="outline" onClick={async () => { if (await act(api("/drafts", "POST", { chat: d.chat }), "Writing a new draft")) setText(null); changed(); }}>Draft again</Button>}
          {open && <Button disabled={!shown.trim()} onClick={async () => { if (await act(api(`/drafts/${d.id}/send`, "POST", { text: shown, updated: d.updated }), "Sending in Teams")) setText(null); changed(); }}>Send</Button>}
        </CardFooter>
      )}
    </Card>
  );
}
