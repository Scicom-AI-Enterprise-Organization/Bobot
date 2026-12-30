import {
  Alert, AlertDescription, AlertTitle, Badge, Button, EmptyState, FieldHint, Input, Label, PageHeader, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Sheet, SheetContent,
  SheetDescription, SheetFooter, SheetHeader, SheetTitle, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Tabs, TabsContent, TabsCount, TabsList, TabsTrigger, Textarea,
} from "@aies-application/scicom-design-system/components";
import { Bot, TriangleAlert } from "lucide-react";
import { useState } from "react";
import { act, type Agent, ago, api, type Run, useApi, useTab, type Work } from "../api";
import type { PageProps } from "../App";
import { spent, WorkChart, worked } from "./WorkChart";

type Agents = { up: boolean; error?: string; sessions: Agent[]; work: Work[]; runs: Run[] };
const STATUS: Record<string, ["default" | "good" | "warn" | "bad" | "info", string]> = {
  idle: ["good", "Free"], busy: ["info", "Working"], waiting: ["warn", "Waiting"], todo: ["default", "To do"], doing: ["info", "In progress"], blocked: ["bad", "Needs you"], done: ["good", "Work finished"], person: ["warn", "Needs you"], unknown: ["default", "Not known"],
};
export const State = ({ s }: { s: string }) => { const [v, w] = STATUS[s] ?? (["default", s] as const); return <Badge variant={v} dot>{w}</Badge>; };

export function AgentsPage(_: PageProps) {
  const { data, reload } = useApi<Agents>("/agents", 8000);
  const [give, setGive] = useState<{ session: string; title?: string; note?: string } | null>(null);
  const [tab, setTab] = useTab(["work", "sessions"]);
  const stuck = (data?.work ?? []).filter((w) => w.status === "blocked" && !data?.work.some((a) => a.title.startsWith("Answer: ") && w.title.startsWith(a.title.slice(8)) && a.given > w.given));
  return (
    <>
      <PageHeader title="Agents" description="Claude Code and Codex sessions on this computer, through agent-agent. Hand work to one, and its result is used when Bobot answers the chat it came from."
        actions={<Button disabled={!data?.up} onClick={() => setGive({ session: "" })}>Hand over work</Button>} />
      {data && !data.up && <Alert variant="warn"><TriangleAlert /><AlertTitle>agent-agent is not running</AlertTitle><AlertDescription>{data.error}</AlertDescription></Alert>}
      {stuck.map((w) => (
        <Alert key={w.task} variant="warn"><TriangleAlert /><AlertTitle>{w.session} needs you: {w.title}</AlertTitle>
          <AlertDescription>
            <p className="max-h-80 overflow-auto whitespace-pre-wrap" tabIndex={0}>{w.note || "It did not say why."}</p>
            <Button className="mt-2" size="sm" variant="outline" onClick={() => setGive({ session: w.session, title: `Answer: ${w.title}`, note: `This is about card #${w.task}, which is blocked. Go on with it.\n\n` })}>Answer {w.session}</Button>
          </AlertDescription></Alert>
      ))}
      {data && <WorkChart work={data.work} runs={data.runs} />}
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList><TabsTrigger value="work">Work for Bobot <TabsCount>{data?.work.length ?? 0}</TabsCount></TabsTrigger><TabsTrigger value="sessions">All agents here <TabsCount>{data?.sessions.length ?? 0}</TabsCount></TabsTrigger></TabsList>
        <TabsContent value="sessions" className="pt-4">
          {data?.sessions.length === 0 ? <EmptyState icon={<Bot />} title="No agents are running">Open Claude Code or Codex in a project folder and it shows here.</EmptyState> : (
            <Table>
              <TableHeader><TableRow><TableHead>Agent</TableHead><TableHead>Type</TableHead><TableHead>Status</TableHead><TableHead>Folder</TableHead><TableHead>Goal</TableHead><TableHead><span className="sr-only">Actions</span></TableHead></TableRow></TableHeader>
              <TableBody>{data?.sessions.map((s) => (
                <TableRow key={s.num}>
                  <TableCell className="font-medium">{s.name}</TableCell><TableCell><Badge variant="outline">{s.agent}</Badge></TableCell><TableCell><State s={s.status} /></TableCell>
                  <TableCell className="max-w-60 truncate text-muted-foreground" title={s.folder}>{s.folder.split("/").pop()}</TableCell>
                  <TableCell className="max-w-120 truncate text-muted-foreground" title={s.goal}>{s.goal}</TableCell>
                  <TableCell className="text-right"><Button variant="ghost" size="xs" onClick={() => setGive({ session: s.name })}>Hand over</Button></TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          )}
        </TabsContent>
        <TabsContent value="work" className="pt-4">
          {data?.work.length === 0 ? <EmptyState title="Nothing handed over yet">Work you give to an agent shows here with its result.</EmptyState> : (
            <Table>
              <TableHeader><TableRow><TableHead>Work</TableHead><TableHead>Agent</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Time worked</TableHead><TableHead>Latest news or result</TableHead><TableHead>Given</TableHead></TableRow></TableHeader>
              <TableBody>{data?.work.map((h) => (
                <TableRow key={h.task}>
                  <TableCell className="max-w-80 font-medium whitespace-normal">{h.title}</TableCell><TableCell>{h.session}</TableCell><TableCell><State s={h.status} /></TableCell>
                  <TableCell className="text-right tabular-nums">{h.started ? spent(worked(h) ?? 0) : ""}</TableCell>
                  <TableCell className="max-w-160 whitespace-normal text-text-2"><Note text={h.note} /></TableCell><TableCell>{ago(h.given)}</TableCell>
                </TableRow>
              ))}</TableBody>
            </Table>
          )}
        </TabsContent>
      </Tabs>
      {give !== null && <HandoverSheet {...give} onClose={() => { setGive(null); void reload(); }} />}
    </>
  );
}

function Note({ text }: { text: string }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <div className={all ? "whitespace-pre-wrap" : "line-clamp-3"}>{text}</div>
      {text.length > 240 && <button type="button" className="text-primary-text hover:underline" onClick={() => setAll(!all)}>{all ? "Show less" : "Show all"}</button>}
    </>
  );
}

export function HandoverSheet({ session: first = "", title: t = "", note: n = "", onClose }: { session?: string; title?: string; note?: string; onClose: () => void }) {
  const { data } = useApi<Agents>("/agents");
  const [session, setSession] = useState(first);
  const [title, setTitle] = useState(t);
  const [note, setNote] = useState(n);
  return (
    <Sheet open onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent>
        <SheetHeader><SheetTitle>Hand over work</SheetTitle><SheetDescription>The agent is woken with this. It can run commands and change files in its folder.</SheetDescription></SheetHeader>
        <div className="flex flex-1 flex-col gap-4 overflow-auto px-6 py-4">
          <div className="flex flex-col gap-1.5"><Label htmlFor="who">Agent</Label>
            <Select value={session} onValueChange={setSession}><SelectTrigger id="who"><SelectValue placeholder="Choose an agent" /></SelectTrigger>
              <SelectContent>{data?.sessions.map((s) => <SelectItem key={s.num} value={s.name}>{s.name}</SelectItem>)}</SelectContent></Select></div>
          <div className="flex flex-col gap-1.5"><Label htmlFor="what">Work</Label><Input id="what" value={title} maxLength={190} onChange={(e) => setTitle(e.target.value)} /></div>
          <div className="flex flex-col gap-1.5"><Label htmlFor="note">Details</Label><Textarea id="note" rows={8} value={note} onChange={(e) => setNote(e.target.value)} /><FieldHint>The agent has not seen the chat, so say everything it needs.</FieldHint></div>
        </div>
        <SheetFooter><Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button disabled={!session || !title.trim()} onClick={async () => { if (await act(api("/agents/handover", "POST", { session, title, note }), `Handed over to ${session}`)) onClose(); }}>Hand over</Button></SheetFooter>
      </SheetContent>
    </Sheet>
  );
}
