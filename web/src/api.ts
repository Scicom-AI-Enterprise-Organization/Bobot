import { toast } from "@aies-application/scicom-design-system/components";
import { useCallback, useEffect, useRef, useState } from "react";

export type Source = "local" | "teams" | "jira";
export const SOURCE_NAME: Record<Source, string> = { local: "This computer", teams: "Teams", jira: "Jira" };

export type Run = { id: number; job: string; status: "running" | "done" | "failed"; detail: string; started: number; ended: number | null; calls: number; cost: number };
export type Settings = Record<string, string | number | boolean | string[] | number[]>;
export type Stats = { items: number; entities: number; edges: number; groups: number; newest: number | null };
export type Overview = {
  blocked: number; answers: number; needs: number; news: number; me: string; sources: Record<Source, Stats>; folders: number; kept_private: number; messages: number;
  drafts: Record<string, number>; chats: Record<string, number>; active: string[]; runs: Run[]; settings: Settings; working_hours: boolean; style: boolean;
};
export type Policy = "ignore" | "draft" | "auto";
export type Chat = {
  id: string; kind: string; title: string; muted: number; policy: Policy; policy_by: "you" | "bobot"; reason: string; use_local: number;
  relationship: string; tone: string; last_ts: number; messages: number; mine: number;
};
export type Message = { chat: string; ts: number; who: string; me: number; text: string; re: string };
export type Lookup = { question: string; source: string; answer: string; sure: boolean; facts: { fact: string; ref: string }[] };
export type Draft = {
  id: number; status: string; text: string; handed?: { task: number | null; status: string; note: string } | null; confidence: number; why: string; updated: number;
  trace: { found?: Lookup[]; problems?: string[]; handover?: { session: string; title: string; note: string } | null };
};
export type Group = "waiting" | "open" | "sent" | "aside";
export type InboxRow = { chat: string; title: string; kind: string; policy: Policy; group: Group; state: string; new: number; at: number; last: { ts: number; who: string; me: number; text: string } | null; reply: string };
export type InboxChat = { chat: string; title: string; policy: Policy; group: Group | null; state: string | null; new: number; messages: Message[]; draft: Draft | null; earlier: { id: number; text: string; updated: number }[] };
export type Agent = { name: string; num: number; agent: string; status: string; folder: string; model: string; goal: string };
export type Work = { task: number; session: string; title: string; status: string; note: string; given: number; started: number | null; ended: number | null };

// `bobot open` puts the key after the #, which browsers never send. Kept for this address only.
const takeKey = () => {
  const given = /^#key=([\w-]+)$/.exec(location.hash)?.[1];
  if (!given) return false;
  localStorage.setItem("bobot", given);
  history.replaceState(null, "", "#/");
  return true;
};
takeKey();
addEventListener("hashchange", () => { if (takeKey()) location.reload(); });
export const NO_KEY = "This browser does not have the key yet";
const KEY = localStorage.getItem("bobot") ?? "";

export async function api<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const r = await fetch(`/api${path}`, {
    method,
    headers: { "x-bobot": KEY, ...(body !== undefined ? { "content-type": "application/json" } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const out = await r.json().catch(() => ({ detail: "Bobot did not answer" }));
  if (r.status === 401) throw new Error(NO_KEY);
  if (!r.ok) throw new Error(typeof out.detail === "string" ? out.detail : "That did not work");
  return out as T;
}

/** A file from Bobot, such as a sound an agent made. */
export async function file(path: string): Promise<Blob> {
  const r = await fetch(`/api${path}`, { headers: { "x-bobot": KEY } });
  if (!r.ok) throw new Error(r.status === 401 ? NO_KEY : r.status === 404 ? "This file is not there any more" : "Could not load it");
  return r.blob();
}

/** Loads a path, again every `every` ms if given. The newest request wins. */
export function useApi<T>(path: string | null, every = 0) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const turn = useRef(0);
  const load = useCallback(async () => {
    if (!path) return;
    const mine = ++turn.current;
    try {
      const d = await api<T>(path);
      if (mine === turn.current) { setData(d); setError(""); }
    } catch (e) {
      if (mine === turn.current) setError((e as Error).message);
    }
  }, [path]);
  useEffect(() => {
    setData(null);
    void load();
    if (!every) return;
    const t = setInterval(() => { if (!document.hidden) void load(); }, every);
    return () => clearInterval(t);
  }, [load, every]);
  return { data, error, reload: load, setData };
}

/** The open tab of a page, kept in the address (#/replies/sent), so a link, a reload and Back keep it. The first one is the default. */
export function useTab<T extends string>(tabs: readonly T[]): [T, (tab: string) => void] {
  const [page] = useState(() => location.hash.split("/")[1] || "overview");
  const names = useRef(tabs);
  const read = () => { const t = location.hash.split("/")[2] as T; return names.current.includes(t) ? t : names.current[0]; };
  const [tab, setTab] = useState(read);
  useEffect(() => { // once: a listener that is replaced while the address changes misses that change
    const go = () => { if ((location.hash.split("/")[1] || "overview") === page) setTab(read()); };
    addEventListener("hashchange", go);
    return () => removeEventListener("hashchange", go);
  }, [page]);
  return [tab, (t) => { location.hash = t === tabs[0] ? `#/${page}` : `#/${page}/${t}`; }];
}

/** The open tab of one thing on a page, the third part of the address (#/jira/OPS-7/history). The first one is the default. */
export function useSubTab<T extends string>(tabs: readonly T[]): [T, (tab: string) => void] {
  const read = () => { const t = location.hash.split("/")[3] as T; return tabs.includes(t) ? t : tabs[0]; };
  const [tab, setTab] = useState(read);
  useEffect(() => {
    const go = () => setTab(read());
    addEventListener("hashchange", go);
    return () => removeEventListener("hashchange", go);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return [tab, (t) => { location.hash = location.hash.split("/").slice(0, 3).join("/") + (t === tabs[0] ? "" : `/${t}`); }];
}

/** Text that is not sent yet. It is kept on this computer until it is, so leaving the page does not lose it. */
export function useUnsent(name: string): [string, (text: string) => void] {
  const [text, setText] = useEdit(name);
  return [text ?? "", (t) => setText(t || null)];
}

/** The same for a text that Bobot wrote: null while the person has not changed it. */
export function useEdit(name: string): [string | null, (text: string | null) => void] {
  const key = `bobot-unsent-${name}`;
  const [text, setText] = useState(() => localStorage.getItem(key));
  return [text, (t) => { setText(t); if (t !== null) localStorage.setItem(key, t); else localStorage.removeItem(key); }];
}

/** The same, for many at once: read when a list opens, forgotten when it was sent. */
export const unsent = (name: string) => localStorage.getItem(`bobot-unsent-${name}`);
export const forget = (name: string) => localStorage.removeItem(`bobot-unsent-${name}`);

/** What follows the page in the address: 315 in #/agents/315. */
export function usePart(): string {
  const read = () => location.hash.split("/")[2] ?? "";
  const [part, setPart] = useState(read);
  useEffect(() => {
    const go = () => setPart(read());
    addEventListener("hashchange", go);
    return () => removeEventListener("hashchange", go);
  }, []);
  return part;
}

/** Runs an action. Only a failure pops up: what worked shows on the page itself. Returns undefined when it failed. */
export async function act<T>(work: Promise<T>): Promise<T | undefined> {
  try {
    return await work;
  } catch (e) {
    toast.error((e as Error).message);
  }
}

export const JOB_NAME: Record<string, string> = {
  first: "First read", local: "Read this computer", teams: "Read Teams", jira: "Read Jira", poll: "Check for new messages", style: "Learn your style", playground: "Playground", tickets: "Give issues to agents", answers: "Write Jira replies", check: "Check agents' results", chat: "Think an issue through", send: "Send a reply",
};
export const jobName = (job: string) => JOB_NAME[job] ?? JOB_NAME[job.split(" ")[0]] ?? job.charAt(0).toUpperCase() + job.slice(1);

export function ago(seconds: number | null | undefined) {
  if (!seconds) return "never";
  const s = Date.now() / 1000 - seconds;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(seconds * 1000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export const size = (b: number) => (b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.ceil(b / 1e3)} KB`);

/** A finished run's result is JSON: turn it into words. */
export function runDetail(r: Run) {
  if (r.status !== "done") return r.detail || "Starting";
  try {
    const words = (o: Record<string, unknown>): string[] => Object.entries(o).flatMap(([k, v]) =>
      v && typeof v === "object" ? words(v as Record<string, unknown>) : v === 0 || v === "" || v === null || v === false ? [] : [`${k.replaceAll("_", " ")} ${typeof v === "number" ? v.toLocaleString("en") : v}`]);
    return words(JSON.parse(r.detail)).join(" · ") || "Nothing new";
  } catch {
    return r.detail;
  }
}
