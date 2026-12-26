"use client";
import { useEffect, useState } from "react";
import { Anchor, Fish, Sailboat, Shell, Ship, Waves } from "lucide-react";
import { cn } from "@/lib/cn";
import { btn, Card } from "./ui";
const ICONS = [Anchor, Fish, Sailboat, Shell, Ship, Waves];
const deck = () => [...ICONS.keys(), ...ICONS.keys()].map((v) => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map((x) => x[1]);
function Pairs() {
  const [d, setD] = useState<number[]>([]), [open, setOpen] = useState<number[]>([]), [won, setWon] = useState<number[]>([]), [moves, setMoves] = useState(0);
  const fresh = () => { setD(deck()); setOpen([]); setWon([]); setMoves(0); };
  useEffect(fresh, []);
  useEffect(() => { if (open.length !== 2) return; if (d[open[0]] === d[open[1]]) { setWon((w) => [...w, ...open]); setOpen([]); return; } const t = setTimeout(() => setOpen([]), 750); return () => clearTimeout(t); }, [open, d]);
  return <><p className="mb-3 text-sm text-muted" aria-live="polite">{won.length === 12 && d.length ? `Harbor cleared in ${moves} turns.` : "Find the matching pairs."}</p><div className="grid grid-cols-4 gap-2">{d.map((v, i) => { const I = ICONS[v], up = open.includes(i) || won.includes(i); return <button key={i} aria-label={up ? `Card ${i + 1}, symbol ${v + 1}` : `Card ${i + 1}, face down`} disabled={up || open.length === 2} onClick={() => { if (open.length === 1) setMoves(moves + 1); setOpen([...open, i]); }} className={cn("grid aspect-square place-items-center rounded-lg border border-line !opacity-100 transition-colors", up ? "bg-[#17466b]" : "bg-raised hover:bg-[#1c3763]")}>{up && <I className={cn("size-6", won.includes(i) ? "text-good" : "text-text")} />}</button>; })}</div><div className="mt-3 flex items-center justify-between text-sm text-muted"><span className="num">{moves} turns</span><button className={btn("plain", "py-1")} onClick={fresh}>New game</button></div></>;
}
const field = (n: number) => { const p: [number, number][] = []; for (let k = 0; p.length < n && k < 900; k++) { const c: [number, number] = [8 + Math.random() * 84, 10 + Math.random() * 80]; if (p.every(([x, y]) => Math.hypot(x - c[0], y - c[1]) > 17)) p.push(c); } return p; };
function Stars() {
  const [level, setLevel] = useState(1), [pts, setPts] = useState<[number, number][]>([]), [show, setShow] = useState(true), [hit, setHit] = useState(0), [miss, setMiss] = useState(false);
  const start = (l: number) => { setLevel(l); setPts(field(Math.min(9, l + 3))); setHit(0); setMiss(false); setShow(true); };
  useEffect(() => start(1), []);
  useEffect(() => { if (!show) return; const t = setTimeout(() => setShow(false), 1400 + level * 500); return () => clearTimeout(t); }, [show, level, pts]);
  const done = pts.length > 0 && hit === pts.length;
  return <><p className="mb-3 text-sm text-muted" aria-live="polite">{done ? "Constellation complete." : miss ? `Lost at star ${hit + 1}.` : show ? "Memorize the order." : "Click the stars in order."}</p><div className="relative aspect-[4/3] overflow-hidden rounded-lg border border-line bg-[#0a1430]"><svg className="absolute inset-0 size-full" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden><polyline points={pts.slice(0, hit).map((p) => p.join()).join(" ")} fill="none" stroke="#aab8f5" strokeWidth=".6" /></svg>{pts.map(([x, y], i) => <button key={i} aria-label={`Star ${show || miss ? i + 1 : ""}`} disabled={show || miss || i < hit} onClick={() => (i === hit ? setHit(hit + 1) : setMiss(true))} style={{ left: `${x}%`, top: `${y}%` }} className={cn("num absolute grid size-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full text-sm font-semibold !opacity-100", i < hit ? "bg-[#aab8f5] text-[#0a1430]" : "bg-[#26336b] text-white hover:bg-[#35458c]")}>{show || miss || i < hit ? i + 1 : ""}</button>)}</div><div className="mt-3 flex items-center justify-between text-sm text-muted"><span className="num">Level {level}</span>{done ? <button className={btn("ghost", "py-1")} onClick={() => start(level + 1)}>Next level</button> : <button className={btn("plain", "py-1")} onClick={() => start(miss ? level : 1)}>{miss ? "Try again" : "Restart"}</button>}</div></>;
}
export function Games() {
  const [g, set] = useState<0 | 1>(0);
  return <Card title="While you wait" action={<div className="flex gap-1 text-sm">{["Harbor Pairs", "Star Path"].map((n, i) => <button key={n} aria-pressed={g === i} onClick={() => set(i as 0 | 1)} className={cn("rounded-md px-2.5 py-1", g === i ? "bg-accent/18 text-text" : "text-muted hover:text-text")}>{n}</button>)}</div>}>{g === 0 ? <Pairs /> : <Stars />}</Card>;
}
