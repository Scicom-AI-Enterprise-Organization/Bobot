import {
  Alert, AlertDescription, Badge, Button, Card, CardContent, EmptyState, Input, PageHeader, SegmentedControl, Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, Table, TableBody, TableCell,
  TableHead, TableHeader, TableRow, Tabs, TabsContent, TabsCount, TabsList, TabsTrigger,
} from "@aies-application/scicom-design-system/components";
import { ChevronDown, ChevronRight, Folder, Lock, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { ago, api, size, type Source, SOURCE_NAME, useApi } from "../api";
import type { PageProps } from "../App";
import { Graph, type GraphData, TYPES } from "../Graph";

const SOURCES: Source[] = ["local", "teams", "jira"];
type Hit = { id: number; uri: string; kind: string; title: string; grp: string; mtime: number; text: string };
type Group = { grp: string; name: string; summary: string; items: number; newest: number; learned: number | null };
type Entity = { id: number; name: string; type: string; summary: string; links: { id: number; name: string; type: string; rel: string }[]; groups: { grp: string; name: string; summary: string }[] };
type Dir = { path: string; name: string; files: number; bytes: number; readable: number; private: number; newest: number };

export function KnowledgePage({ overview }: PageProps) {
  const start = location.hash.split("/")[2] as Source;
  const [source, setSource] = useState<Source>(SOURCES.includes(start) ? start : "local");
  return (
    <>
      <PageHeader title="Knowledge" description="Each source has its own knowledge base, in its own file. They are never mixed: a reply uses files on this computer only in chats where you allow it." />
      <Tabs value={source} onValueChange={(v) => setSource(v as Source)}>
        <TabsList>{SOURCES.map((s) => <TabsTrigger key={s} value={s}>{SOURCE_NAME[s]} <TabsCount>{(overview?.sources[s].items ?? 0).toLocaleString("en")}</TabsCount></TabsTrigger>)}</TabsList>
        {SOURCES.map((s) => <TabsContent key={s} value={s} className="pt-4"><Base source={s} /></TabsContent>)}
      </Tabs>
    </>
  );
}

function Base({ source }: { source: Source }) {
  const [view, setView] = useState("graph");
  const [entity, setEntity] = useState<number | null>(null);
  const [item, setItem] = useState<number | null>(null);
  const graph = useApi<GraphData>(view === "graph" ? `/kb/${source}/graph` : null);
  return (
    <div className="flex flex-col gap-4">
      <SegmentedControl className="self-start" aria-label="View" value={view} onValueChange={setView}
        options={[{ value: "graph", label: "Graph" }, { value: "groups", label: source === "teams" ? "Chats" : "Projects" }, ...(source === "local" ? [{ value: "folders", label: "Folders" }] : []), { value: "search", label: "Search" }]} />
      {view === "graph" && graph.data && <Graph data={graph.data} selected={entity} onSelect={setEntity} />}
      {view === "groups" && <Groups source={source} />}
      {view === "folders" && <Folders />}
      {view === "search" && <Find source={source} onOpen={setItem} />}
      <EntitySheet source={source} id={entity} onChange={setEntity} />
      <ItemSheet source={source} id={item} onClose={() => setItem(null)} />
    </div>
  );
}

function EntitySheet({ source, id, onChange }: { source: Source; id: number | null; onChange: (id: number | null) => void }) {
  const { data } = useApi<Entity>(id === null ? null : `/kb/${source}/entity/${id}`);
  return (
    <Sheet open={id !== null} onOpenChange={(o) => { if (!o) onChange(null); }}>
      <SheetContent>
        <SheetHeader><SheetTitle>{data?.name ?? "Loading"}</SheetTitle><SheetDescription>{data ? `${TYPES[data.type]?.label ?? data.type} · from ${SOURCE_NAME[source]}` : ""}</SheetDescription></SheetHeader>
        {data && (
          <div className="flex flex-1 flex-col gap-5 overflow-auto px-6 py-4 text-sm">
            <p>{data.summary || "No summary."}</p>
            <section className="flex flex-col gap-2">
              <h3 className="font-semibold">Linked to</h3>
              <ul className="flex flex-col gap-1">{data.links.map((l) => <li key={`${l.id}${l.rel}`}><Button variant="link" size="sm" onClick={() => onChange(l.id)}>{l.name}</Button> <span className="text-muted-foreground">{l.rel}</span></li>)}</ul>
            </section>
            <section className="flex flex-col gap-2">
              <h3 className="font-semibold">Found in</h3>
              {data.groups.map((g) => <div key={g.grp}><p className="font-medium">{g.name}</p><p className="text-text-2">{g.summary}</p></div>)}
            </section>
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}

function ItemSheet({ source, id, onClose }: { source: Source; id: number | null; onClose: () => void }) {
  const { data } = useApi<Hit>(id === null ? null : `/kb/${source}/item/${id}`);
  return (
    <Sheet open={id !== null} onOpenChange={(o) => { if (!o) onClose(); }}>
      <SheetContent size="lg">
        <SheetHeader><SheetTitle>{data?.title ?? "Loading"}</SheetTitle><SheetDescription className="break-all">{data?.uri}</SheetDescription></SheetHeader>
        <div className="flex-1 overflow-auto px-6 py-4"><pre className="font-mono text-xs whitespace-pre-wrap">{data?.text || "No text was read from this file."}</pre></div>
      </SheetContent>
    </Sheet>
  );
}

function Groups({ source }: { source: Source }) {
  const { data } = useApi<Group[]>(`/kb/${source}/groups`);
  if (data?.length === 0) return <EmptyState title="Nothing read yet">Use Read now on the Overview page.</EmptyState>;
  return (
    <Table>
      <TableHeader><TableRow><TableHead>Name</TableHead><TableHead>What Bobot learned</TableHead><TableHead className="text-right">Items</TableHead><TableHead>Newest</TableHead></TableRow></TableHeader>
      <TableBody>{data?.map((g) => (
        <TableRow key={g.grp}>
          <TableCell className="align-top font-medium">{g.name}</TableCell>
          <TableCell className="max-w-160 whitespace-normal text-text-2">{g.summary || <span className="text-muted-foreground">Not learned yet</span>}</TableCell>
          <TableCell className="text-right align-top">{g.items.toLocaleString("en")}</TableCell>
          <TableCell className="align-top">{ago(g.newest)}</TableCell>
        </TableRow>
      ))}</TableBody>
    </Table>
  );
}

function Folders() {
  const { data } = useApi<Dir[]>("/folders");
  if (data?.length === 0) return <EmptyState icon={<Folder />} title="No folders yet">Read this computer first.</EmptyState>;
  return (
    <Table>
      <TableHeader><TableRow><TableHead>Folder</TableHead><TableHead className="text-right">Files</TableHead><TableHead className="text-right">Size</TableHead><TableHead className="text-right">Read</TableHead><TableHead className="text-right">Kept private</TableHead><TableHead>Newest</TableHead></TableRow></TableHeader>
      <TableBody>{data?.map((d) => <FolderRow key={d.path} d={d} level={0} startOpen={data.length === 1} />)}</TableBody>
    </Table>
  );
}

const INDENT = ["pl-2", "pl-6", "pl-10", "pl-14", "pl-18", "pl-22", "pl-26", "pl-30"];

function FolderRow({ d, level, startOpen }: { d: Dir; level: number; startOpen?: boolean }) {
  const [open, setOpen] = useState(!!startOpen);
  const { data } = useApi<Dir[]>(open ? `/folders?parent=${encodeURIComponent(d.path)}` : null);
  return (
    <>
      <TableRow>
        <TableCell>
          <button type="button" aria-expanded={open} className={`flex items-center gap-2 ${INDENT[Math.min(level, INDENT.length - 1)]}`} onClick={() => setOpen(!open)}>
            {open ? <ChevronDown className="size-4 text-muted-foreground" /> : <ChevronRight className="size-4 text-muted-foreground" />}
            <Folder className="size-4 text-muted-foreground" />{level ? d.name : d.path}
          </button>
        </TableCell>
        <TableCell className="text-right">{d.files.toLocaleString("en")}</TableCell>
        <TableCell className="text-right">{size(d.bytes)}</TableCell>
        <TableCell className="text-right">{d.readable.toLocaleString("en")}</TableCell>
        <TableCell className="text-right">{d.private > 0 && <span className="inline-flex items-center gap-1"><Lock className="size-4 text-muted-foreground" />{d.private.toLocaleString("en")}</span>}</TableCell>
        <TableCell>{ago(d.newest)}</TableCell>
      </TableRow>
      {open && data?.map((c) => <FolderRow key={c.path} d={c} level={level + 1} />)}
    </>
  );
}

function Find({ source, onOpen }: { source: Source; onOpen: (id: number) => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (q.trim().length < 2) { setHits(null); return; }
    let live = true;
    const t = setTimeout(() => api<Hit[]>(`/kb/${source}/search?q=${encodeURIComponent(q)}`).then((h) => { if (live) { setHits(h); setError(""); } }, (e) => { if (live) setError(e.message); }), 250);
    return () => { live = false; clearTimeout(t); };
  }, [q, source]);
  return (
    <div className="flex flex-col gap-4">
      <Input type="search" aria-label={`Search ${SOURCE_NAME[source]}`} placeholder={`Search ${SOURCE_NAME[source]}`} value={q} onChange={(e) => setQ(e.target.value)} />
      {error && <Alert variant="destructive"><AlertDescription>{error}</AlertDescription></Alert>}
      {hits?.length === 0 && <EmptyState icon={<Search />} title="Nothing found">Try fewer or other words.</EmptyState>}
      {!!hits?.length && (
        <Card><CardContent className="flex flex-col divide-y divide-border">
          {hits.map((h) => (
            <div key={h.id} className="flex flex-col gap-1 py-3 text-sm first:pt-0 last:pb-0">
              <span className="flex flex-wrap items-center gap-2"><Button variant="link" size="sm" onClick={() => onOpen(h.id)}>{h.title}</Button><Badge variant="outline">{h.kind}</Badge><span className="text-xs text-muted-foreground">{source === "teams" ? "" : `${h.grp} · `}{ago(h.mtime)}</span></span>
              <span className="line-clamp-2 text-text-2">{h.text}</span>
            </div>
          ))}
        </CardContent></Card>
      )}
    </div>
  );
}
