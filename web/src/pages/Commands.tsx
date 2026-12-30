import { Badge, Button, Card, CardContent, CardDescription, CardHeader, CardTitle } from "@aies-application/scicom-design-system/components";
import { Play } from "lucide-react";
import { useState } from "react";
import { act, ago, api } from "../api";

export type Offer = { command: string; mark: string; scripts: { path: string; text: string }[] };
export type Ran = { id: number; command: string; status: string; output: string; code: number | null; started: number; ended: number | null };
const SAYS: Record<string, ["info" | "good" | "bad" | "warn", string]> = {
  running: ["info", "Running"], done: ["good", "Finished"], failed: ["bad", "Failed"], stopped: ["warn", "Stopped"], unknown: ["warn", "Bobot was restarted: check if it finished"],
};

/** What the agent asks the person to run: the whole command and its script are shown, one click runs it, and the agent gets the result. */
export function Commands({ task, who, offers, ran, changed }: { task: number; who: string; offers: Offer[]; ran: Ran[]; changed: () => void }) {
  const [busy, setBusy] = useState(false);
  if (!offers.length && !ran.length) return null;
  const run = async (o: Offer) => { setBusy(true); await act(api(`/agents/work/${task}/run`, "POST", { mark: o.mark }), "Started"); setBusy(false); changed(); };
  const last = (c: string) => ran.find((r) => r.command === c);
  return (
    <Card>
      <CardHeader><CardTitle>{offers.length ? `${who} asks you to run this` : "Commands you ran"}</CardTitle>
        <CardDescription>It runs on this computer as you. {who} gets the end of the output, with known secrets hidden.</CardDescription></CardHeader>
      <CardContent className="flex flex-col gap-4">
        {offers.map((o) => {
          const before = last(o.command);
          return (
            <div key={o.mark} className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <code className="min-w-0 flex-1 border border-border bg-background px-3 py-2 font-mono text-sm break-all">{o.command}</code>
                <Button disabled={busy || before?.status === "running"} variant={before?.status === "done" ? "outline" : undefined} onClick={() => run(o)}><Play />{before ? "Run again" : "Run"}</Button>
              </div>
              {o.scripts.map((s) => (
                <details key={s.path} className="text-sm"><summary className="cursor-pointer text-primary-text">See what {s.path.split("/").pop()} does</summary>
                  <pre className="mt-2 max-h-96 overflow-auto border border-border bg-background p-3 font-mono text-xs" tabIndex={0}>{s.text}</pre></details>
              ))}
            </div>
          );
        })}
        {ran.map((r, i) => {
          const [tone, word] = SAYS[r.status] ?? ["warn", r.status];
          return (
            <details key={r.id} open={i === 0} className="border-t border-border pt-3 text-sm">
              <summary className="cursor-pointer"><Badge variant={tone} dot>{word}{r.status === "failed" && ` (code ${r.code})`}</Badge> <span className="text-muted-foreground">{ago(r.started)}</span> <code className="font-mono text-xs break-all">{r.command}</code></summary>
              <pre className="mt-2 max-h-80 overflow-auto border border-border bg-background p-3 font-mono text-xs whitespace-pre-wrap" tabIndex={0}>{r.output || (r.status === "running" ? "No output yet." : "It printed nothing.")}</pre>
              {r.status === "running" && <Button className="mt-2" size="sm" variant="outline" onClick={async () => { await act(api(`/agents/commands/${r.id}/stop`, "POST"), "Stopping"); changed(); }}>Stop</Button>}
            </details>
          );
        })}
      </CardContent>
    </Card>
  );
}
