import type { ReactNode } from "react";

const PART = /\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>"'`]+[^\s<>"'`.,;:!?)\]*])|\*\*([^*\n]+)\*\*|`([^`\n]+)`/g;

/** Links, bold and code in one line. Built as elements, never as HTML: the text comes from agents. Only http and https addresses become links. */
function parts(line: string): ReactNode[] {
  const out: ReactNode[] = [];
  let at = 0;
  for (const m of line.matchAll(PART)) {
    out.push(line.slice(at, m.index));
    const href = m[2] ?? m[3];
    out.push(href ? <a key={m.index} className="break-all text-primary-text hover:underline" href={href} target="_blank" rel="noreferrer">{m[1] ?? href}</a>
      : m[4] ? <strong key={m.index}>{parts(m[4])}</strong> : <code key={m.index} className="font-mono text-xs">{m[5]}</code>);
    at = m.index + m[0].length;
  }
  return [...out, line.slice(at)];
}

export function RichText({ text }: { text: string }) {
  return (
    <>
      {text.split("\n").map((line, i) => {
        const item = /^(\s*)[-*] (.*)$/.exec(line), head = /^#{1,4} (.*)$/.exec(line);
        if (item) return <span key={i} className="flex gap-2" style={{ paddingLeft: `${Math.min(4, item[1].length / 2)}rem` }}><span aria-hidden>•</span><span className="min-w-0">{parts(item[2])}</span></span>;
        return <span key={i} className={head ? "block font-medium" : "block min-h-2"}>{parts(head ? head[1] : line)}</span>;
      })}
    </>
  );
}
