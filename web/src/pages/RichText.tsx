import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@aies-application/scicom-design-system/components";
import type { ReactNode } from "react";

// In this order: picture, link, bare address, code, bold, struck out, italic with _ or *, and a character with a backslash before it
const PART = new RegExp([
  String.raw`(!\[[^\]\n]*\]\([^)\n]*\))`, String.raw`\[((?:\\.|[^\]\\\n])+)\]\(<?([^\s)>]+)>?[^)\n]*\)`, String.raw`(https?:\/\/[^\s<>"'${"`"}|]+[^\s<>"'${"`"}|.,;:!?)\]*])`, "`([^`\\n]+)`",
  String.raw`\*\*(?=\S)(.+?)\*\*`, String.raw`~~(?=\S)(.+?)~~`, String.raw`(?<![\w\\])_(?=\S)([^_\n]*[^\s_\\])_(?!\w)`, String.raw`(?<![\w*\\])\*(?=[^\s*])([^*\n]*[^\s*\\])\*(?![\w*])`, String.raw`\\([^\w\s])`,
].join("|"), "g");
/** A long address as something readable: a GitHub commit, pull request or branch by its name, anything else with its start and its end. The link itself is always whole. */
export const short = (address: string) => {
  const g = /^https?:\/\/github\.com\/[^/]+\/([^/]+)\/(commit|pull|tree|issues)\/([^/?#]+)\/?$/.exec(address);
  if (g) return g[2] === "commit" ? `${g[1]} commit ${g[3].slice(0, 7)}` : g[2] === "tree" ? `${g[1]} branch ${decodeURIComponent(g[3])}` : `${g[1]} #${g[3]}`;
  return address.length > 70 ? `${address.slice(0, 44)}…${address.slice(-22)}` : address;
};

/** One line. Built as elements, never as HTML: the text comes from agents and from Jira. Only http and https addresses become links. */
function parts(line: string): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of line.matchAll(PART)) {
    out.push(line.slice(at, m.index));
    const [all, picture, name, to, bare, code, bold, struck, under, star, escaped] = m, key = m.index, href = to ?? bare;
    out.push(picture ? <span key={key} className="text-muted-foreground italic">(picture)</span>
      : href ? (/^https?:\/\//.test(href) ? <a key={key} className="break-all text-primary-text hover:underline" href={href} title={href} target="_blank" rel="noreferrer">{!name || name === href ? short(href) : /^https?:/.test(name) ? short(name) : parts(name)}</a> : <span key={key}>{parts(name)}</span>)
      : code ? <code key={key} className="font-mono text-xs">{code}</code>
      : bold ? <strong key={key}>{parts(bold)}</strong> : struck ? <s key={key}>{parts(struck)}</s> : under || star ? <em key={key}>{parts(under || star)}</em> : escaped);
    at = m.index + all.length;
  }
  return [...out, line.slice(at)];
}

const pipes = (s: string) => (s.match(/(?<!\\)\|/g) ?? []).length;
const cells = (row: string) => row.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "").split(/(?<!\\)\|/).map((c) => c.trim());
const RULER = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

/** The table that starts at line `i`, and the line after it. A cell can go over several lines: a row ends when it has all its cells. */
function table(lines: string[], i: number): [ReactNode, number] {
  const head = cells(lines[i]), rows: string[][] = [];
  let at = i + 2;
  while (at < lines.length && lines[at].trimStart().startsWith("|")) {
    let row = lines[at++];
    while (at < lines.length && (pipes(row) < head.length + 1 || !/\|\s*$/.test(row)) && !(lines[at].trimStart().startsWith("|") && pipes(lines[at]) > head.length)) row += `\n${lines[at++]}`;
    rows.push(cells(row));
  }
  return [(
    <div key={i} className="my-2 overflow-x-auto border border-border">
      <Table>
        <TableHeader><TableRow>{head.map((c, n) => <TableHead key={n}>{parts(c.replace(/^\*\*(.*)\*\*$/, "$1"))}</TableHead>)}</TableRow></TableHeader>
        <TableBody>{rows.map((r, n) => <TableRow key={n}>{head.map((_, c) => <TableCell key={c} className="align-top break-words whitespace-normal"><RichText text={r[c] ?? ""} /></TableCell>)}</TableRow>)}</TableBody>
      </Table>
    </div>
  ), at];
}

const HEAD = ["mt-3 text-lg font-semibold text-foreground", "mt-3 text-base font-semibold text-foreground", "mt-2 font-semibold text-foreground", "mt-1 font-medium text-foreground"];

/** Other people's words that were quoted to an agent, between <name> and </name>. Lines that start with + or - are shown as added and removed. */
function quoted(name: string, lines: string[], key: number): ReactNode {
  if (!lines.filter((l) => l.trim()).every((l) => /^[+-] /.test(l))) return (
    <div key={key} className="my-2 border border-border">
      <div className="border-b border-border bg-muted px-3 py-1 text-xs text-muted-foreground">Quoted: {name}</div>
      <div className="px-3 py-2"><RichText text={lines.join("\n")} /></div>
    </div>
  );
  return (
    <div key={key} className="my-2 border border-border">
      <div className="border-b border-border bg-muted px-3 py-1 text-xs text-muted-foreground">Quoted: {name}</div>
      <div className="flex flex-col font-mono text-xs">{lines.map((l, n) => {
        const mark = /^[+-] /.test(l) ? l[0] : "";
        return <div key={n} className={`px-3 py-0.5 break-words whitespace-pre-wrap ${mark === "+" ? "bg-good-fill/15" : mark === "-" ? "bg-bad-fill/15" : ""}`}>
          {mark && <><span aria-hidden>{mark === "+" ? "+ " : "− "}</span><span className="sr-only">{mark === "+" ? "Added: " : "Removed: "}</span></>}{mark ? l.slice(2) : l || " "}</div>;
      })}</div>
    </div>
  );
}

/** Markdown as agents and Jira write it: headings, lists, tables, code, quotes, links. `after` can put something under a line, such as a player for a sound file it names. */
export function RichText({ text, after }: { text: string; after?: (line: string) => ReactNode }) {
  const lines = text.replace(/\r/g, "").split("\n"), out: ReactNode[] = [];
  for (let i = 0; i < lines.length; ) {
    const line = lines[i].trimEnd(), fence = /^\s*(```|~~~)\s*([\w+-]*)\s*$/.exec(line), tag = /^\s*<([a-z][\w-]*)>\s*$/.exec(line);
    if (fence) {
      let end = i + 1;
      while (end < lines.length && !new RegExp(`^\\s*${fence[1]}\\s*$`).test(lines[end])) end++;
      out.push(<div key={i} className="my-2 border border-border">
        {fence[2] && <div className="border-b border-border bg-muted px-3 py-1 font-mono text-xs text-muted-foreground">{fence[2]}</div>}
        <pre className="max-w-full overflow-x-auto bg-background p-3 font-mono text-xs">{lines.slice(i + 1, end).join("\n")}</pre></div>);
      i = end + 1;
      continue;
    }
    const close = tag ? lines.findIndex((l, n) => n > i && l.trim() === `</${tag[1]}>`) : -1;
    if (tag && close > i) {
      out.push(quoted(tag[1], lines.slice(i + 1, close), i));
      i = close + 1;
      continue;
    }
    if (pipes(line) > 1 && line.trimStart().startsWith("|") && lines[i + 1]?.includes("|") && RULER.test(lines[i + 1])) {
      const [node, next] = table(lines, i);
      out.push(node); i = next;
      continue;
    }
    const head = /^\s*(#{1,6})\s+(.*?)\s*#*$/.exec(line), item = /^(\s*)(?:[-*+•]|(\d+)\\?[.)])\s+(?:\[([ xX])\]\s+)?(.*)$/.exec(line), quote = /^\s*>\s?(.*)$/.exec(line), run = /^\s*`?!\s+(\S.*?)`?$/.exec(line);
    out.push(/^\s*(-{3,}|\*{3,}|_{3,})$/.test(line) ? <hr key={i} className="my-3 border-border" />
      : head ? <div key={i} role="heading" aria-level={Math.min(6, head[1].length + 2)} className={HEAD[Math.min(3, head[1].length - 1)]}>{parts(head[2])}</div>
      : run ? <code key={i} className="my-1 block border border-border bg-background px-3 py-1.5 font-mono text-xs break-all text-foreground" title="A command to run in a terminal">{run[1]}</code>
      : item ? <span key={i} className="flex gap-2 py-0.5" style={{ paddingLeft: `${Math.min(4, item[1].length / 2)}rem` }}>
          <span className="shrink-0 tabular-nums text-muted-foreground" aria-hidden={!item[2] && !item[3]}>{item[3] ? (item[3] === " " ? "☐" : "☑") : item[2] ? `${item[2]}.` : "•"}</span>
          {item[3] && <span className="sr-only">{item[3] === " " ? "To do: " : "Done: "}</span>}<span className="min-w-0">{parts(item[4])}</span></span>
      : quote ? <span key={i} className="block border-l-2 border-border pl-3 text-muted-foreground">{parts(quote[1])}</span>
      : <span key={i} className="block min-h-2">{parts(line)}</span>);
    const more = after?.(line);
    if (more) out.push(<div key={`after${i}`}>{more}</div>);
    i++;
  }
  return <>{out}</>;
}

/** The same text without its marks, for a preview of a line or two. */
export const plainText = (text: string) => text.split("\n").filter((l) => !/^\s*```/.test(l) && !(l.includes("-") && RULER.test(l))).map((l) => l
  .replace(/!\[[^\]]*\]\([^)]*\)/g, "(picture)").replace(/\[((?:\\.|[^\]\\])+)\]\([^)]*\)/g, "$1").replace(/^\s*(#{1,6}|>)\s+/, "").replace(/\*\*(.+?)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1")
  .replace(/(?<![\w\\])_([^_]+)_(?!\w)/g, "$1").replace(/^\s*\|\s*|\s*\|\s*$/g, "").replace(/\s*(?<!\\)\|\s*/g, " · ").replace(/\\([^\w\s])/g, "$1").trimEnd()).join("\n");
