import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, SegmentedControl } from "@aies-application/scicom-design-system/components";
import { FastForward, Pause, Play, Rewind, Volume2 } from "lucide-react";
import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";
import { file, size } from "../api";

export type Clip = { id: string; name: string; said: string; where: string; size: number; seconds: number | null; kind: string; at: number | null; made: number; task?: number; session?: string };
const made = (t: number) => `made ${new Date(t * 1000).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}`;
type Loaded = { url: string; shape: string | null; seconds: number };
const AT_ONCE = 12_000_000; // bigger files are loaded when asked for
const BARS = 700, STEP = 2;
const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
const loaded = new Map<string, Promise<Loaded>>(); // a clip named twice on a page is fetched and drawn once
let sounding: HTMLAudioElement | null = null; // one clip plays at a time

/** The outline of a sound as one closed line: the loudest and the quietest point of each slice of time, stretched so a quiet clip is still readable. */
function outline(data: AudioBuffer): string {
  const all = Array.from({ length: data.numberOfChannels }, (_, c) => data.getChannelData(c)), per = Math.max(1, Math.floor(data.length / BARS));
  const top: number[] = [], low: number[] = [];
  let peak = 0.01;
  for (let b = 0; b < BARS; b++) {
    let hi = 0, lo = 0;
    for (const ch of all) for (let i = b * per, end = Math.min(data.length, i + per); i < end; i++) { const v = ch[i]; if (v > hi) hi = v; else if (v < lo) lo = v; }
    top.push(hi); low.push(lo); peak = Math.max(peak, hi, -lo);
  }
  const y = (v: number) => (50 - Math.max(-1, Math.min(1, v / peak)) * 48).toFixed(1);
  return `M0 50${top.map((v, x) => `L${x} ${y(Math.max(v, 0.012 * peak))}`).join("")}L${BARS} 50${low.map((v, x) => `L${BARS - 1 - x} ${y(Math.min(low[BARS - 1 - x], -0.012 * peak))}`).join("")}Z`;
}

/** The key travels in a header, which a sound address cannot carry: so the file is fetched once and played from memory. */
function load(path: string): Promise<Loaded> {
  let got = loaded.get(path);
  if (!got) {
    got = file(path).then(async (blob) => {
      const url = URL.createObjectURL(blob);
      try {
        const data = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await blob.arrayBuffer());
        return { url, shape: outline(data), seconds: data.duration };
      } catch {
        return { url, shape: null, seconds: 0 }; // a kind this browser cannot draw: it may still play it
      }
    });
    got.catch(() => loaded.delete(path));
    loaded.set(path, got);
  }
  return got;
}

/** One clip as its waveform. Press or drag on it to move, or use the arrow keys; the buttons go back and forward two seconds. */
export function Player({ task, clip }: { task: number; clip: Clip }) {
  const [asked, setAsked] = useState(clip.size <= AT_ONCE);
  const [got, setGot] = useState<Loaded | null>(null);
  const [error, setError] = useState("");
  const [at, setAt] = useState(0);
  const [total, setTotal] = useState(clip.seconds ?? 0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState("1");
  const audio = useRef<HTMLAudioElement>(null), wave = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!asked) return;
    let gone = false;
    load(`/agents/work/${task}/sound/${clip.id}`).then((l) => { if (!gone) { setGot(l); if (l.seconds) setTotal(l.seconds); } }).catch((e: Error) => { if (!gone) setError(e.message); });
    return () => { gone = true; };
  }, [asked, task, clip.id]);
  useEffect(() => { // the line moves smoothly while it plays
    if (!playing) return;
    let frame = requestAnimationFrame(function tick() { setAt(audio.current?.currentTime ?? 0); frame = requestAnimationFrame(tick); });
    return () => cancelAnimationFrame(frame);
  }, [playing]);
  useEffect(() => { if (audio.current) audio.current.playbackRate = Number(speed); }, [speed, got]);
  const seek = (t: number) => { const a = audio.current; if (!a) return; a.currentTime = Math.max(0, Math.min(total || a.duration || 0, t)); setAt(a.currentTime); };
  const toggle = () => { const a = audio.current; if (!a) return; if (a.paused) void a.play().catch(() => setError("This browser cannot play it")); else a.pause(); };
  const point = (e: PointerEvent) => { const box = wave.current!.getBoundingClientRect(); seek(((e.clientX - box.left) / box.width) * total); };
  const key = (e: KeyboardEvent) => {
    const far = e.shiftKey ? 5 : 1, to = { ArrowLeft: at - far, ArrowDown: at - far, ArrowRight: at + far, ArrowUp: at + far, Home: 0, End: total }[e.key];
    if (to !== undefined) { e.preventDefault(); seek(to); } else if (e.key === " " || e.key === "Enter") { e.preventDefault(); toggle(); }
  };
  const done = total ? Math.min(100, (at / total) * 100) : 0;
  return (
    <div className="flex flex-col gap-2 py-3 text-sm">
      <div className="flex flex-wrap items-baseline gap-x-3"><span className="font-medium break-all text-foreground">{clip.name}</span>
        <span className="text-xs text-muted-foreground">{[made(clip.made), size(clip.size), clip.where].join(" · ")}</span></div>
      {error ? <span role="alert" className="text-bad-text">{error}</span>
        : !asked ? <div><Button size="sm" variant="outline" onClick={() => setAsked(true)}><Volume2 />Load to play</Button></div>
        : !got ? <span className="text-muted-foreground" role="status">Loading…</span>
        : <>
          <audio ref={audio} src={got.url} preload="auto" className={got.shape ? "hidden" : "h-10 w-full max-w-lg"} controls={!got.shape}
            onPlay={(e) => { if (sounding && sounding !== e.currentTarget) sounding.pause(); sounding = e.currentTarget; setPlaying(true); }} onPause={() => setPlaying(false)}
            onEnded={() => { setPlaying(false); setAt(total); }} onLoadedMetadata={(e) => { if (Number.isFinite(e.currentTarget.duration)) setTotal(e.currentTarget.duration); }} onSeeked={(e) => setAt(e.currentTarget.currentTime)} />
          {got.shape && <>
            <div ref={wave} role="slider" tabIndex={0} aria-label={`Where ${clip.name} plays`} aria-valuemin={0} aria-valuemax={Math.round(total * 10) / 10} aria-valuenow={Math.round(at * 10) / 10} aria-valuetext={`${clock(at)} of ${clock(total)}`}
              className="relative h-20 cursor-pointer touch-none border border-border bg-background outline-none select-none focus-visible:ring-2 focus-visible:ring-ring"
              onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); point(e); }} onPointerMove={(e) => { if (e.buttons & 1) point(e); }} onKeyDown={key}>
              <svg aria-hidden viewBox={`0 0 ${BARS} 100`} preserveAspectRatio="none" className="absolute inset-0 size-full text-muted-foreground/45"><path d={got.shape} fill="currentColor" /></svg>
              <svg aria-hidden viewBox={`0 0 ${BARS} 100`} preserveAspectRatio="none" className="absolute inset-0 size-full text-primary" style={{ clipPath: `inset(0 ${100 - done}% 0 0)` }}><path d={got.shape} fill="currentColor" /></svg>
              <span aria-hidden className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground" style={{ left: `${done}%` }} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" onClick={toggle}>{playing ? <><Pause />Pause</> : <><Play />Play</>}</Button>
              <Button size="sm" variant="outline" aria-label={`Back ${STEP} seconds`} onClick={() => seek(at - STEP)}><Rewind />{STEP} s</Button>
              <Button size="sm" variant="outline" aria-label={`Forward ${STEP} seconds`} onClick={() => seek(at + STEP)}>{STEP} s<FastForward /></Button>
              <span className="tabular-nums text-text-2" aria-hidden>{clock(at)} / {clock(total)}</span>
              <SegmentedControl size="sm" className="ml-auto" aria-label="Speed" value={speed} onValueChange={setSpeed} options={[{ value: "0.5", label: "0.5×" }, { value: "0.75", label: "0.75×" }, { value: "1", label: "1×" }, { value: "1.5", label: "1.5×" }]} />
            </div></>}
        </>}
    </div>
  );
}

/** The clips of one message, each a line that opens into its player: the sound sits where the agent spoke of it, with the time it was made. */
export function ClipRows({ clips, task }: { clips: Clip[]; task: number }) {
  const [open, setOpen] = useState<string[]>([]);
  if (!clips.length) return null;
  return (
    <ul className="mt-2 flex flex-col divide-y divide-border border border-border bg-card text-sm">
      {clips.map((c) => open.includes(c.id) ? <li key={c.id} className="px-3"><Player task={task} clip={c} /></li> : (
        <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
          <Button size="xs" variant="outline" aria-label={`Open ${c.name} to play it`} onClick={() => setOpen([...open, c.id])}><Volume2 />Listen</Button>
          <span className="min-w-0 font-medium break-all">{c.name}</span>
          <span className="text-xs text-muted-foreground">{[made(c.made), c.seconds ? clock(c.seconds) : "", size(c.size)].filter(Boolean).join(" · ")}</span>
        </li>))}
    </ul>
  );
}

/** Every clip the agents made for the person, newest first. */
export function Sounds({ clips: all, task, who }: { clips: Clip[]; task?: number; who?: string }) {
  const clips = [...all].sort((a, b) => b.made - a.made);
  if (!clips.length) return null;
  const makers = [...new Set(clips.map((c) => c.session ?? who ?? "The agent"))];
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><Volume2 className="size-5" />Listen</CardTitle>
        <CardDescription>{clips.length === 1 ? "A clip" : `${clips.length} clips`} that {makers.join(" and ")} made for you. Press or drag on the sound to move in it, or use the arrow keys.</CardDescription></CardHeader>
      <CardContent className="flex flex-col divide-y divide-border">{clips.map((c) => <Player key={`${c.task ?? task}${c.id}`} task={c.task ?? task!} clip={c} />)}</CardContent>
    </Card>
  );
}
