import {
  Badge, Button, Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle, Label, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Textarea,
} from "@aies-application/scicom-design-system/components";
import { useEffect, useRef, useState } from "react";
import { api, act, type Chat, type Draft, SOURCE_NAME, type Source, useApi } from "../api";

type Result = { status: "waiting" | "skipped"; text: string; confidence: number; why: string; alone: boolean; alone_why: string; trace: Draft["trace"] };
type Turn = { me: boolean; text: string; result?: Result };
const NEW = "new"; // a Select item cannot be empty

/** Write as someone else and see what Bobot would answer. Runs the real steps and never touches Teams. */
export function Playground({ unsaved }: { unsaved: boolean }) {
  const { data: chats } = useApi<Chat[]>("/chats");
  const [chat, setChat] = useState(NEW);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [step, setStep] = useState("");
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const name = chat === NEW ? "Someone new" : chats?.find((c) => c.id === chat)?.title ?? "";

  const ask = async () => {
    if (!text.trim() || step) return;
    const said: Turn[] = [...turns, { me: false, text: text.trim() }];
    setTurns(said); setText(""); setStep("Starting");
    const out = await act((async () => {
      const { token } = await api<{ token: string }>("/try", "POST", { chat: chat === NEW ? "" : chat, said: said.filter((m) => m.text).map(({ me, text }) => ({ me, text })) });
      while (alive.current) {
        await new Promise((r) => setTimeout(r, 1000));
        const now = await api<{ step: string; result: Result | null; error: string }>(`/try/${token}`);
        if (now.error) throw new Error(now.error);
        if (now.result) return now.result;
        setStep(now.step);
      }
    })());
    if (!alive.current) return;
    setStep("");
    if (out) setTurns([...said, { me: true, text: out.text, result: out }]);
    else { setTurns(turns); setText(text); }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Playground</CardTitle>
        <CardDescription>Write a message as someone else and see how Bobot would answer. Nothing goes to Teams.{unsaved && " It uses your saved style: save your changes to try them."}</CardDescription>
        {turns.length > 0 && !step && <CardAction><Button variant="ghost" size="sm" onClick={() => setTurns([])}>Start over</Button></CardAction>}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {turns.length > 0 && (
          <ol className="flex flex-col gap-4" aria-label="Conversation" aria-live="polite">
            {turns.map((m, i) => (
              <li key={i} className={`flex max-w-[80%] flex-col gap-1.5 ${m.me ? "items-end self-end" : "self-start"}`}>
                <span className="text-xs text-muted-foreground">{m.me ? "Bobot, as you" : name}</span>
                {m.text && <p className={`rounded-md px-3 py-2 text-sm whitespace-pre-wrap ${m.me ? "bg-accent text-accent-foreground" : "bg-muted"}`}>{m.text}</p>}
                {m.result && <Verdict r={m.result} />}
              </li>
            ))}
          </ol>
        )}
        {step && <p className="text-sm text-muted-foreground" role="status">{step}…</p>}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="try-who">Who is writing</Label>
          <Select value={chat} onValueChange={(v) => { setChat(v); setTurns([]); }} disabled={!!step}>
            <SelectTrigger id="try-who" className="w-72 max-w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={NEW}>Someone new</SelectItem>
              {chats?.filter((c) => c.policy !== "ignore").map((c) => <SelectItem key={c.id} value={c.id}>{c.title}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="try-text">Their message</Label>
          <Textarea id="try-text" rows={2} value={text} disabled={!!step} placeholder="hi, is the new model deployed already?" onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void ask(); } }} />
        </div>
        <div className="flex justify-end"><Button variant="outline" disabled={!text.trim() || !!step} onClick={ask}>See the reply</Button></div>
      </CardContent>
    </Card>
  );
}

function Verdict({ r }: { r: Result }) {
  const facts = (r.trace.found ?? []).flatMap((f) => f.facts.map((x) => ({ ...x, source: f.source })));
  if (r.status === "skipped") return <p className="text-sm text-muted-foreground">No reply: {r.why}</p>;
  return (
    <div className="flex flex-col items-end gap-1.5 text-sm">
      <Badge variant={r.alone ? "good" : "warn"} dot>{r.alone ? "Would be sent by itself" : "Would wait for you"}</Badge>
      <p className="text-right text-muted-foreground">{Math.round(r.confidence * 100)}% sure. {r.alone ? r.why : r.alone_why || r.why}</p>
      {facts.length > 0 && (
        <details className="w-full">
          <summary className="cursor-pointer text-primary-text">What it looked up ({facts.length})</summary>
          <ul className="mt-1.5 list-disc pl-5">{facts.map((f, i) => <li key={i}>{f.fact} <span className="text-muted-foreground">({SOURCE_NAME[f.source as Source] ?? f.source})</span></li>)}</ul>
        </details>
      )}
    </div>
  );
}
