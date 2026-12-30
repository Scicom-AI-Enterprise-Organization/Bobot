import { Button, Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle, EmptyState, FieldHint, Label, PageHeader, Textarea } from "@aies-application/scicom-design-system/components";
import { PenLine } from "lucide-react";
import { useState } from "react";
import { act, ago, api, useApi } from "../api";
import type { PageProps } from "../App";
import { Playground } from "./Playground";

type Style = Record<string, unknown> & { examples: { situation: string; reply: string }[]; from_messages?: number; learned?: number; edited?: number };
const TEXTS = [["summary", "In short"], ["tone", "Tone"], ["length", "Length"], ["punctuation", "Capitals and punctuation"]] as const;
const LISTS = [["languages", "Languages"], ["habits", "Habits"], ["greetings", "Greetings"], ["common_phrases", "Phrases you use"], ["avoid", "Never write"]] as const;

export function StylePage({ overview }: PageProps) {
  const { data, reload } = useApi<Style | null>("/style");
  const [edit, setEdit] = useState<Record<string, string>>({});
  const busy = overview?.active.includes("style");
  const learn = () => act(api("/run/style", "POST"), "Learning from your messages");
  if (!data) {
    return (
      <>
        <PageHeader title="Your style" />
        <EmptyState icon={<PenLine />} title="Your style is not learned yet" action={<Button size="sm" disabled={busy} onClick={learn}>Learn it now</Button>}>Bobot needs at least 15 messages you wrote in Teams.</EmptyState>
      </>
    );
  }
  const value = (k: string) => edit[k] ?? (Array.isArray(data[k]) ? (data[k] as string[]).join("\n") : String(data[k] ?? ""));
  const save = async () => {
    const lists = new Set<string>(LISTS.map(([k]) => k));
    const body = Object.fromEntries(Object.entries(edit).map(([k, v]) => [k, lists.has(k) ? v.split("\n").map((s) => s.trim()).filter(Boolean) : v]));
    if (await act(api("/style", "PUT", body), "Saved")) { setEdit({}); void reload(); }
  };
  return (
    <>
      <PageHeader title="Your style" meta={`Learned from ${data.from_messages ?? 0} of your messages, ${ago(data.learned)}${data.edited ? " · edited by you" : ""}`}
        description="Every reply is written with this. Change anything that does not sound like you."
        actions={<><Button variant="outline" disabled={busy} onClick={learn}>Learn again</Button><Button disabled={!Object.keys(edit).length} onClick={save}>Save changes</Button></>} />
      <Playground unsaved={Object.keys(edit).length > 0} />
      <div className="grid gap-page-gap lg:grid-cols-2">
        <Card>
          <CardHeader><CardTitle>How you write</CardTitle></CardHeader>
          <CardContent className="flex flex-col gap-4">
            {TEXTS.map(([k, label]) => <div key={k} className="flex flex-col gap-1.5"><Label htmlFor={k}>{label}</Label><Textarea id={k} rows={3} value={value(k)} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} /></div>)}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Words and habits</CardTitle><CardDescription>One on each line</CardDescription></CardHeader>
          <CardContent className="flex flex-col gap-4">
            {LISTS.map(([k, label]) => <div key={k} className="flex flex-col gap-1.5"><Label htmlFor={k}>{label}</Label><Textarea id={k} rows={3} value={value(k)} onChange={(e) => setEdit({ ...edit, [k]: e.target.value })} /></div>)}
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader><CardTitle>Real examples</CardTitle><CardDescription>Copied from your messages</CardDescription><CardAction /></CardHeader>
        <CardContent><dl className="grid gap-4 text-sm lg:grid-cols-2">{data.examples?.map((x, i) => <div key={i}><dt className="text-muted-foreground">{x.situation}</dt><dd className="font-medium whitespace-pre-wrap">{x.reply}</dd></div>)}</dl><FieldHint>Learn again to pick new ones.</FieldHint></CardContent>
      </Card>
    </>
  );
}
