import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@aies-application/scicom-design-system/components";
import type { ReactNode } from "react";

// In this order: picture, link, bare address, code, bold, struck out, italic with _ or *, and a character with a backslash before it
const PART = new RegExp([
  String.raw`(!\[[^\]\n]*\]\([^)\n]*\))`, String.raw`\[((?:\\.|[^\]\\\n])+)\]\(<?([^\s)>]+)>?[^)\n]*\)`, String.raw`(https?:\/\/[^\s<>"'${"`"}|]+[^\s<>"'${"`"}|.,;:!?)\]*])`, "`([^`\\n]+)`",
  String.raw`\*\*(?=\S)(.+?)\*\*`, String.raw`~~(?=\S)(.+?)~~`, String.raw`(?<![\w\\])_(?=\S)([^_\n]*[^\s_\\])_(?!\w)`, String.raw`(?<![\w*\\])\*(?=[^\s*])([^*\n]*[^\s*\\])\*(?![\w*])`, String.raw`\\([^\w\s])`,
].join("|"), "g");
const short = (address: string) => (address.length > 70 ? `${address.slice(0, 66)}…` : address);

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

/** Markdown as agents and Jira write it: headings, lists, tables, code, quotes, links. */
export function RichText({ text }: { text: string }) {
  const lines = text.replace(/\r/g, "").split("\n"), out: ReactNode[] = [];
  for (let i = 0; i < lines.length; ) {
    const line = lines[i].trimEnd(), fence = /^\s*```/.test(line);
    if (fence) {
      let end = i + 1;
      while (end < lines.length && !/^\s*```\s*$/.test(lines[end])) end++;
      out.push(<pre key={i} className="my-1 max-w-full overflow-x-auto border border-border bg-background p-3 font-mono text-xs">{lines.slice(i + 1, end).join("\n")}</pre>);
      i = end + 1;
      continue;
    }
    if (pipes(line) > 1 && line.trimStart().startsWith("|") && lines[i + 1]?.includes("|") && RULER.test(lines[i + 1])) {
      const [node, next] = table(lines, i);
      out.push(node); i = next;
      continue;
    }
    const head = /^\s*#{1,6}\s+(.*)$/.exec(line), item = /^(\s*)(?:[-*+•]|(\d+)\\?[.)])\s+(.*)$/.exec(line), quote = /^\s*>\s?(.*)$/.exec(line);
    out.push(/^\s*(-{3,}|\*{3,}|_{3,})$/.test(line) ? <hr key={i} className="my-2 border-border" />
      : head ? <span key={i} className="mt-1 block font-medium">{parts(head[1])}</span>
      : item ? <span key={i} className="flex gap-2" style={{ paddingLeft: `${Math.min(4, item[1].length / 2)}rem` }}><span className="tabular-nums" aria-hidden={!item[2]}>{item[2] ? `${item[2]}.` : "•"}</span><span className="min-w-0">{parts(item[3])}</span></span>
      : quote ? <span key={i} className="block border-l-2 border-border pl-3 text-muted-foreground">{parts(quote[1])}</span>
      : <span key={i} className="block min-h-2">{parts(line)}</span>);
    i++;
  }
  return <>{out}</>;
}

/** The same text without its marks, for a preview of a line or two. */
export const plainText = (text: string) => text.split("\n").filter((l) => !/^\s*```/.test(l) && !(l.includes("-") && RULER.test(l))).map((l) => l
  .replace(/!\[[^\]]*\]\([^)]*\)/g, "(picture)").replace(/\[((?:\\.|[^\]\\])+)\]\([^)]*\)/g, "$1").replace(/^\s*(#{1,6}|>)\s+/, "").replace(/\*\*(.+?)\*\*/g, "$1").replace(/`([^`]+)`/g, "$1")
  .replace(/(?<![\w\\])_([^_]+)_(?!\w)/g, "$1").replace(/^\s*\|\s*|\s*\|\s*$/g, "").replace(/\s*(?<!\\)\|\s*/g, " · ").replace(/\\([^\w\s])/g, "$1").trimEnd()).join("\n");
