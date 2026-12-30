import { Button, ButtonGroup, EmptyState } from "@aies-application/scicom-design-system/components";
import { forceCollide, forceLink, forceManyBody, forceSimulation, forceX, forceY, type SimulationNodeDatum } from "d3-force";
import { Minus, Plus, Scan, Waypoints } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

export type GraphData = { nodes: { id: number; name: string; type: string; summary: string; links: number }[]; edges: { src: number; dst: number; rel: string }[]; total: number };
type Node = GraphData["nodes"][number] & SimulationNodeDatum & { r: number };
type Link = { source: Node; target: Node; rel: string };

/** Each type has a colour and is named in the legend and in every node's label for screen readers. */
export const TYPES: Record<string, { label: string; fill: string; bg: string }> = {
  person: { label: "Person", fill: "fill-series-2", bg: "bg-series-2" },
  project: { label: "Project", fill: "fill-series-1", bg: "bg-series-1" },
  technology: { label: "Technology", fill: "fill-series-3", bg: "bg-series-3" },
  system: { label: "System", fill: "fill-series-4", bg: "bg-series-4" },
  topic: { label: "Topic", fill: "fill-muted-foreground", bg: "bg-muted-foreground" },
  team: { label: "Team or company", fill: "fill-foreground", bg: "bg-foreground" },
};
TYPES.company = TYPES.team;
const W = 1240, H = 480;

export function Graph({ data, selected, onSelect }: { data: GraphData; selected: number | null; onSelect: (id: number) => void }) {
  const svg = useRef<SVGSVGElement>(null);
  const [view, setView] = useState({ x: 0, y: 0, k: 1 });
  const [hover, setHover] = useState<number | null>(null);
  const drag = useRef<{ x: number; y: number } | null>(null);
  const { nodes, links } = useMemo(() => {
    const nodes: Node[] = data.nodes.map((n) => ({ ...n, r: 5 + Math.min(17, Math.sqrt(n.links) * 3) }));
    const by = new Map(nodes.map((n) => [n.id, n]));
    const links = data.edges.map((e) => ({ source: by.get(e.src)!, target: by.get(e.dst)!, rel: e.rel })) as Link[];
    // Settled before it is drawn, so nothing moves under the pointer
    forceSimulation(nodes)
      .force("link", forceLink<Node, Link>(links).distance(70).strength(0.35))
      .force("charge", forceManyBody().strength(-190))
      .force("x", forceX(W / 2).strength(0.05)).force("y", forceY(H / 2).strength(0.1))
      .force("collide", forceCollide<Node>((n) => n.r + 9))
      .stop().tick(260);
    return { nodes, links };
  }, [data]);
  const fit = () => {
    if (!nodes.length) return;
    const xs = nodes.map((n) => n.x!), ys = nodes.map((n) => n.y!);
    const [x0, x1, y0, y1] = [Math.min(...xs) - 60, Math.max(...xs) + 60, Math.min(...ys) - 40, Math.max(...ys) + 40];
    const k = Math.min(W / (x1 - x0), H / (y1 - y0), 2);
    setView({ k, x: W / 2 - (k * (x0 + x1)) / 2, y: H / 2 - (k * (y0 + y1)) / 2 });
  };
  useEffect(fit, [nodes]);
  const zoom = (f: number, cx = W / 2, cy = H / 2) => setView((v) => {
    const k = Math.max(0.2, Math.min(5, v.k * f));
    return { k, x: cx - ((cx - v.x) * k) / v.k, y: cy - ((cy - v.y) * k) / v.k };
  });
  const at = (e: { clientX: number; clientY: number }) => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse());
    return { x: p.x, y: p.y };
  };
  useEffect(() => { // React's own wheel listener cannot stop the page from scrolling
    const el = svg.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); const p = at(e); zoom(Math.exp(-e.deltaY / 200), p.x, p.y); } };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [nodes]);
  const focus = hover ?? selected;
  const near = useMemo(() => {
    const s = new Set<number>();
    if (focus !== null) for (const l of links) { if (l.source.id === focus) s.add(l.target.id); if (l.target.id === focus) s.add(l.source.id); }
    return s;
  }, [focus, links]);
  if (!nodes.length) return <EmptyState icon={<Waypoints />} title="No graph yet">Read this source first. Bobot then links the people, projects and topics it finds.</EmptyState>;
  const lit = (id: number) => focus === null || id === focus || near.has(id);
  const big = new Set([...nodes].sort((a, b) => b.links - a.links).slice(0, Math.round(16 * Math.max(1, view.k * view.k))).map((n) => n.id));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-4 text-xs text-muted-foreground">
        {Object.entries(TYPES).filter(([k]) => k !== "company").map(([k, t]) => (
          <span key={k} className="flex items-center gap-1.5"><span className={`size-2 rounded-full ${t.bg}`} />{t.label}</span>
        ))}
        <span className="ml-auto">{nodes.length} of {data.total.toLocaleString("en")} shown · hold ⌘ and scroll to zoom</span>
        <ButtonGroup>
          <Button variant="outline" size="icon" aria-label="Zoom out" onClick={() => zoom(0.75)}><Minus /></Button>
          <Button variant="outline" size="icon" aria-label="Zoom in" onClick={() => zoom(1.33)}><Plus /></Button>
          <Button variant="outline" size="icon" aria-label="Fit the graph" onClick={fit}><Scan /></Button>
        </ButtonGroup>
      </div>
      <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="h-120 w-full touch-none rounded-md border border-border bg-surface-2 select-none" role="group" aria-label="Knowledge graph"
        onPointerDown={(e) => { if (e.target === svg.current) { drag.current = at(e); svg.current!.setPointerCapture(e.pointerId); } }}
        onPointerMove={(e) => { if (drag.current) { const p = at(e), d = drag.current; drag.current = p; setView((v) => ({ ...v, x: v.x + p.x - d.x, y: v.y + p.y - d.y })); } }}
        onPointerUp={() => { drag.current = null; }}>
        <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
          {links.map((l, i) => {
            const on = focus !== null && (l.source.id === focus || l.target.id === focus);
            return <line key={i} x1={l.source.x} y1={l.source.y} x2={l.target.x} y2={l.target.y} vectorEffect="non-scaling-stroke"
              className={on ? "stroke-primary" : focus === null ? "stroke-border-strong opacity-60" : "stroke-border opacity-30"} />;
          })}
          {nodes.map((n) => (
            <g key={n.id} transform={`translate(${n.x} ${n.y})`} className={`cursor-pointer outline-none ${lit(n.id) ? "" : "opacity-20"}`} tabIndex={0} role="button"
              aria-label={`${n.name}, ${TYPES[n.type]?.label ?? n.type}, ${n.links} links`} aria-pressed={selected === n.id}
              onClick={() => onSelect(n.id)} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onSelect(n.id); } }}
              onPointerEnter={() => setHover(n.id)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(n.id)} onBlur={() => setHover(null)}>
              <circle r={n.r} className={`${TYPES[n.type]?.fill ?? "fill-muted-foreground"} ${n.id === focus ? "stroke-ring" : "stroke-card"}`} strokeWidth={n.id === focus ? 3 : 1.5} />
              {(big.has(n.id) || n.id === focus || near.has(n.id)) && (
                <text y={n.r + 12 / view.k} textAnchor="middle" fontSize={12 / view.k} strokeWidth={3 / view.k} paintOrder="stroke" className="fill-foreground stroke-surface-2">
                  {n.name.length > 28 ? `${n.name.slice(0, 27)}…` : n.name}
                </text>
              )}
            </g>
          ))}
        </g>
      </svg>
    </div>
  );
}
