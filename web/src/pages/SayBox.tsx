import { Button, Card, Label, Textarea } from "@aies-application/scicom-design-system/components";
import { useRef, useState } from "react";
import { act, api, useUnsent } from "../api";

/** A box to write to the agent that has a piece of work. `ready` are messages to start from: a click puts one in the box, nothing is sent yet. */
export function SayBox({ task, who, there, hint, ready = [], sent, other }: { task: number; who: string; there: boolean; hint: string; ready?: [string, string][]; sent: () => void; other: () => void }) {
  const [text, setText] = useUnsent(`work-${task}`);
  const [busy, setBusy] = useState(false);
  const [told, setTold] = useState(false);
  const box = useRef<HTMLTextAreaElement>(null);
  const send = async () => {
    setBusy(true);
    if (await act(api(`/agents/work/${task}/say`, "POST", { text }))) { setText(""); setTold(true); }
    setBusy(false); sent();
  };
  return (
    <Card className="flex flex-col gap-2 p-4">
      <Label htmlFor="say">Write to {who || "the agent"}</Label>
      {there && ready.length > 0 && <div className="flex flex-wrap gap-2">{ready.map(([label, words]) => <Button key={label} size="xs" variant="outline" onClick={() => { setText(words); setTold(false); box.current?.focus(); }}>{label}</Button>)}</div>}
      <Textarea id="say" ref={box} rows={ready.length ? 3 : 4} value={text} disabled={!there} onChange={(e) => { setText(e.target.value); setTold(false); }} placeholder={there ? hint : `${who || "The agent"} is not running now`}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (text.trim() && !busy) void send(); } }} />
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={!there || !text.trim() || busy} onClick={send}>Send to {who || "the agent"}</Button>
        {!there && <Button variant="outline" onClick={other}>Give it to another agent</Button>}
        <span className="text-xs text-muted-foreground" role="status">{told ? `Sent. ${who} was woken, and its answer shows on this page.` : "Enter sends, Shift+Enter makes a new line. The agent takes this as your word, and it can run commands."}</span>
      </div>
    </Card>
  );
}
