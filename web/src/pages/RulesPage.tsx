import { Badge, Button, Card, CardContent, EmptyState, Label, PageHeader, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, Switch, Textarea } from "@aies-application/scicom-design-system/components";
import { Scale } from "lucide-react";
import { useState } from "react";
import { act, api, useApi, useUnsent } from "../api";
import type { PageProps } from "../App";

type Rule = { id: number; text: string; scope: string; active: number };
const FOR: Record<string, string> = { work: "Work of agents", replies: "Replies Bobot writes", both: "Both" };

/** What the person always wants, for the agents that work for Bobot and for what Bobot writes. */
export function RulesPage(_: PageProps) {
  const { data, reload } = useApi<Rule[]>("/rules");
  const [text, setText] = useUnsent("rule");
  const [scope, setScope] = useState("work");
  const [edit, setEdit] = useState<number | null>(null);
  const put = async (r: Rule, change: Partial<{ active: boolean }>) => { await act(api(`/rules/${r.id}`, "PUT", { text: r.text, scope: r.scope, active: !!r.active, ...change })); void reload(); };
  const clear = () => { setText(""); setScope("work"); setEdit(null); };
  const save = async () => {
    const was = data?.find((r) => r.id === edit);
    if (await act(api(edit ? `/rules/${edit}` : "/rules", edit ? "PUT" : "POST", { text, scope, active: was ? !!was.active : true }), edit ? "Rule changed" : "Rule added")) clear();
    void reload();
  };
  return (
    <>
      <PageHeader title="Rules" description="What you always want. Agents get your rules with every piece of work and every message from Bobot. They are told to follow them; it is not a lock." />
      <Card>
        <CardContent className="flex flex-col gap-3">
          <Label htmlFor="rule">{edit ? "Change this rule" : "New rule"}</Label>
          <Textarea id="rule" rows={2} maxLength={500} value={text} placeholder="When you commit to a repository of team X, open a pull request" onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (text.trim()) void save(); } }} />
          <div className="flex flex-wrap items-center gap-3">
            <Label htmlFor="rule-for">For</Label>
            <Select value={scope} onValueChange={setScope}><SelectTrigger id="rule-for" className="w-56"><SelectValue /></SelectTrigger>
              <SelectContent>{Object.entries(FOR).map(([k, v]) => <SelectItem key={k} value={k}>{v}</SelectItem>)}</SelectContent></Select>
            <Button disabled={!text.trim()} onClick={save}>{edit ? "Save" : "Add rule"}</Button>
            {edit && <Button variant="ghost" onClick={clear}>Cancel</Button>}
          </div>
        </CardContent>
      </Card>
      {data?.length === 0 && <EmptyState icon={<Scale />} title="No rules yet">Add one above. It counts from the next piece of work or reply.</EmptyState>}
      {!!data?.length && (
        <ul className="flex flex-col divide-y divide-border border border-border bg-card">
          {data.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <Switch checked={!!r.active} onCheckedChange={(on) => put(r, { active: on })} aria-label={`Use this rule: ${r.text}`} />
              <p className={`min-w-60 flex-1 text-sm break-words ${r.active ? "" : "text-muted-foreground"}`}>{r.text}</p>
              <Badge variant="outline">{FOR[r.scope]}</Badge>
              <Button size="xs" variant="ghost" onClick={() => { setEdit(r.id); setText(r.text); setScope(r.scope); }}>Edit</Button>
              <Button size="xs" variant="ghost" onClick={async () => { await act(api(`/rules/${r.id}`, "DELETE"), "Rule removed"); if (edit === r.id) clear(); void reload(); }}>Remove</Button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
