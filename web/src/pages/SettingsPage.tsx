import {
  Card, CardContent, CardDescription, CardHeader, CardTitle, ConfirmDialog, Input, PageHeader, Select, SelectContent, SelectItem, SelectTrigger, SelectValue, SettingRow, Switch, Textarea,
} from "@aies-application/scicom-design-system/components";
import { useState } from "react";
import { act, api, type Settings, useApi } from "../api";
import type { PageProps } from "../App";

type Data = { values: Settings; limits: Record<string, [number, number]>; choices: Record<string, string[]> };
const MODEL: Record<string, string> = { "": "Same as Claude model", opus: "Opus", sonnet: "Sonnet", haiku: "Haiku", fable: "Fable" };
const ENGINE: Record<string, string> = { claude: "Claude Code", codex: "Codex" };
const MODE: Record<string, string> = { off: "Off", draft: "Draft only", auto: "Automatic where allowed" };

export function SettingsPage({ refresh }: PageProps) {
  const { data, setData } = useApi<Data>("/settings");
  const [asking, setAsking] = useState(false);
  if (!data) return <PageHeader title="Settings" />;
  const v = data.values;
  const save = async (change: Settings) => { const out = await act(api<Settings>("/settings", "PUT", change)); setData({ ...data, values: out ?? { ...v } }); void refresh(); };
  const pick = (key: string, names: Record<string, string>, onPick?: (x: string) => void) => (
    <Select value={String(v[key]) || "same"} onValueChange={(x) => { const y = x === "same" ? "" : x; onPick ? onPick(y) : void save({ [key]: y }); }}>
      <SelectTrigger className="w-60"><SelectValue /></SelectTrigger>
      <SelectContent>{data.choices[key].map((c) => <SelectItem key={c} value={c || "same"}>{names[c] ?? c}</SelectItem>)}</SelectContent>
    </Select>
  );
  const number = (key: string, step = 1) => (
    <Input key={String(v[key])} type="number" className="w-24" min={data.limits[key][0]} max={data.limits[key][1]} step={step} defaultValue={String(v[key])}
      onBlur={(e) => { const x = Number(e.target.value); if (x !== v[key]) void save({ [key]: x }); }} />
  );
  const text = (key: string, hint: string) => (
    <Input key={String(v[key])} className="w-60" placeholder={hint} defaultValue={String(v[key])} onBlur={(e) => { const x = e.target.value.trim(); if (x !== v[key]) void save({ [key]: x }); }} />
  );
  const flag = (key: string) => <Switch checked={!!v[key]} onCheckedChange={(x) => save({ [key]: x })} />;
  const lines = (key: string) => (
    <Textarea key={String(v[key])} className="w-90" rows={3} defaultValue={(v[key] as string[]).join("\n")}
      onBlur={(e) => { const x = e.target.value.split("\n").map((s) => s.trim()).filter(Boolean); if (x.join("\n") !== (v[key] as string[]).join("\n")) void save({ [key]: x }); }} />
  );
  return (
    <>
      <PageHeader title="Settings" description="Changes are saved as you make them." />
      <Card>
        <CardHeader><CardTitle>Replies</CardTitle></CardHeader>
        <CardContent className="flex flex-col divide-y divide-border">
          <SettingRow title="Autopilot" description="Checks Teams during your working hours, and reads what is new on this computer, in Teams and in Jira." control={flag("autopilot")} />
          <SettingRow title="Replies" description="Automatic replies go only to chats you set to automatic, and only when every check passes. The rest stay drafts."
            control={pick("reply_mode", MODE, (x) => (x === "auto" ? setAsking(true) : void save({ reply_mode: x })))} />
          <SettingRow title="How sure Bobot must be" description="From 0.5 to 1. Below this, an automatic reply becomes a draft." control={number("min_confidence", 0.05)} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>What thinks</CardTitle><CardDescription>Bobot runs Claude Code or Codex with your own sign-in.</CardDescription></CardHeader>
        <CardContent className="flex flex-col divide-y divide-border">
          <SettingRow title="Engine" description="Learns, looks things up and writes. Chrome is always driven by Claude, whichever you choose." control={pick("engine", ENGINE)} />
          <SettingRow title="Claude model" description="Used for everything unless you choose otherwise." control={pick("model", MODEL)} />
          <SettingRow title="Codex model" description="Leave empty for the default of Codex." control={
            <Input key={String(v.codex_model)} className="w-60" defaultValue={String(v.codex_model)} placeholder="Default" onBlur={(e) => { if (e.target.value.trim() !== v.codex_model) void save({ codex_model: e.target.value.trim() }); }} />} />
          <SettingRow title="Model for the browser" description="It only carries fixed scripts to Teams, so a smaller model saves usage." control={pick("browser_model", MODEL)} />
          <SettingRow title="Agents for one reply" description="How many look things up side by side." control={number("swarm_size")} />
          <SettingRow title="Runs at once" description="More is faster and uses more memory." control={number("parallel")} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Teams</CardTitle></CardHeader>
        <CardContent className="flex flex-col divide-y divide-border">
          <SettingRow title="Check every" description="Minutes between checks. Each check opens a Chrome tab for about a minute." control={number("teams_poll_minutes")} />
          <SettingRow title="Working hours start" description="Hour of the day, Monday to Friday." control={number("work_start")} />
          <SettingRow title="Working hours end" description="Hour of the day." control={number("work_end")} />
          <SettingRow title="Messages for each chat" description="How far back the first read goes." control={number("teams_history")} />
          <SettingRow title="Notice new messages at once" description="Keep Teams open in a Chrome tab. Bobot looks at the unread count in its title, which costs nothing, and reads Teams only when it goes up. The timed check then runs every 30 minutes at most. Mac only."
            control={<Switch checked={Boolean(v.teams_watch)} onCheckedChange={(on) => void save({ teams_watch: on })} aria-label="Notice new messages at once" />} />
          <SettingRow title="Leave unread chats alone" description="Opening a chat marks it as read. On: the daily read skips unread chats. New messages in chats you answer are still opened." control={flag("teams_skip_unread_on_sync")} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>This computer</CardTitle><CardDescription>Passwords, keys, and personal papers such as bank statements and IDs are never read.</CardDescription></CardHeader>
        <CardContent className="flex flex-col divide-y divide-border">
          <SettingRow title="Folders to read" description="One on each line." control={lines("roots")} />
          <SettingRow title="Folders to leave out" description="One on each line." control={lines("exclude")} />
          <SettingRow title="More private words" description="Files and folders with these words in their name are never read." control={lines("private_words")} />
          <SettingRow title="Read again every" description="Minutes. Only files that changed are read." control={number("local_scan_minutes")} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>Connections</CardTitle></CardHeader>
        <CardContent className="flex flex-col divide-y divide-border">
          <SettingRow title="Jira" description={v.jira_site ? `${v.jira_email} on ${v.jira_site}` : "Connect it on the Jira page, under Replies to post."} control={flag("jira_enabled")} />
          <SettingRow title="Post sure Jira replies by itself" description="A reply is posted in your name ten minutes after Bobot wrote it, when an agent finished the work, Bobot read its result against your rules and found it complete, and nothing is left for you, such as a pull request to review. Every other reply still waits for your Post. Needs autopilot." control={flag("jira_post_auto")} />
          <SettingRow title="Move an issue in Jira when an agent starts" description="An issue that is still to do goes to its in-progress status once an agent works on it." control={flag("jira_move_started")} />
          <SettingRow title="Move an issue in Jira when its fix is live" description="The status it goes to once the fix is live and your reply about it is posted, such as Ready to Review (QA). Empty: never. Each issue is moved once, so when someone moves it back, that stands." control={text("jira_move_live", "Never")} />
          <SettingRow title="agent-agent" description="Shows the coding agents on this computer and lets you hand work to them." control={flag("agents_enabled")} />
        </CardContent>
      </Card>
      <ConfirmDialog tone="primary" open={asking} onOpenChange={setAsking} title="Let Bobot send without asking you?"
        description="In chats you set to automatic, replies go out under your name when every check passes. The people there are not told that Bobot wrote them."
        confirmLabel="Turn on automatic replies" onConfirm={() => save({ reply_mode: "auto" })} />
    </>
  );
}
