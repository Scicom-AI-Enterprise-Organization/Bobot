import {
  Alert, AlertDescription, AlertTitle, Button, ConfirmDialog, EmptyState, FilterChip, KeyValueList, Label, PageHeader, Person, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, SettingRow, Sheet,
  SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle, Switch, Table, TableBody, TableCell, TableHead, TableHeader, TableRow, Textarea,
} from "@aies-application/scicom-design-system/components";
import { Info, Users } from "lucide-react";
import { useState } from "react";
import { act, ago, api, type Chat, type Message, type Policy, useApi } from "../api";
import type { PageProps } from "../App";

const KIND: Record<string, string> = { dm: "Person", group: "Group", meeting: "Meeting", bot: "Bot", channel: "Channel" };
const POLICY: Record<Policy, string> = { ignore: "Ignore", draft: "Draft for me", auto: "Reply automatically" };

export function PeoplePage({ overview }: PageProps) {
  const { data, reload } = useApi<Chat[]>("/chats", 10000);
  const [policy, setPolicy] = useState<string[]>([]);
  const [kind, setKind] = useState<string[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const change = async (c: Chat, body: Partial<Record<string, unknown>>, done?: string) => { await act(api(`/chats/${encodeURIComponent(c.id)}`, "PATCH", body), done); void reload(); };
  const rows = (data ?? []).filter((c) => (!policy.length || policy.includes(c.policy)) && (!kind.length || kind.includes(c.kind)));
  const count = (f: (c: Chat) => boolean) => (data ?? []).filter(f).length;
  const open = data?.find((c) => c.id === openId);
  const [asking, setAsking] = useState<Chat[]>([]); // the chats shown in the question: only those change
  const answered = (data ?? []).filter((c) => c.policy !== "ignore" && c.kind !== "bot" && c.kind !== "channel");
  const toDraft = (data ?? []).filter((c) => c.policy === "auto"), toAuto = answered.filter((c) => c.policy === "draft");
  const all = async (policy: Policy, done: string) => { await act(api("/chats/policy", "POST", { policy, chats: asking.map((c) => c.id) }), done); void reload(); };
  const autoOff = overview && overview.settings.reply_mode !== "auto" && count((c) => c.policy === "auto") > 0;
  return (
    <>
      <PageHeader title="People and chats" description="Who Bobot answers and who it ignores. It suggests a choice for each chat. Yours always wins."
        actions={answered.length > 0 && <>
          {toDraft.length > 0 && <Button variant="outline" onClick={() => all("draft", "All chats: draft for me")}>Draft for me in all</Button>}
          {toAuto.length > 0 && <Button onClick={() => setAsking(toAuto)}>Reply automatically in all</Button>}
        </>} />
      <ConfirmDialog tone="primary" open={asking.length > 0} onOpenChange={(o) => { if (!o) setAsking([]); }} title={`Reply automatically in ${asking.length} more ${asking.length === 1 ? "chat" : "chats"}?`}
        description={`${asking.map((c) => c.title).join(", ")}. Replies go out under your name when every check passes, and people are not told that Bobot wrote them. Ignored chats stay ignored.`}
        confirmLabel="Reply automatically in all" onConfirm={() => all("auto", "All chats: reply automatically")} />
      {autoOff && (
        <Alert><Info /><AlertTitle>Automatic replies are off for everyone</AlertTitle>
          <AlertDescription>Chats set to automatic get a draft until you turn on automatic replies in Settings.</AlertDescription></Alert>
      )}
      {data?.length === 0 ? (
        <EmptyState icon={<Users />} title="No chats yet" action={<Button size="sm" onClick={() => act(api("/run/teams", "POST"), "Reading Teams")}>Read Teams</Button>}>Bobot lists your chats after it reads Teams.</EmptyState>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2">
            <FilterChip label="Answer" value={policy} onChange={setPolicy} options={(Object.keys(POLICY) as Policy[]).map((p) => ({ value: p, label: POLICY[p], count: count((c) => c.policy === p) }))} />
            <FilterChip label="Type" value={kind} onChange={setKind} options={Object.entries(KIND).map(([value, label]) => ({ value, label, count: count((c) => c.kind === value) })).filter((k) => k.count)} />
          </div>
          <Table>
            <TableHeader><TableRow><TableHead>Chat</TableHead><TableHead>Type</TableHead><TableHead>What Bobot does</TableHead><TableHead>Why</TableHead><TableHead className="text-right">Messages</TableHead><TableHead>Newest message</TableHead></TableRow></TableHeader>
            <TableBody>
              {rows.map((c) => (
                <TableRow key={c.id} className="cursor-pointer" data-state={c.id === openId ? "selected" : undefined}
                  onClick={(e) => { if (!(e.target as HTMLElement).closest("button, a, [role=option]") && !getSelection()?.toString()) setOpenId(c.id); }}>
                  <TableCell><button type="button" className="text-left" onClick={() => setOpenId(c.id)}><Person name={c.title} /></button></TableCell>
                  <TableCell>{KIND[c.kind] ?? c.kind}</TableCell>
                  <TableCell>
                    <Select value={c.policy} onValueChange={(v) => change(c, { policy: v }, `${c.title}: ${POLICY[v as Policy].toLowerCase()}`)}>
                      <SelectTrigger size="sm" className="w-48" aria-label={`What Bobot does with ${c.title}`}><SelectValue /></SelectTrigger>
                      <SelectContent>{(Object.keys(POLICY) as Policy[]).map((p) => <SelectItem key={p} value={p}>{POLICY[p]}</SelectItem>)}</SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell className="max-w-80 truncate text-muted-foreground" title={c.reason}>{c.reason}</TableCell>
                  <TableCell className="text-right">{c.messages.toLocaleString("en")}</TableCell>
                  <TableCell>{ago(c.last_ts / 1000)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
      <Sheet open={!!open} onOpenChange={(o) => { if (!o) setOpenId(null); }}>
        {open && <ChatSheet key={open.id} c={open} change={change} />}
      </Sheet>
    </>
  );
}

function ChatSheet({ c, change }: { c: Chat; change: (c: Chat, body: Partial<Record<string, unknown>>, done?: string) => Promise<void> }) {
  const { data } = useApi<Message[]>(`/messages?chat=${encodeURIComponent(c.id)}&limit=30`);
  const [relationship, setRelationship] = useState(c.relationship);
  const [tone, setTone] = useState(c.tone);
  return (
    <SheetContent size="lg">
      <SheetHeader><SheetTitle>{c.title}</SheetTitle><SheetDescription>{KIND[c.kind] ?? c.kind} · {c.messages} messages read, {c.mine} from you</SheetDescription></SheetHeader>
      <div className="flex flex-1 flex-col gap-5 overflow-auto px-6 py-4">
        <SettingRow title="Use files on this computer" description="Off: replies here use only Teams and Jira. On: agents may also look in your files, and the reply may mention what they find."
          control={<Switch checked={!!c.use_local} onCheckedChange={(v) => change(c, { use_local: v })} />} />
        <div className="flex flex-col gap-1.5"><Label htmlFor="rel">Who this is</Label><Textarea id="rel" rows={2} value={relationship} onChange={(e) => setRelationship(e.target.value)} /></div>
        <div className="flex flex-col gap-1.5"><Label htmlFor="tone">How you write here</Label><Textarea id="tone" rows={2} value={tone} onChange={(e) => setTone(e.target.value)} /></div>
        {data?.length ? <KeyValueList items={data.map((m) => ({ label: `${m.me ? "You" : m.who} · ${new Date(m.ts).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`, value: m.text, mono: false }))} />
          : <p className="text-sm text-muted-foreground">No messages read from this chat yet.</p>}
      </div>
      <SheetFooter>
        <Button variant="ghost" disabled={relationship === c.relationship && tone === c.tone} onClick={() => change(c, { relationship, tone }, "Saved")}>Save</Button>
        <Button disabled={!c.messages} onClick={async () => { if (await act(api("/drafts", "POST", { chat: c.id }), "Writing a draft")) location.hash = "#/replies"; }}>Draft a reply</Button>
      </SheetFooter>
    </SheetContent>
  );
}
