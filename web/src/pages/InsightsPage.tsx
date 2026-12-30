import { BarChart, BarList, ChartCard, EmptyState, Heatmap, PageHeader, SegmentedControl, StatCell, StatStrip } from "@aies-application/scicom-design-system/components";
import { ChartColumn } from "lucide-react";
import { useState } from "react";
import { useApi, useTab } from "../api";
import type { PageProps } from "../App";

type Ranked = { name: string; n: number; wait: number; days: number };
type Spread = { label: string; n: number }[];
type Insights = {
  talk: {
    from: number | null; messages: number; mine_total: number; mine: number[][]; theirs: number[][]; asks: Ranked[]; answers_me: Ranked[]; my_waits: Ranked[]; my_wait: number | null;
  };
  issues: { solved: number; median: number | null; spread: Spread; months: { month: string; n: number }[]; projects: Ranked[]; open: number; age: Spread };
};

const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const hour = (h: number) => `${h % 12 || 12}${h < 12 ? "am" : "pm"}`;
const HOURS = Array.from({ length: 24 }, (_, h) => hour(h));
const wait = (s: number) => (s < 60 ? "under 1 min" : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`);
const span = (d: number) => (d < 1 ? "under 1 day" : d < 1.5 ? "1 day" : `${Math.round(d)} days`);
const TOP = 8;

function busiest(grid: number[][]) {
  const day = grid.map((r) => r.reduce((a, b) => a + b, 0));
  const hours = HOURS.map((_, h) => grid.reduce((a, r) => a + r[h], 0));
  const top = (x: number[]) => x.indexOf(Math.max(...x));
  return day.some(Boolean) ? `${WEEK[top(day)]}, ${HOURS[top(hours)]}` : "None yet";
}

/** Ranked people or projects as bars, with every row in the table view. */
function Ranking({ title, description, rows, value, show, columns }: {
  title: string; description: string; rows: Ranked[]; value: (r: Ranked) => number; show?: (r: Ranked) => string; columns: [string, (r: Ranked) => string | number][];
}) {
  return (
    <ChartCard title={title} description={rows.length > TOP ? `${description} Top ${TOP} of ${rows.length}: the table has all.` : description}
      chart={rows.length ? <BarList items={rows.slice(0, TOP).map((r) => ({ label: r.name, value: value(r), display: show?.(r) }))} /> : <p className="text-sm text-muted-foreground">Not enough has been read yet.</p>}
      table={{ columns: columns.map(([c]) => c), rows: rows.map((r) => columns.map(([, get]) => get(r))) }} />
  );
}

export function InsightsPage(_: PageProps) {
  const [days, setDays] = useTab(["0", "30", "90", "365"]);
  const [whose, setWhose] = useState("mine");
  const { data } = useApi<Insights>(`/insights?days=${days}`, 60000);
  const range = <SegmentedControl aria-label="How far back" value={days} onValueChange={setDays} options={[{ value: "30", label: "30 days" }, { value: "90", label: "90 days" }, { value: "365", label: "1 year" }, { value: "0", label: "All" }]} />;
  const t = data?.talk, j = data?.issues;
  const since = t?.from ? new Date(t.from * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";
  const spreadTable = (rows: Spread, first: string) => ({ columns: [first, "Issues"], rows: rows.map((r) => [r.label, r.n]) });
  return (
    <>
      <PageHeader title="Insights" actions={range}
        description={t?.messages ? `Counted from the ${t.messages.toLocaleString("en")} Teams messages Bobot has read since ${since}, and your Jira issues. Bobot reads the newest messages of each chat, so older months are incomplete.` : "Counted from what Bobot has read in Teams and Jira."} />
      {t && j && !t.messages && !j.solved && !j.open && <EmptyState icon={<ChartColumn />} title="Nothing to count here">Choose a longer time, or read Teams and Jira on the Overview page.</EmptyState>}
      {t && j && (t.messages > 0 || j.solved > 0 || j.open > 0) && (
        <>
          <StatStrip>
            <StatCell label="Messages you wrote" value={t.mine_total} hint={`of ${t.messages.toLocaleString("en")} read`} />
            <StatCell label="Your busiest time" value={busiest(t.mine)} hint="day and hour" />
            <StatCell label="You usually answer in" value={t.my_wait === null ? "Unknown" : wait(t.my_wait)} hint="median, direct chats" />
            <StatCell label="Issues solved" value={j.solved} hint={`${j.open} still open`} />
            <StatCell label="An issue usually takes" value={j.median === null ? "Unknown" : span(j.median)} hint="median, raised to done" />
          </StatStrip>
          <ChartCard title="When you are active" description="Messages for each hour of the week, in this computer's time"
            legend={<SegmentedControl size="sm" aria-label="Whose messages" value={whose} onValueChange={setWhose} options={[{ value: "mine", label: "Yours" }, { value: "theirs", label: "Everyone else's" }]} />}
            chart={<Heatmap label={whose === "mine" ? "Your messages by weekday and hour" : "Messages from others by weekday and hour"} valueName="Messages" rows={WEEK} columns={HOURS} values={whose === "mine" ? t.mine : t.theirs} />}
            table={{ columns: ["Hour", ...WEEK], rows: HOURS.map((h, i) => [h, ...(whose === "mine" ? t.mine : t.theirs).map((r) => r[i])]) }} />
          <div className="grid gap-6 lg:grid-cols-3">
            <Ranking title="Who asks you the most" description="Questions in direct chats, and in groups when they name you." rows={t.asks} value={(r) => r.n} columns={[["Person", (r) => r.name], ["Questions", (r) => r.n]]} />
            <Ranking title="Who replies to you the most" description="Answers to your messages within a day." rows={t.answers_me} value={(r) => r.n}
              columns={[["Person", (r) => r.name], ["Replies", (r) => r.n], ["Usual wait", (r) => wait(r.wait)]]} />
            <Ranking title="How fast you answer" description="Median wait in direct chats, for people with 3 or more answers." rows={[...t.my_waits].sort((a, b) => a.wait - b.wait)} value={(r) => Math.max(1, r.wait / 60)} show={(r) => wait(r.wait)}
              columns={[["Person", (r) => r.name], ["Your usual wait", (r) => wait(r.wait)], ["Answers", (r) => r.n]]} />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <ChartCard title="How long your issues take" description="From raised to done, for issues assigned to you. Issues closed in bulk count up to the day they were closed."
              chart={<BarChart label="Solved issues by days from raised to done" data={j.spread.map((s) => ({ label: s.label.replace(" to ", "–").replace(" days", " d"), values: [s.n] }))} series={[{ name: "Issues", color: "primary" }]} />}
              table={spreadTable(j.spread, "Time to solve")} />
            <ChartCard title="Issues solved each month" description="The last 12 months"
              chart={<BarChart label="Issues solved each month" data={j.months.map((m) => ({ label: new Date(`${m.month}-02`).toLocaleDateString("en-GB", { month: "short" }), values: [m.n] }))} series={[{ name: "Issues", color: "primary" }]} />}
              table={{ columns: ["Month", "Issues"], rows: j.months.map((m) => [m.month, m.n]) }} />
            <Ranking title="Slowest projects" description="Median time to solve, for projects with 3 or more solved issues." rows={[...j.projects].sort((a, b) => b.days - a.days)} value={(r) => r.days} show={(r) => span(r.days)}
              columns={[["Project", (r) => r.name], ["Usual time", (r) => span(r.days)], ["Solved", (r) => r.n]]} />
            <ChartCard title="How old your open issues are" description={`${j.open} open issues assigned to you now, whatever time is chosen above`}
              chart={<BarChart label="Open issues by age" data={j.age.map((s) => ({ label: s.label.replace(" to ", "–").replace(" days", " d"), values: [s.n] }))} series={[{ name: "Issues", color: "primary" }]} />}
              table={spreadTable(j.age, "Age")} />
          </div>
        </>
      )}
    </>
  );
}
