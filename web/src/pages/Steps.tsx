import { Badge, TableCell, TableHead } from "@aies-application/scicom-design-system/components";


export type Pull = { number: number; url: string; state: string; isDraft: boolean; baseRefName: string; head: string; conflict: boolean; checks: "passed" | "failed" | "running" | "none"; failed: string[]; created: string; merged: string };
export type Live = { commit: string; url: string; checked: number; command: string; has: boolean | null; why?: string; by: { repo: string; commit: string; url: string; at: number } | null };
export type Branch = { repo: string; branch: string; url: string; commit: string; commit_url: string; open_url: string; live: Live | null; also: { name: string; url: string }[]; pulls: Pull[] | null; stale?: boolean };
export type Verdict = { complete: number; missing: string; person: string; rounds: number };
export type Issue = { id: number; key: string; title: string; status: string; type: string; priority: string; created?: string; assignee: string; project: string; url: string; updated: number; mine?: boolean; closed?: boolean;
  agent?: { task: number | null; session: string; status: string; note: string; why: string; ask?: string } | null; waiting?: { who: string; text: string; id: string } | null; reply?: ReplyNow;
  answer?: { status: string; stands: string; url: string; updated?: number } | null; code: Branch[]; check: Verdict | null };

/** Where the reply to an issue stands. Bobot works it out by one rule for every page. */
export type ReplyNow = { kind: "posted" | "waits" | "asked" | "aside" | "own" | "none" | "later"; at?: number; url?: string; who?: string };
const day = (t?: number) => (t ? new Date(t * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "");

type Tone = "good" | "info" | "warn" | "bad" | "default";
type Cell = { tone: Tone; label: string; href?: string; out?: boolean; title?: string } | { none: string };
export const STEPS = ["Agent", "Fix", "Pull request", "Checks", "Live", "Reply"] as const;

/** The pull request that says most about an issue: an open one, else a merged one. */
export const pullOf = (code: Branch[]) => { const all = code.flatMap((b) => b.pulls ?? []); return all.find((p) => p.state === "OPEN") ?? all.find((p) => p.state === "MERGED") ?? all[0]; };
export const mineInDates = (all: Issue[], from: string, until: string) => all.filter((i) => i.mine && !i.closed && (!from || (i.created ?? "").slice(0, 10) >= from) && (!until || (!!i.created && i.created.slice(0, 10) <= until)));

/** Nothing is left on it for the person: no agent is on it or stuck, no pull request waits, and the reply is posted or was not needed. */
export function settled(i: Issue) {
  const a = i.agent?.status ?? "", r = i.answer?.status ?? "";
  return !["todo", "doing", "blocked", "person"].includes(a) && !(i.check && !i.check.complete) && pullOf(i.code)?.state !== "OPEN" && (["posted", "skipped"].includes(r) || (a === "done" && r === "none"));
}

/** One issue as six steps, from the agent to the reply. Each says where it stands and links to the thing itself. */
export function cells(i: Issue): Cell[] {
  const a = i.agent, pr = pullOf(i.code), b = i.code.find((x) => pr && x.pulls?.includes(pr)) ?? i.code[0], page = `#/jira/${i.key}`, live = (b?.live ? b : i.code.find((x) => x.live))?.live;
  const agent: Cell = !a ? { none: "Not given to an agent" }
    : a.status === "person" ? { tone: "warn", label: "Needs you", href: page, title: a.why }
    : a.status === "blocked" ? { tone: "warn", label: "Waits for you", href: `#/agents/${a.task}`, title: a.ask ? `${a.session} asks: ${a.ask}` : `${a.session} waits for your answer` }
    : a.status !== "done" ? { tone: "info", label: a.status === "todo" ? "To start" : "Working", href: `#/agents/${a.task}`, title: a.status === "todo" ? `${a.session} has it and has not started` : `${a.session} works on it` }
    : i.check && !i.check.complete ? { tone: "warn", label: "Not complete", href: page, title: `${a.session}: ${i.check.missing}` }
    : { tone: "good", label: i.check ? "Checked" : "Finished", href: `#/agents/${a.task}`, title: i.check ? `${a.session} finished, and Bobot read the result against your rules: complete` : `${a.session} finished` };
  const fix: Cell = b ? { tone: "good", label: b.commit, href: b.commit_url, out: true, title: `Pushed on ${b.branch}` }
    : a?.status === "done" ? { tone: "default", label: "No code", href: page, title: "The agent finished without a branch" } : { none: "No branch yet" };
  const pull: Cell = pr ? { tone: pr.state === "MERGED" ? "good" : pr.state === "CLOSED" ? "default" : pr.conflict ? "bad" : "info", href: pr.url, out: true, title: pr.conflict && pr.state === "OPEN" ? `It conflicts with ${pr.baseRefName}` : `Into ${pr.baseRefName}`,
    label: `#${pr.number} ${pr.state === "MERGED" ? "merged" : pr.state === "CLOSED" ? "closed" : pr.conflict ? "conflict" : pr.isDraft ? "draft" : "open"}` }
    : !b ? { none: "No pull request yet" } : b.pulls === null ? { tone: "default", label: "Not known", title: "GitHub did not answer" } : { tone: "default", label: "None", href: b.open_url, out: true, title: "No pull request for this branch. Open one on GitHub" };
  const checks: Cell = pr?.state === "MERGED" ? { tone: "good", label: "Merged", title: "Checked before it was merged" } : !pr || pr.state !== "OPEN" ? { none: "No checks yet" }
    : pr.checks === "none" ? { tone: "default", label: pr.conflict ? "Not started" : "None", title: pr.conflict ? "Checks do not start while it conflicts" : "No checks ran on it" }
    : { tone: pr.checks === "passed" ? "good" : pr.checks === "failed" ? "bad" : "info", label: pr.checks === "passed" ? "Passed" : pr.checks === "failed" ? "Failed" : "Running", href: `${pr.url}/checks`, out: true, title: pr.failed.join(", ") };
  const lives: Cell = !b ? { none: "Nothing to put live yet" } : !live ? { tone: "default", label: "No check", href: page, title: "Bobot has no way to ask production for this one" }
    : live.has ? { tone: "good", label: "Live", href: live.url, out: true, title: "Asked of the running service" }
    : live.has === false ? { tone: "warn", label: "Not live", href: page, title: "Production runs a version without this fix" } : { tone: "default", label: "Not known", href: page, title: live.why || "Production did not answer" };
  const r: ReplyNow = i.reply ?? { kind: "later" };
  const reply: Cell = r.kind === "posted" ? { tone: "good", label: "Posted", href: r.url, out: true, title: `Posted from Bobot, ${day(r.at)}` } : r.kind === "waits" ? { tone: "warn", label: "Post it", href: page, title: "A reply waits for your click" }
    : r.kind === "asked" ? { tone: "warn", label: "Asked", href: page, title: `${r.who || "Someone"} asked you in Jira, and no reply is written yet` }
    : r.kind === "own" ? { tone: "good", label: "You commented", href: r.url, out: true, title: `Your own comment in Jira, ${day(r.at)}` }
    : r.kind === "aside" ? { tone: "default", label: "Put aside", title: "You put the reply aside" }
    : r.kind === "none" ? { tone: "default", label: "Not needed", href: page, title: "Bobot found nothing new to tell in Jira" } : { none: "No reply written" };
  return [agent, fix, pull, checks, lives, reply];
}

/** The six steps of one issue on one line, each a link to the thing itself: the proof at a glance. */
export function StepLine({ i }: { i: Issue }) {
  return <dl className="flex flex-wrap gap-x-5 gap-y-2 text-sm">{cells(i).map((c, n) => (
    <div key={STEPS[n]} className="flex items-center gap-2"><dt className="text-muted-foreground">{STEPS[n]}</dt>
      <dd>{"none" in c ? <span className="text-muted-foreground" title={c.none}><span aria-hidden>–</span><span className="sr-only">{c.none}</span></span>
        : c.href ? <a href={c.href} title={c.title} {...(c.out ? { target: "_blank", rel: "noreferrer" } : {})}><Badge variant={c.tone} dot>{c.label}</Badge></a>
        : <span title={c.title}><Badge variant={c.tone} dot>{c.label}</Badge></span>}</dd></div>))}</dl>;
}

export const StepHeads = () => <>{STEPS.map((s) => <TableHead key={s}>{s}</TableHead>)}</>;

export function StepCells({ i }: { i: Issue }) {
  return <>{cells(i).map((c, n) => (
    <TableCell key={STEPS[n]} className="whitespace-nowrap">
      {"none" in c ? <span className="text-muted-foreground" title={c.none}><span aria-hidden>–</span><span className="sr-only">{c.none}</span></span>
        : c.href ? <a href={c.href} title={c.title} {...(c.out ? { target: "_blank", rel: "noreferrer" } : {})}><Badge variant={c.tone} dot>{c.label}</Badge></a>
        : <span title={c.title}><Badge variant={c.tone} dot>{c.label}</Badge></span>}
    </TableCell>))}</>;
}
