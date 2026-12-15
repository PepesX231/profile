"use client";

/**
 * Owner profile (/profile/me) — layout follows the Figma prototype:
 *   1. profile      hero project banner + identity row + Course timeline
 *   2. course       one course: project banner + certificate
 *   3. project      full project page (story, members, gallery)
 *   4. account      "ข้อมูลและความเป็นส่วนตัว" + connected accounts
 * The old Profile Studio UI (ProfileExactClient) is intentionally left in place but unused here.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import {
  BadgeCheck,
  Cake,
  Check,
  Copy,
  ChevronLeft,
  ChevronRight,
  Crown,
  ExternalLink,
  GraduationCap,
  IdCard,
  LogOut,
  Minimize2,
  MoreVertical,
  Paintbrush,
  Pause,
  Pencil,
  Play,
  Phone,
  School,
  SignalHigh,
  UserRound,
  X,
} from "lucide-react";
import Navbar from "@/app/components/Navbar";
import { SubmitProjectPanel } from "@/app/go/components/studio-profile/SubmitProjectPanel";
import { publicProfileHeadline, type AggregateMember, type MemberGameAppearance, type ProfileCustomization } from "@/app/go/lib/members";
import { useAuth } from "@/context/AuthContext";
import { useUnifiedAuth } from "@/context/UnifiedAuthContext";
import { GRADE_LEVEL_OPTIONS } from "@/lib/gradeLevel";
import { useLineLink } from "@/lib/line/useLineLink";
import "./profile-figma.css";

type View =
  | { name: "profile" }
  | { name: "account" }
  | { name: "invites" }
  | { name: "course"; id: string }
  | { name: "project"; id: string; from: "profile" | "course" };

type EnrollmentRow = {
  id: string;
  status?: string;
  actionHref?: string;
  course?: { id?: string; no?: string; name?: string; image?: string; date?: string; startDate?: string; time?: string };
  certificate?: { certId: string; issuedAt?: string | null; fileUrl?: string; templateRevisionId?: string; verifyUrl?: string } | null;
  payment?: {
    status?: string;
    mode?: string;
    totalAmount?: number;
    amountPaid?: number;
    balance?: number;
    installments?: Array<{ sequence?: number; amount?: number; dueAt?: string | null; status?: string }>;
  };
};

type Props = {
  member: AggregateMember;
  publicProfileUrl?: string;
  profileLoadError?: string;
  initialView?: "profile" | "account";
  /** Public view (/profile/[slug]): same UI, but no owner data, edit controls or private records. */
  readOnly?: boolean;
};

const baht = (value: number) => `${Math.round(value).toLocaleString("en-US")} ฿`;

function shortThaiDate(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short" }).format(date);
}

function thaiDate(value?: string | null, utc = false) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("th-TH", { day: "numeric", month: "short", year: "numeric", ...(utc ? { timeZone: "UTC" } : {}) }).format(date);
}

function hostOf(url?: string) {
  if (!url) return "";
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return "";
  }
}

function isVideoFile(url?: string) {
  return Boolean(url && /\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(url));
}

function courseDates(course: EnrollmentRow["course"]) {
  return (course?.date || course?.startDate || "").trim();
}

function paymentOf(row: EnrollmentRow) {
  const total = Number(row.payment?.totalAmount) || 0;
  const paid = Number(row.payment?.amountPaid) || 0;
  const balance = Number(row.payment?.balance ?? Math.max(0, total - paid)) || 0;
  const status = row.payment?.status || "";
  const owes = balance > 0 && !["paid", "waived", "refunded"].includes(status);
  const nextDue = (row.payment?.installments || [])
    .filter((step) => step.status !== "paid" && step.status !== "waived")
    .sort((a, b) => (a.sequence || 0) - (b.sequence || 0))[0];
  return { total, paid, owes, partial: owes && paid > 0, nextDue: shortThaiDate(nextDue?.dueAt) };
}

function normalize(value?: string) {
  return String(value || "").toLowerCase().replace(/\s+/g, " ").trim();
}

function projectsForCourse(games: MemberGameAppearance[], row: EnrollmentRow) {
  const name = normalize(row.course?.name);
  const matched = name ? games.filter((game) => {
    const event = normalize(game.event);
    return event && (event.includes(name) || name.includes(event));
  }) : [];
  return matched;
}

/** Public view has no enrollment/payment API: derive the course list from the member's public projects. */
function coursesFromGames(games: MemberGameAppearance[]): EnrollmentRow[] {
  const seen = new Map<string, EnrollmentRow>();
  for (const game of games) {
    const name = (game.event || "").trim();
    if (!name || seen.has(normalize(name))) continue;
    seen.set(normalize(name), { id: `public-${seen.size}`, course: { name, image: game.iconSrc || "" } });
  }
  return [...seen.values()];
}

function useEnrollments(enabled = true) {
  const [rows, setRows] = useState<EnrollmentRow[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) { setLoading(false); return; }
    let active = true;
    setLoading(true);
    setFailed(false);
    fetch("/api/profile/me/enrollments", { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json().catch(() => null);
        if (!response.ok || !payload?.success) throw new Error("ENROLLMENTS_FAILED");
        if (active) setRows(payload.enrollments || []);
      })
      .catch(() => active && setFailed(true))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [attempt, enabled]);
  return { rows, loading, failed, retry: () => setAttempt((value) => value + 1) };
}

/* ───────────────────────── Hero banner ───────────────────────── */

function ProjectBannerVideo({ project, image }: { project: MemberGameAppearance; image: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState(false);
  const url = project.videoUrl || "";
  const driveId = url.includes("drive.google.com")
    ? (url.match(/\/d\/([\w-]+)/) || url.match(/[?&]id=([\w-]+)/))?.[1]
    : undefined;

  useEffect(() => {
    const video = videoRef.current;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!video) return;
    const syncPlayback = () => {
      if (document.hidden || motion.matches) video.pause();
      else void video.play().catch(() => setPlaying(false));
    };
    syncPlayback();
    document.addEventListener("visibilitychange", syncPlayback);
    motion.addEventListener("change", syncPlayback);
    return () => {
      video.pause();
      document.removeEventListener("visibilitychange", syncPlayback);
      motion.removeEventListener("change", syncPlayback);
    };
  }, []);

  if (failed) return driveId ? <iframe className="pf-banner-video" title={project.title} src={`https://drive.google.com/file/d/${driveId}/preview`} allow="autoplay; fullscreen" allowFullScreen /> : null;

  return <>
    <video ref={videoRef} className="pf-banner-video" src={url} poster={image || undefined} muted loop playsInline preload="metadata" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onError={() => setFailed(true)} aria-label={project.title} />
    <button type="button" className="pf-banner-playback" aria-label={playing ? "พักวิดีโอ" : "เล่นวิดีโอ"} onClick={() => {
      const video = videoRef.current;
      if (!video) return;
      if (video.paused) void video.play().catch(() => setPlaying(false));
      else video.pause();
    }}>{playing ? <Pause size={18} /> : <Play size={18} />}</button>
  </>;
}

function ProjectBanner({ projects, onDetails, uploadSlot }: { projects: MemberGameAppearance[]; onDetails: (id: string) => void; uploadSlot?: React.ReactNode }) {
  const [index, setIndex] = useState(0);
  const count = projects.length;
  const current = projects[Math.min(index, Math.max(count - 1, 0))];
  const image = current ? current.posterSrc || current.iconSrc : "";
  return (
    <section className={`pf-banner${current ? "" : " is-empty"}`} aria-label="ผลงาน">
      {current && image ? <img className="pf-banner-image" src={image} alt={current.title} /> : null}
      {current?.videoUrl ? <ProjectBannerVideo key={`${current.id}:${current.videoUrl}`} project={current} image={image} /> : null}
      <div className="pf-banner-shade" aria-hidden="true" />
      {uploadSlot ? <div className="pf-banner-upload">{uploadSlot}</div> : null}
      {current ? (
        <div className="pf-banner-copy">
          <span>{current.role || "ผู้สร้างผลงาน"}</span>
          <h1>{current.title}</h1>
          <button type="button" className="pf-pill pf-pill--ghost" onClick={() => onDetails(current.id)}>ดูรายละเอียด</button>
        </div>
      ) : null}
      {count > 1 ? (
        <>
          <button type="button" className="pf-banner-next" aria-label="ผลงานถัดไป" onClick={() => setIndex((value) => (value + 1) % count)}><ChevronRight size={34} strokeWidth={3} /></button>
          <div className="pf-banner-dots" role="tablist" aria-label="เลือกผลงาน">
            {projects.map((item, dot) => <button type="button" role="tab" aria-selected={dot === index} aria-label={item.title} className={dot === index ? "is-active" : ""} key={item.id} onClick={() => setIndex(dot)} />)}
          </div>
        </>
      ) : null}
    </section>
  );
}

/* ───────────────────────── Hero: lanyard badge + ASCII hamsters ───────────────────────── */

type Tone = NonNullable<ProfileCustomization["crestTone"]>;
type Look = { tone: Tone; banner: NonNullable<ProfileCustomization["banner"]> };
const TONES: Record<Tone, { label: string; bg: string; ink: string }> = {
  orange: { label: "ส้ม", bg: "#FF7A1A", ink: "#FFFFFF" },
  lime: { label: "เขียว", bg: "#B5D334", ink: "#1D1712" },
  blue: { label: "ฟ้า", bg: "#3894FF", ink: "#FFFFFF" },
  gold: { label: "ทอง", bg: "#FFB81C", ink: "#1D1712" },
};
const BACKDROPS: Array<{ label: string; banner: Look["banner"] }> = [
  { label: "แฮมสเตอร์", banner: { mode: "auto" } },
  { label: "พีช", banner: { mode: "color", color: "#FFE3C2" } },
  { label: "มิ้นต์", banner: { mode: "color", color: "#DDF3E8" } },
  { label: "ฟ้า", banner: { mode: "color", color: "#E1EEFB" } },
  { label: "ม่วง", banner: { mode: "color", color: "#ECEAFD" } },
];
const ROLE_TAGS: Record<string, string> = { developer: "สายเขียนโค้ด", programmer: "สายเขียนโค้ด", designer: "สายออกแบบ", artist: "สายวาด", "game designer": "สายออกแบบเกม" };

function lookOf(custom?: ProfileCustomization): Look {
  const tone = custom?.crestTone && custom.crestTone in TONES ? custom.crestTone : "orange";
  return { tone, banner: custom?.banner?.mode ? custom.banner : { mode: "auto" } };
}

/** Name badge on a lanyard. Drag it sideways and it swings back; still for reduced motion. */
function LanyardBadge({ nick, name, avatar, tag, footer, tone }: { nick: string; name: string; avatar: string; tag: string; footer: string; tone: Tone }) {
  const pivotRef = useRef<HTMLDivElement>(null);
  const strapRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  // Bungee lanyard: the strap is elastic. Grab the card anywhere, pull it (the strap stretches),
  // fling it, let go: gravity and the strap pull it back and it swings to rest.
  useEffect(() => {
    const pivot = pivotRef.current;
    const strap = strapRef.current;
    const card = cardRef.current;
    if (!pivot || !strap || !card) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const LENGTH = 120;
    const GRAVITY = 0.6;
    const SPRING = 0.08;
    let px = motion.matches ? 0 : 46;
    let py = motion.matches ? LENGTH + GRAVITY / SPRING : LENGTH - 10;
    let vx = 0;
    let vy = 0;
    let tilt = 0;
    let dragging = false;
    let grab = { x: 0, y: 0 };
    let visible = true;
    let frame = 0;
    const paint = () => {
      const distance = Math.hypot(px, py);
      const angle = -Math.atan2(px, py);
      strap.style.height = `${distance + 48}px`;
      strap.style.transform = `rotate(${angle}rad)`;
      card.style.transform = `translate(${px - 118}px, ${py - 6}px) rotate(${angle + tilt}rad)`;
    };
    const tick = () => {
      frame = 0;
      if (!dragging) {
        const distance = Math.hypot(px, py) || 1;
        let ax = 0;
        let ay = GRAVITY;
        if (distance > LENGTH) {
          const pull = (distance - LENGTH) * SPRING;
          ax -= (px / distance) * pull;
          ay -= (py / distance) * pull;
        }
        vx = Math.max(-40, Math.min(40, (vx + ax) * 0.965));
        vy = Math.max(-40, Math.min(40, (vy + ay) * 0.965));
        px += vx;
        py += vy;
        // never fling over the top of the hook
        if (py < 20) { py = 20; vy = Math.abs(vy) * 0.3; }
      }
      // the card lags behind sideways motion, like a real badge
      tilt += (Math.max(-0.45, Math.min(0.45, -vx * 0.035)) - tilt) * 0.2;
      paint();
      const rest = !dragging && Math.abs(vx) < 0.02 && Math.abs(vy) < 0.02 && Math.abs(px) < 0.3 && Math.abs(tilt) < 0.002;
      if (!rest && visible && !document.hidden && !motion.matches) frame = requestAnimationFrame(tick);
    };
    const start = () => { if (!frame && !motion.matches) frame = requestAnimationFrame(tick); };
    const local = (event: PointerEvent) => {
      const box = pivot.getBoundingClientRect();
      const scale = new DOMMatrix(getComputedStyle(pivot).transform).a || 1;
      return { x: (event.clientX - box.left) / scale, y: (event.clientY - box.top) / scale };
    };
    const down = (event: PointerEvent) => {
      if (motion.matches) return;
      const point = local(event);
      grab = { x: point.x - px, y: point.y - py };
      dragging = true;
      vx = 0;
      vy = 0;
      card.setPointerCapture(event.pointerId);
      card.dataset.dragging = "true";
      start();
    };
    const move = (event: PointerEvent) => {
      if (!dragging) return;
      const point = local(event);
      let nx = point.x - grab.x;
      let ny = Math.max(20, point.y - grab.y);
      // the strap stretches, but only so far
      const distance = Math.hypot(nx, ny);
      const most = LENGTH * 2.8;
      if (distance > most) { nx *= most / distance; ny *= most / distance; }
      vx = nx - px;
      vy = ny - py;
      px = nx;
      py = ny;
    };
    const up = () => { if (!dragging) return; dragging = false; delete card.dataset.dragging; start(); };
    const onMotion = () => { if (motion.matches) { px = 0; py = LENGTH + GRAVITY / SPRING; vx = 0; vy = 0; tilt = 0; paint(); } else start(); };
    const observer = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; if (visible) start(); });
    observer.observe(pivot.parentElement || card);
    card.addEventListener("pointerdown", down);
    card.addEventListener("pointermove", move);
    card.addEventListener("pointerup", up);
    card.addEventListener("pointercancel", up);
    document.addEventListener("visibilitychange", start);
    motion.addEventListener("change", onMotion);
    paint();
    start();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      card.removeEventListener("pointerdown", down);
      card.removeEventListener("pointermove", move);
      card.removeEventListener("pointerup", up);
      card.removeEventListener("pointercancel", up);
      document.removeEventListener("visibilitychange", start);
      motion.removeEventListener("change", onMotion);
    };
  }, []);

  return (
    <div className="pf-lanyard" ref={pivotRef} aria-hidden="true">
      <div className="pf-lanyard-strap" ref={strapRef}>{Array.from({ length: 6 }, (_, index) => <span key={index}>HAMSTER HUB</span>)}</div>
      <div className="pf-badge" ref={cardRef} style={{ "--badge-bg": TONES[tone].bg, "--badge-ink": TONES[tone].ink } as React.CSSProperties}>
        <i className="pf-badge-slot" />
        <div className="pf-badge-top"><b>HAMSTER HUB</b><span>{tag}</span></div>
        <div className="pf-badge-photo">{avatar ? <img src={avatar} alt="" draggable={false} /> : <UserRound size={46} />}</div>
        <strong className="pf-badge-nick">{nick}</strong>
        <span className="pf-badge-name">{name}</span>
        <div className="pf-badge-foot">{footer}</div>
      </div>
    </div>
  );
}

/* Side-view pixel hamster, facing right. K outline, O fur, T darker fur, W belly, L cheek, P pink, E eye. */
const HAMSTER_BODY = [
  "...........KK..KK...",
  "..........KPPKKPPK..",
  "......KKKKOOOOOOOK..",
  "....KKOOOOOOOOOOOOK.",
  "...KOOOOOOOOOOOOEOK.",
  "..KOOOOOOOOOOOOOLLLP",
  ".KOOOOOOOOOOOWWLLLK.",
  ".KTOOOOOOOOWWWWWWK..",
  "KTTOOOOOOWWWWWWWWK..",
  ".KTOOOOOWWWWWWWWK...",
  "..KKOOOWWWWWWWKK....",
  "...KKKKKKKKKKKK.....",
];
const HAMSTER_FEET = ["....PP.......PP.....", ".....PP.....PP......"];
const HAMSTER_INK: Record<string, [string, string]> = {
  K: ["#5A2E14", "#8A4A24"],
  O: ["#F2A65E", "#D9853C"],
  T: ["#E08A45", "#C06A2A"],
  W: ["#FFF3E3", "#EBD3B5"],
  L: ["#FFB79E", "#F08F72"],
  P: ["#F7A1B5", "#D9738C"],
  E: ["#1D1712", "#1D1712"],
};
const HAMSTER_LETTERS = "HAMSTERHUB#%&@*+=";

/** Pre-draw one sprite (walk frame 0/1, or 2 = eyes shut) for one facing, letters on pixel tiles. */
function paintHamster(cell: number, frame: number, flip: boolean, ratio: number) {
  const rows = [...HAMSTER_BODY, HAMSTER_FEET[frame === 1 ? 1 : 0]];
  const sprite = document.createElement("canvas");
  sprite.width = Math.ceil(20 * cell * ratio);
  sprite.height = Math.ceil(rows.length * cell * ratio);
  const context = sprite.getContext("2d");
  if (!context) return sprite;
  context.scale(ratio, ratio);
  context.font = `700 ${Math.max(6, cell - 3)}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
  context.textAlign = "center";
  context.textBaseline = "middle";
  rows.forEach((row, rowIndex) => {
    [...row].forEach((raw, column) => {
      const tile = frame === 2 && raw === "E" ? "O" : raw;
      const ink = HAMSTER_INK[tile];
      if (!ink) return;
      const left = (flip ? 19 - column : column) * cell;
      context.fillStyle = ink[0];
      context.fillRect(left, rowIndex * cell, cell, cell);
      if (cell >= 8 && tile !== "E" && tile !== "K") {
        context.fillStyle = ink[1];
        context.fillText(HAMSTER_LETTERS[(rowIndex * 7 + column * 3) % HAMSTER_LETTERS.length], left + cell / 2, rowIndex * cell + cell / 2 + .5);
      }
    });
  });
  const eye = (flip ? 3 : 16) * cell;
  if (frame === 2) {
    // shut eye: a short dark line
    context.fillStyle = "#1D1712";
    context.fillRect(eye, 4 * cell + cell * .55, cell, cell * .25);
  } else {
    context.fillStyle = "#fff";
    context.fillRect(eye + (flip ? cell * .5 : cell * .15), 4 * cell + cell * .15, cell * .35, cell * .35);
  }
  return sprite;
}

type Hamster = {
  x: number; y: number; heading: number; speed: number; step: number;
  mode: "walk" | "sniff" | "sleep" | "eat"; timer: number; flee: number;
  blink: number; jump: number; jumpSpeed: number; seed: number;
  emote: { text: string; life: number } | null;
};
type Seed = { x: number; y: number; id: number };
type Puff = { x: number; y: number; life: number; size: number };

/**
 * Pixel hamsters living on the backdrop. They stroll, stop to sniff, nap (zZ), blink, hop,
 * dash off with a "!" when the pointer swipes past, and squeak a heart when clicked.
 * Click an empty spot to drop a sunflower seed: the nearest one runs over and eats it.
 * They steer around elements marked data-hamster-shy. One canvas; pauses off screen,
 * when the tab is hidden, and holds still for reduced motion.
 */
function AsciiHamsters() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = canvas?.parentElement;
    const context = canvas?.getContext("2d");
    if (!canvas || !stage || !context) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let width = 0;
    let height = 0;
    let cell = 8;
    let sprites: HTMLCanvasElement[] = [];
    let shy: DOMRect[] = [];
    let herd: Hamster[] = [];
    let seeds: Seed[] = [];
    let puffs: Puff[] = [];
    let seedId = 0;
    let frame = 0;
    let visible = true;
    let tick = 0;
    let pointer = { x: -999, y: -999 };
    const size = () => ({ w: 20 * cell, h: 13 * cell });
    const blocked = (x: number, y: number) => {
      const { w, h } = size();
      if (x < 0 || y < 0 || x + w > width || y + h > height) return true;
      return shy.some((box) => x < box.right && x + w > box.left && y < box.bottom && y + h > box.top);
    };
    const measure = () => {
      const origin = stage.getBoundingClientRect();
      shy = [...stage.querySelectorAll<HTMLElement>("[data-hamster-shy]")].map((element) => {
        const box = element.getBoundingClientRect();
        return new DOMRect(box.left - origin.left - 12, box.top - origin.top - 12, box.width + 24, box.height + 24);
      });
    };
    const say = (hamster: Hamster, text: string, life = 60) => { hamster.emote = { text, life }; };
    const hop = (hamster: Hamster, power = 1) => { if (hamster.jump <= 0) hamster.jumpSpeed = cell * .55 * power; };
    const spawn = (count: number) => {
      herd = [];
      for (let tries = 0; herd.length < count && tries < 400; tries += 1) {
        const x = Math.random() * width;
        const y = Math.random() * height;
        if (!blocked(x, y)) herd.push({ x, y, heading: Math.random() < .5 ? 0 : Math.PI, speed: 0, step: 0, mode: "walk", timer: 60 + Math.random() * 120, flee: 0, blink: 60 + Math.random() * 200, jump: 0, jumpSpeed: 0, seed: -1, emote: null });
      }
    };
    const feet = (hamster: Hamster) => ({ x: hamster.x + size().w / 2, y: hamster.y + size().h });
    const draw = () => {
      context.clearRect(0, 0, width, height);
      const { w, h } = size();
      for (const seed of seeds) {
        context.fillStyle = "#3B2A1E";
        context.fillRect(seed.x - cell * .5, seed.y - cell, cell, cell * 1.6);
        context.fillStyle = "#E9DCC6";
        context.fillRect(seed.x - cell * .12, seed.y - cell * .8, cell * .24, cell * 1.2);
      }
      for (const puff of puffs) {
        context.globalAlpha = Math.max(0, puff.life / 24) * .5;
        context.fillStyle = "#C9AE91";
        context.fillRect(puff.x - puff.size / 2, puff.y - puff.size / 2, puff.size, puff.size);
      }
      context.globalAlpha = 1;
      for (const hamster of [...herd].sort((a, b) => a.y - b.y)) {
        const facingLeft = Math.cos(hamster.heading) < 0;
        const walking = hamster.speed > 0.08 && hamster.mode === "walk";
        const shut = hamster.mode === "sleep" || hamster.blink < 6;
        const sprite = sprites[(shut ? 2 : walking ? Math.floor(hamster.step) % 2 : 0) * 2 + (facingLeft ? 1 : 0)];
        const base = feet(hamster);
        // ground shadow
        context.fillStyle = "rgba(29, 23, 18, .12)";
        context.beginPath();
        context.ellipse(base.x, base.y - cell * .3, w * .36 * (1 - Math.min(hamster.jump, 30) / 90), cell * .7, 0, 0, Math.PI * 2);
        context.fill();
        // squash and stretch: bouncy steps, breathing while asleep, quick nods while sniffing, chewing while eating
        let squash = 0;
        if (walking) squash = Math.sin(hamster.step * Math.PI * 2) * .06;
        else if (hamster.mode === "sleep") squash = Math.sin(tick / 22) * .035;
        else if (hamster.mode === "sniff") squash = Math.sin(tick / 2.5) * .03;
        else if (hamster.mode === "eat") squash = Math.sin(tick / 2) * .05;
        if (hamster.jump > 0) squash = -.08;
        const bob = walking ? Math.abs(Math.sin(hamster.step * Math.PI)) * cell * .5 : 0;
        const tilt = walking ? Math.sin(hamster.heading) * (facingLeft ? -.18 : .18) : hamster.mode === "sniff" ? Math.sin(tick / 9) * .05 : 0;
        context.save();
        context.translate(base.x, base.y - hamster.jump - bob);
        context.rotate(tilt);
        context.scale(1 + squash, 1 - squash);
        context.drawImage(sprite, -w / 2, -h, w, h);
        context.restore();
        if (hamster.emote) {
          const rise = (60 - hamster.emote.life) * .25;
          const bx = base.x + (facingLeft ? -w * .3 : w * .3);
          const by = hamster.y - hamster.jump - cell * 1.5 - rise;
          context.globalAlpha = Math.min(1, hamster.emote.life / 15);
          context.font = `700 ${Math.round(cell * 1.9)}px var(--pf-display), "Kanit", sans-serif`;
          const textWidth = context.measureText(hamster.emote.text).width;
          context.fillStyle = "#fff";
          context.strokeStyle = "#1D1712";
          context.lineWidth = 2;
          context.fillRect(bx - textWidth / 2 - cell, by - cell * 1.6, textWidth + cell * 2, cell * 3);
          context.strokeRect(bx - textWidth / 2 - cell, by - cell * 1.6, textWidth + cell * 2, cell * 3);
          context.fillStyle = hamster.emote.text === "♥" ? "#E8476A" : "#1D1712";
          context.textAlign = "center";
          context.textBaseline = "middle";
          context.fillText(hamster.emote.text, bx, by);
          context.globalAlpha = 1;
        }
      }
    };
    const settle = (hamster: Hamster) => {
      const roll = Math.random();
      if (roll < .55) { hamster.mode = "sniff"; hamster.timer = 50 + Math.random() * 70; if (Math.random() < .4) say(hamster, Math.random() < .5 ? "?" : "♪"); }
      else if (roll < .75) { hamster.mode = "sleep"; hamster.timer = 240 + Math.random() * 260; }
      else { hop(hamster, .8); hamster.timer = 30; hamster.heading += Math.PI; }
    };
    const move = (hamster: Hamster) => {
      const { w, h } = size();
      hamster.blink -= 1;
      if (hamster.blink < 0) hamster.blink = 90 + Math.random() * 240;
      if (hamster.emote) { hamster.emote.life -= 1; if (hamster.emote.life <= 0) hamster.emote = null; }
      if (hamster.jump > 0 || hamster.jumpSpeed > 0) {
        hamster.jump += hamster.jumpSpeed;
        hamster.jumpSpeed -= cell * .07;
        if (hamster.jump <= 0) { hamster.jump = 0; hamster.jumpSpeed = 0; }
      }
      if (hamster.mode === "sleep" && tick % 50 === 0) say(hamster, "z", 50);
      // go for a seed if one is waiting and nobody has claimed it
      if (hamster.seed < 0 && hamster.mode !== "eat" && seeds.length) {
        const claimed = new Set(herd.map((other) => other.seed));
        const free = seeds.filter((seed) => !claimed.has(seed.id));
        const near = free.sort((a, b) => Math.hypot(a.x - feet(hamster).x, a.y - feet(hamster).y) - Math.hypot(b.x - feet(hamster).x, b.y - feet(hamster).y))[0];
        if (near && herd.filter((other) => other.seed < 0).sort((a, b) => Math.hypot(near.x - feet(a).x, near.y - feet(a).y) - Math.hypot(near.x - feet(b).x, near.y - feet(b).y))[0] === hamster) {
          hamster.seed = near.id;
          hamster.mode = "walk";
          say(hamster, "!", 40);
          hop(hamster);
        }
      }
      const seed = seeds.find((item) => item.id === hamster.seed);
      if (hamster.seed >= 0 && !seed) hamster.seed = -1;
      if (hamster.mode === "eat") {
        hamster.speed *= .7;
        if ((hamster.timer -= 1) <= 0) { hamster.mode = "walk"; hamster.timer = 120; say(hamster, "♥", 50); hop(hamster, .7); }
        return;
      }
      if (hamster.mode !== "walk") {
        hamster.speed *= .8;
        if ((hamster.timer -= 1) <= 0) { if (hamster.mode === "sleep") hop(hamster, .6); hamster.mode = "walk"; hamster.timer = 120 + Math.random() * 200; }
        return;
      }
      let target = .9;
      if (seed) {
        const mouth = { x: hamster.x + (Math.cos(hamster.heading) < 0 ? 0 : w), y: hamster.y + h * .55 };
        const dx = seed.x - (hamster.x + w / 2);
        const dy = seed.y - (hamster.y + h);
        hamster.heading = Math.atan2(dy, dx);
        target = 2.4;
        if (Math.hypot(seed.x - mouth.x, seed.y - mouth.y) < w * .45 || Math.hypot(dx, dy) < w * .4) {
          seeds = seeds.filter((item) => item.id !== seed.id);
          hamster.seed = -1;
          hamster.mode = "eat";
          hamster.timer = 70;
          say(hamster, "หม่ำ", 70);
          return;
        }
      } else if (hamster.flee > 0) {
        target = 3.4;
        hamster.flee -= 1;
        if (tick % 3 === 0) puffs.push({ x: feet(hamster).x - Math.cos(hamster.heading) * w * .4, y: feet(hamster).y - 2, life: 24, size: cell * (.6 + Math.random() * .6) });
      } else {
        hamster.heading += (Math.random() - .5) * .16;
        hamster.heading = Math.atan2(Math.sin(hamster.heading) * .55, Math.cos(hamster.heading));
        if ((hamster.timer -= 1) <= 0) { settle(hamster); return; }
      }
      hamster.speed += (target - hamster.speed) * .08;
      const nx = hamster.x + Math.cos(hamster.heading) * hamster.speed;
      const ny = hamster.y + Math.sin(hamster.heading) * hamster.speed;
      if (blocked(nx, ny)) {
        hamster.heading += Math.PI * (.6 + Math.random() * .8);
        hamster.speed *= .4;
        if (seed) { seeds = seeds.filter((item) => item.id !== seed.id); hamster.seed = -1; say(hamster, "?", 40); }
        if (blocked(hamster.x, hamster.y)) { hamster.x = Math.min(Math.max(hamster.x, 0), width - w); hamster.y = Math.min(Math.max(hamster.y + 2, 0), height - h); }
        return;
      }
      hamster.x = nx;
      hamster.y = ny;
      hamster.step += hamster.speed * .07;
    };
    const step = () => {
      frame = 0;
      tick += 1;
      if (tick % 45 === 0) measure();
      herd.forEach(move);
      puffs = puffs.filter((puff) => (puff.life -= 1) > 0);
      draw();
      if (visible && !document.hidden && !motion.matches) frame = requestAnimationFrame(step);
    };
    const start = () => { if (!frame && !motion.matches && visible && !document.hidden) frame = requestAnimationFrame(step); };
    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = stage.clientWidth;
      height = stage.clientHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.imageSmoothingEnabled = false;
      const nextCell = width < 560 ? 5 : 8;
      if (nextCell !== cell || !sprites.length) {
        cell = nextCell;
        sprites = [0, 1, 2].flatMap((pose) => [paintHamster(cell, pose, false, ratio), paintHamster(cell, pose, true, ratio)]);
      }
      measure();
      if (!herd.length || herd.some((hamster) => blocked(hamster.x, hamster.y))) spawn(width < 560 ? 2 : 4);
      draw();
    };
    const local = (event: PointerEvent | MouseEvent) => {
      const origin = stage.getBoundingClientRect();
      return { x: event.clientX - origin.left, y: event.clientY - origin.top };
    };
    const onPointer = (event: PointerEvent) => {
      const next = local(event);
      const swipe = Math.hypot(next.x - pointer.x, next.y - pointer.y);
      pointer = next;
      if (swipe < 22 || swipe > 400) return;
      const { w, h } = size();
      for (const hamster of herd) {
        const dx = hamster.x + w / 2 - next.x;
        const dy = hamster.y + h / 2 - next.y;
        if (dx * dx + dy * dy > 130 * 130 || hamster.seed >= 0 || hamster.mode === "eat") continue;
        if (hamster.flee <= 0) { say(hamster, "!", 40); hop(hamster); }
        hamster.mode = "walk";
        hamster.flee = 55;
        hamster.heading = Math.atan2(dy, dx) + (Math.random() - .5) * .6;
      }
    };
    const onClick = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("a, button, input, textarea, select, label, [role=tab], .pf-lanyard, .pf-showcase, [data-hamster-shy]")) return;
      const point = local(event);
      const { w, h } = size();
      const hit = herd.find((hamster) => point.x > hamster.x && point.x < hamster.x + w && point.y > hamster.y - hamster.jump && point.y < hamster.y + h);
      if (hit) { hit.mode = "walk"; hit.flee = 0; hop(hit, 1.3); say(hit, "♥", 60); start(); return; }
      if (seeds.length >= 6 || blocked(point.x - w / 2, point.y - h)) return;
      seeds.push({ x: point.x, y: point.y, id: (seedId += 1) });
      start();
      if (motion.matches) draw();
    };
    const onLeave = () => { pointer = { x: -999, y: -999 }; };
    const sizeObserver = new ResizeObserver(resize);
    sizeObserver.observe(stage);
    const viewObserver = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; start(); });
    viewObserver.observe(canvas);
    stage.addEventListener("pointermove", onPointer, { passive: true });
    stage.addEventListener("pointerleave", onLeave);
    stage.addEventListener("click", onClick);
    document.addEventListener("visibilitychange", start);
    motion.addEventListener("change", start);
    resize();
    start();
    return () => {
      cancelAnimationFrame(frame);
      sizeObserver.disconnect();
      viewObserver.disconnect();
      stage.removeEventListener("pointermove", onPointer);
      stage.removeEventListener("pointerleave", onLeave);
      stage.removeEventListener("click", onClick);
      document.removeEventListener("visibilitychange", start);
      motion.removeEventListener("change", start);
    };
  }, []);
  return <canvas className="pf-hamsters" ref={canvasRef} aria-hidden="true" />;
}

/**
 * Backdrop from the two refs: slow-drifting contour lines (topographic map) over soft warm glows.
 * A fixed canvas behind the page; about 30 frames a second, stops when the tab is hidden, still for reduced motion.
 */
function ContourBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const gap = 14;
    const levels = [-1.8, -1.35, -.9, -.45, 0, .45, .9, 1.35, 1.8];
    let width = 0;
    let height = 0;
    let columns = 0;
    let rows = 0;
    let field = new Float32Array(0);
    let frame = 0;
    let time = Math.random() * 100;
    let last = 0;
    const sample = (x: number, y: number, t: number) =>
      Math.sin(x * .0062 + Math.sin(y * .0047 + t * .31) * 1.6)
      + Math.sin(y * .0071 + Math.sin(x * .0053 - t * .23) * 1.4)
      + .55 * Math.sin((x + y) * .0039 + t * .17);
    const draw = () => {
      for (let row = 0; row <= rows; row += 1) for (let column = 0; column <= columns; column += 1) field[row * (columns + 1) + column] = sample(column * gap, row * gap, time);
      context.clearRect(0, 0, width, height);
      context.lineWidth = 1;
      levels.forEach((level, index) => {
        context.strokeStyle = index === 4 ? "rgba(168, 66, 12, .22)" : "rgba(90, 46, 20, .13)";
        context.beginPath();
        for (let row = 0; row < rows; row += 1) {
          for (let column = 0; column < columns; column += 1) {
            const at = (r: number, c: number) => field[r * (columns + 1) + c];
            const a = at(row, column), b = at(row, column + 1), c = at(row + 1, column + 1), d = at(row + 1, column);
            const kind = (a > level ? 8 : 0) | (b > level ? 4 : 0) | (c > level ? 2 : 0) | (d > level ? 1 : 0);
            if (kind === 0 || kind === 15) continue;
            const x = column * gap, y = row * gap;
            const lerp = (p: number, q: number) => (level - p) / (q - p || 1e-6);
            const top: [number, number] = [x + gap * lerp(a, b), y];
            const right: [number, number] = [x + gap, y + gap * lerp(b, c)];
            const bottom: [number, number] = [x + gap * lerp(d, c), y + gap];
            const left: [number, number] = [x, y + gap * lerp(a, d)];
            const segments: Array<[[number, number], [number, number]]> =
              kind === 1 || kind === 14 ? [[left, bottom]] : kind === 2 || kind === 13 ? [[bottom, right]] : kind === 3 || kind === 12 ? [[left, right]]
              : kind === 4 || kind === 11 ? [[top, right]] : kind === 5 ? [[left, top], [bottom, right]] : kind === 6 || kind === 9 ? [[top, bottom]]
              : kind === 7 || kind === 8 ? [[left, top]] : [[top, right], [left, bottom]];
            for (const [from, to] of segments) { context.moveTo(from[0], from[1]); context.lineTo(to[0], to[1]); }
          }
        }
        context.stroke();
      });
    };
    const step = (now: number) => {
      frame = requestAnimationFrame(step);
      if (now - last < 33) return;
      last = now;
      time += .012;
      draw();
    };
    const start = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      if (!motion.matches && !document.hidden) frame = requestAnimationFrame(step);
    };
    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      columns = Math.ceil(width / gap);
      rows = Math.ceil(height / gap);
      field = new Float32Array((columns + 1) * (rows + 1));
      draw();
    };
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", start);
    motion.addEventListener("change", start);
    resize();
    start();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", start);
      motion.removeEventListener("change", start);
    };
  }, []);
  return (
    <div className="pf-ambient" aria-hidden="true">
      <i className="pf-glow pf-glow--a" />
      <i className="pf-glow pf-glow--b" />
      <canvas ref={canvasRef} />
    </div>
  );
}

/** "แต่งโปรไฟล์": badge colour + backdrop, previewed live, saved together. */
function LookPicker({ value, onPreview, onSave }: { value: Look; onPreview: (look: Look | null) => void; onSave: (look: Look) => Promise<boolean> }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  const [saving, setSaving] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const pick = (next: Look) => { setDraft(next); onPreview(next); };
  const close = useCallback(() => { setOpen(false); onPreview(null); }, [onPreview]);
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => { if (!boxRef.current?.contains(event.target as Node)) close(); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("mousedown", outside); document.removeEventListener("keydown", escape); };
  }, [open, close]);
  const sameBackdrop = (banner: Look["banner"]) => banner.mode === draft.banner.mode && (banner.mode !== "color" || banner.color === draft.banner.color);
  return (
    <div className="pf-look" ref={boxRef}>
      <button type="button" className="pf-pill pf-pill--line" aria-expanded={open} onClick={() => { if (open) close(); else { setDraft(value); setOpen(true); } }}><Paintbrush size={15} aria-hidden="true" />แต่งโปรไฟล์</button>
      {open ? (
        <div className="pf-look-panel" role="dialog" aria-label="แต่งโปรไฟล์">
          <p className="pf-look-label">สีบัตร</p>
          <div className="pf-look-row">
            {(Object.keys(TONES) as Tone[]).map((tone) => (
              <button type="button" key={tone} className="pf-look-swatch" aria-pressed={draft.tone === tone} aria-label={`บัตรสี${TONES[tone].label}`} style={{ background: TONES[tone].bg }} onClick={() => pick({ ...draft, tone })} />
            ))}
          </div>
          <p className="pf-look-label">พื้นหลัง</p>
          <div className="pf-look-row">
            {BACKDROPS.map((option) => (
              <button type="button" key={option.label} className="pf-look-backdrop" aria-pressed={sameBackdrop(option.banner)} onClick={() => pick({ ...draft, banner: option.banner })}>
                <i style={{ background: option.banner.mode === "color" ? option.banner.color : undefined }} data-auto={option.banner.mode === "auto" ? "true" : undefined} />{option.label}
              </button>
            ))}
          </div>
          {value.banner.mode === "image" ? <p className="pf-look-note">ตอนนี้ใช้รูปเป็นพื้นหลังอยู่ ถ้าเลือกแบบอื่นรูปจะถูกแทน</p> : null}
          <div className="pf-look-actions">
            <button type="button" className="pf-text-button" onClick={close} disabled={saving}>ยกเลิก</button>
            <button type="button" className="pf-pill pf-pill--ink" disabled={saving} onClick={async () => { setSaving(true); const ok = await onSave(draft); setSaving(false); if (ok) { setOpen(false); onPreview(null); } }}>{saving ? "กำลังบันทึก…" : "บันทึก"}</button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/* ───────────────────────── Tabs (Fastwork-style: one panel at a time) ───────────────────────── */

type ProfileTab = { id: string; label: string; content: ReactNode };

function ProfileTabs({ tabs, active, setActive }: { tabs: ProfileTab[]; active: string; setActive: (id: string) => void }) {
  const listRef = useRef<HTMLDivElement>(null);
  const current = tabs.find((tab) => tab.id === active) ?? tabs[0];
  if (!current) return null;
  const move = (step: number) => {
    const index = tabs.findIndex((tab) => tab.id === current.id);
    const next = tabs[(index + step + tabs.length) % tabs.length];
    setActive(next.id);
    listRef.current?.querySelector<HTMLButtonElement>(`[data-tab="${next.id}"]`)?.focus();
  };
  return (
    <div className="pf-tabset">
      <div className="pf-tabs">
        <div className="pf-tabs-inner" role="tablist" aria-label="ส่วนของโปรไฟล์" ref={listRef} onKeyDown={(event) => {
          if (event.key === "ArrowRight") { event.preventDefault(); move(1); }
          if (event.key === "ArrowLeft") { event.preventDefault(); move(-1); }
        }}>
          {tabs.map((tab) => (
            <button type="button" role="tab" key={tab.id} id={`${tab.id}-tab`} data-tab={tab.id} aria-selected={tab.id === current.id} aria-controls={`${tab.id}-panel`} tabIndex={tab.id === current.id ? 0 : -1} onClick={() => setActive(tab.id)}>{tab.label}</button>
          ))}
        </div>
      </div>
      <div className="pf-tabpanel" data-hamster-shy role="tabpanel" id={`${current.id}-panel`} aria-labelledby={`${current.id}-tab`} key={current.id}>
        {current.content}
      </div>
    </div>
  );
}

/* ───────────────────────── Works ───────────────────────── */

const TILTS = [-4, 3, -2, 4, -3, 2];

/*
 * Hero, right side: the works as a ribbon of collectible cards fanned along a curve (3D).
 * The ribbon drifts; every few seconds it riffles one card along and the card in the middle
 * turns its face to you with a slap. Pick another work and the ribbon glides to it.
 */
const RIBBON_MIN_CARDS = 15;
const RIBBON_FOCUS = 0.42; // where along the curve the featured card sits (0 top .. 1 bottom right)

type RibbonPoint = { x: number; y: number; angle: number };
/** The ribbon's spine: a cubic curve from the top, down and out to the bottom right, sampled by length. */
function ribbonSpine(width: number, height: number, narrow: boolean): (s: number) => RibbonPoint {
  const p = narrow
    ? [[.02, .02], [.16, .62], [.55, .86], [1.06, .9]]
    : [[.08, .03], [.1, .6], [.48, .86], [1.04, .86]];
  const at = (t: number) => {
    const u = 1 - t;
    const a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
    return { x: (a * p[0][0] + b * p[1][0] + c * p[2][0] + d * p[3][0]) * width, y: (a * p[0][1] + b * p[1][1] + c * p[2][1] + d * p[3][1]) * height };
  };
  const steps = 160;
  const points = Array.from({ length: steps + 1 }, (_, i) => at(i / steps));
  const lengths = [0];
  for (let i = 1; i <= steps; i += 1) lengths.push(lengths[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  const total = lengths[steps];
  return (s: number) => {
    const target = Math.min(Math.max(s, 0), 1) * total;
    let i = 1;
    while (i < steps && lengths[i] < target) i += 1;
    const span = lengths[i] - lengths[i - 1] || 1;
    const k = (target - lengths[i - 1]) / span;
    const a = points[i - 1], b = points[i];
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, angle: Math.atan2(b.y - a.y, b.x - a.x) };
  };
}

const wrap = (value: number, size: number) => ((value % size) + size) % size;

function WorkShowcase({ games, onDetails, uploadSlot, readOnly = false }: { games: MemberGameAppearance[]; onDetails: (id: string) => void; uploadSlot?: ReactNode; readOnly?: boolean }) {
  const works = games.slice(0, 8);
  const count = works.length;
  const slots = count ? count * Math.max(1, Math.ceil(RIBBON_MIN_CARDS / count)) : 0;
  const focusSlot = Math.round(slots * RIBBON_FOCUS);
  const [step, setStep] = useState(0);
  const [paused, setPaused] = useState(false);
  const ribbonRef = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const stepRef = useRef(step);
  stepRef.current = step;
  const index = count ? wrap(focusSlot + step, count) : 0;

  useEffect(() => {
    if (count < 2 || paused || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setInterval(() => { if (!document.hidden) setStep((value) => value + 1); }, 4200);
    return () => window.clearInterval(timer);
  }, [count, paused]);

  useEffect(() => {
    const ribbon = ribbonRef.current;
    if (!ribbon || !slots) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let width = 0, height = 0, narrow = false;
    let spine = ribbonSpine(1, 1, false);
    const measure = () => {
      width = ribbon.clientWidth; height = ribbon.clientHeight; narrow = width < 420;
      spine = ribbonSpine(width, height, narrow);
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(ribbon);
    // Start a few cards back so the ribbon slides in on load.
    let offset = reduce ? stepRef.current : stepRef.current - 5;
    let speed = 0;
    let last = performance.now();
    let visible = true;
    let raf = 0;
    const layout = (now: number) => {
      const cardWidth = narrow ? 96 : 128;
      for (let k = 0; k < slots; k += 1) {
        const card = cardRefs.current[k];
        if (!card) continue;
        const u = wrap(k - offset, slots);
        const s = (u + .5) / slots;
        const point = spine(s);
        let d = u - focusSlot;
        if (d > slots / 2) d -= slots;
        if (d < -slots / 2) d += slots;
        const near = Math.max(0, 1 - Math.abs(d));
        const f = near * near * (3 - 2 * near);
        const fade = Math.min(1, s / .07, (1 - s) / .07);
        const depth = .7 + .5 * s;
        const scale = depth * (1 + .42 * f);
        const sway = reduce ? 0 : Math.sin(now / 1100 + u * .8) * 3 * (1 - f);
        const normalX = -Math.sin(point.angle), normalY = Math.cos(point.angle);
        const x = point.x + normalX * (sway - 18 * f) - cardWidth / 2;
        const y = point.y + normalY * (sway - 18 * f) - cardWidth * .7;
        const turn = point.angle * (1 - f) + (-.1) * f;
        const yaw = 64 * (1 - f) + 12 * f;
        // Each card gets its own perspective, so cards never cut through each other; z-index orders them.
        card.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) perspective(900px) rotate(${turn.toFixed(4)}rad) rotateY(${yaw.toFixed(2)}deg) scale(${scale.toFixed(3)})`;
        card.style.opacity = fade.toFixed(3);
        card.style.zIndex = String(Math.round(s * 100) + (f > .5 ? 300 : 0));
        card.style.setProperty("--dim", ((1 - f) * (.5 - .38 * s)).toFixed(3));
        card.style.setProperty("--face", f.toFixed(3));
      }
    };
    const frame = (now: number) => {
      raf = 0;
      if (!visible || document.hidden) return;
      // Real elapsed time in small steps, so the ribbon keeps pace even when frames drop.
      let elapsed = Math.min(.5, (now - last) / 1000);
      last = now;
      const target = stepRef.current;
      if (reduce) { offset = target; speed = 0; } else {
        // Spring toward the chosen card, a little under-damped so it lands with a slap.
        while (elapsed > 0) {
          const dt = Math.min(elapsed, 1 / 120);
          speed += (95 * (target - offset) - 13 * speed) * dt;
          offset += speed * dt;
          elapsed -= dt;
        }
      }
      layout(now);
      raf = window.requestAnimationFrame(frame);
    };
    const wake = () => { if (!raf && visible && !document.hidden) { last = performance.now(); raf = window.requestAnimationFrame(frame); } };
    const seen = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; wake(); });
    seen.observe(ribbon);
    document.addEventListener("visibilitychange", wake);
    wake();
    return () => {
      window.cancelAnimationFrame(raf);
      resize.disconnect();
      seen.disconnect();
      document.removeEventListener("visibilitychange", wake);
    };
  }, [slots, focusSlot]);

  const current = works[index];
  if (!current) {
    return readOnly ? null : (
      <section className="pf-showcase is-empty" aria-label="ผลงานเด่น">
        <div className="pf-showcase-empty"><p>ยังไม่มีผลงาน<br />อัปโหลดชิ้นแรกได้เลย เพื่อนและครูจะเห็นตรงนี้</p>{uploadSlot}</div>
      </section>
    );
  }
  const meta = [current.event, current.teamName].filter(Boolean).join(" | ");
  const pick = (slot: number) => {
    const u = wrap(slot - stepRef.current, slots);
    let d = u - focusSlot;
    if (d > slots / 2) d -= slots;
    if (d < -slots / 2) d += slots;
    setStep((value) => value + d);
  };
  const tilt = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    event.currentTarget.style.setProperty("--mx", ((event.clientX - box.left) / box.width - .5).toFixed(3));
    event.currentTarget.style.setProperty("--my", ((event.clientY - box.top) / box.height - .5).toFixed(3));
  };
  return (
    <section className="pf-showcase pf-ribbon-wrap" aria-label="ผลงานเด่น" onPointerEnter={() => setPaused(true)} onPointerLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
      <div className="pf-ribbon" ref={ribbonRef} onPointerMove={tilt} onPointerLeave={(event) => { event.currentTarget.style.setProperty("--mx", "0"); event.currentTarget.style.setProperty("--my", "0"); }}>
        <div className="pf-ribbon-tilt">
          {Array.from({ length: slots }, (_, slot) => {
            const game = works[slot % count];
            const art = game.posterSrc || game.iconSrc;
            const isFront = wrap(slot - step, slots) === focusSlot;
            return (
              <button
                type="button"
                key={slot}
                ref={(node) => { cardRefs.current[slot] = node; }}
                className="pf-rcard"
                data-front={isFront ? "true" : undefined}
                tabIndex={isFront ? 0 : -1}
                aria-hidden={isFront ? undefined : true}
                aria-label={isFront ? `เปิดดูผลงาน ${game.title}` : undefined}
                onClick={() => (isFront ? onDetails(game.id) : pick(slot))}
              >
                <span className="pf-rcard-art">{art ? <img src={art} alt="" draggable={false} /> : <GraduationCap size={32} />}</span>
                <span className="pf-rcard-top"><b>HAMSTER HUB</b><i>No.{String((slot % count) + 1).padStart(2, "0")}</i></span>
                <span className="pf-rcard-foot"><strong>{game.title}</strong><small>{game.role || "ผู้สร้างผลงาน"}</small></span>
                <span className="pf-rcard-shine" aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </div>
      <div className="pf-ribbon-info" key={current.id} data-hamster-shy>
        <span>{current.role || "ผู้สร้างผลงาน"}</span>
        <h2>{current.title}</h2>
        {meta ? <p>{meta}</p> : null}
        <div className="pf-deck-actions">
          <button type="button" className="pf-pill pf-pill--ink" onClick={() => onDetails(current.id)}>เปิดดูผลงานนี้</button>
          {count > 1 ? (
            <div className="pf-deck-nav" role="group" aria-label={`ผลงานชิ้นที่ ${index + 1} จาก ${count} ชิ้น`}>
              <button type="button" aria-label="ผลงานก่อนหน้า" onClick={() => setStep((value) => value - 1)}><ChevronLeft size={18} aria-hidden="true" /></button>
              <span aria-hidden="true">{index + 1}/{count}</span>
              <button type="button" aria-label="ผลงานถัดไป" onClick={() => setStep((value) => value + 1)}><ChevronRight size={18} aria-hidden="true" /></button>
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

/** "ผลงาน" tab: every work as a pinned card. */
function WorksPanel({ games, onDetails, uploadSlot, readOnly = false }: { games: MemberGameAppearance[]; onDetails: (id: string) => void; uploadSlot?: ReactNode; readOnly?: boolean }) {
  return (
    <section className="pf-section" aria-labelledby="pf-works-title">
      <div className="pf-section-head">
        <h2 id="pf-works-title" className="pf-section-title">ผลงานทั้งหมด <small>{games.length} ชิ้น</small></h2>
        {uploadSlot}
      </div>
      {games.length ? (
        <ul className="pf-work-grid">
          {games.map((game, gameIndex) => (
            <li key={game.id} style={{ "--tilt": `${TILTS[gameIndex % TILTS.length] / 2}deg` } as React.CSSProperties}>
              <button type="button" onClick={() => onDetails(game.id)}>
                <span className="pf-work-cover">{game.posterSrc || game.iconSrc ? <img src={game.posterSrc || game.iconSrc} alt="" /> : null}<i className="pf-tape" aria-hidden="true" /></span>
                <strong>{game.title}</strong>
                <small>{[game.event, game.role].filter(Boolean).join(" | ")}</small>
              </button>
            </li>
          ))}
        </ul>
      ) : <p className="pf-muted-note">{readOnly ? "ยังไม่มีผลงาน" : "ยังไม่มีผลงาน อัปโหลดชิ้นแรกได้จากปุ่มด้านบน"}</p>}
    </section>
  );
}

/* ───────────────────────── Skills ───────────────────────── */

/* Engines, languages and art tools, found by name in each work's description and in "กำลังทำ".
   The profile data has no tools field yet, so this reads what the student already wrote. */
type ToolInfo = { name: string; kind: string; mark: string; color: string; pattern: RegExp };
const TOOLS: ToolInfo[] = [
  { name: "Unity", kind: "โปรแกรมสร้างเกม", mark: "U", color: "#1D1712", pattern: /\bunity\b/i },
  { name: "Godot", kind: "โปรแกรมสร้างเกม", mark: "Gd", color: "#478CBF", pattern: /\bgodot\b/i },
  { name: "Unreal Engine", kind: "โปรแกรมสร้างเกม", mark: "UE", color: "#2B2B2B", pattern: /\bunreal\b/i },
  { name: "Roblox Studio", kind: "สร้างเกมใน Roblox", mark: "R", color: "#E2231A", pattern: /\broblox\b/i },
  { name: "GDevelop", kind: "สร้างเกมแบบลากวาง", mark: "GD", color: "#8E4FE0", pattern: /\bgdevelop\b/i },
  { name: "Construct", kind: "สร้างเกมแบบลากวาง", mark: "C3", color: "#00A3E0", pattern: /\bconstruct\s*3?\b/i },
  { name: "Scratch", kind: "เขียนโค้ดแบบต่อบล็อก", mark: "S", color: "#F7A020", pattern: /\bscratch\b/i },
  { name: "C#", kind: "ภาษาเขียนโค้ด", mark: "C#", color: "#6A40A9", pattern: /(^|[^a-z])c#/i },
  { name: "C++", kind: "ภาษาเขียนโค้ด", mark: "C++", color: "#00599C", pattern: /(^|[^a-z])c\+\+/i },
  { name: "GDScript", kind: "ภาษาเขียนโค้ดของ Godot", mark: "GS", color: "#355570", pattern: /\bgdscript\b/i },
  { name: "Lua", kind: "ภาษาเขียนโค้ด", mark: "Lua", color: "#000080", pattern: /\blua\b/i },
  { name: "Python", kind: "ภาษาเขียนโค้ด", mark: "Py", color: "#3776AB", pattern: /\bpython\b/i },
  { name: "JavaScript", kind: "ภาษาเขียนโค้ด", mark: "JS", color: "#C9A600", pattern: /\b(javascript|typescript)\b/i },
  { name: "Blender", kind: "ปั้นโมเดล 3 มิติ", mark: "B", color: "#E87D0D", pattern: /\bblender\b/i },
  { name: "Aseprite", kind: "วาดภาพพิกเซล", mark: "A", color: "#7D929E", pattern: /\baseprite\b/i },
  { name: "Figma", kind: "ออกแบบหน้าจอ", mark: "F", color: "#A259FF", pattern: /\bfigma\b/i },
];
type ToolUse = ToolInfo & { works: number; now: boolean };

function findTools(games: MemberGameAppearance[], nowBuilding?: string): ToolUse[] {
  return TOOLS.map((tool) => ({
    ...tool,
    works: games.filter((game) => tool.pattern.test(`${game.title} ${game.description || ""}`)).length,
    now: Boolean(nowBuilding && tool.pattern.test(nowBuilding)),
  }))
    .filter((tool) => tool.works || tool.now)
    .sort((a, b) => b.works - a.works || Number(b.now) - Number(a.now));
}

const SCORE_LABELS: Array<[keyof NonNullable<AggregateMember["learnerScores"]>, string]> = [
  ["creative", "ไอเดีย"],
  ["power", "ทำจนเสร็จ"],
  ["spirit", "ไม่ยอมแพ้"],
  ["communicate", "สื่อสาร"],
  ["empathy", "ทำงานเป็นทีม"],
];

function SkillsSection({ scores, roles, nowBuilding, tools = [] }: { scores?: AggregateMember["learnerScores"]; roles: string[]; nowBuilding?: string; tools?: ToolUse[] }) {
  const bars = SCORE_LABELS
    .map(([key, label]) => ({ label, value: Number(scores?.[key]) }))
    .filter((bar) => Number.isFinite(bar.value) && bar.value > 0)
    .sort((a, b) => b.value - a.value);
  const top = Math.max(0, ...bars.map((bar) => bar.value));
  const scale = top <= 5 ? 5 : top <= 10 ? 10 : 100;
  if (!bars.length && roles.length <= 4 && !nowBuilding && !tools.length) return null;
  return (
    <section id="pf-skills" className="pf-section" aria-labelledby="pf-skills-title">
      <div className="pf-section-head">
        <h2 id="pf-skills-title" className="pf-section-title">เก่งอะไร {bars.length ? <small>คะแนนจากโค้ช</small> : null}</h2>
        {nowBuilding ? <p className="pf-now"><span>กำลังทำ</span>{nowBuilding}</p> : null}
      </div>
      {tools.length ? (
        <div className="pf-tools">
          <h3>ทำเกมด้วย</h3>
          <ul>
            {tools.map((tool) => (
              <li key={tool.name}>
                <span className="pf-tool-mark" style={{ "--tool": tool.color } as React.CSSProperties} aria-hidden="true">{tool.mark}</span>
                <span className="pf-tool-text"><b>{tool.name}</b><small>{tool.kind}</small></span>
                <em>{tool.works ? `ใช้ใน ${tool.works} ผลงาน` : "กำลังใช้อยู่"}</em>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {roles.length > 4 ? <ul className="pf-tags" aria-label="บทบาทในผลงาน">{roles.map((role) => <li key={role}>{role}</li>)}</ul> : null}
      {bars.length ? (
        <>
          <ul className="pf-scores">
            {bars.map((bar, index) => {
              const filled = Math.round((bar.value / scale) * 10);
              return (
                <li key={bar.label} className={index === 0 ? "is-top" : undefined} aria-label={`${bar.label} ${Math.round(bar.value * 10) / 10} เต็ม ${scale}`}>
                  <b aria-hidden="true">{Math.round(bar.value * 10) / 10}<small>/{scale}</small></b>
                  <span aria-hidden="true">{bar.label}</span>
                  <i aria-hidden="true">{Array.from({ length: 10 }, (_, pip) => <em key={pip} className={pip < filled ? "on" : undefined} />)}</i>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </section>
  );
}

/* ───────────────────────── Reviews ───────────────────────── */

function ReviewsSection({ reports }: { reports: NonNullable<AggregateMember["reports"]> }) {
  const notes = reports
    .filter((item) => item.report?.trim())
    .sort((a, b) => String(b.evaluatedAt || "").localeCompare(String(a.evaluatedAt || "")));
  if (!notes.length) return null;
  return (
    <section id="pf-reviews" className="pf-section" aria-labelledby="pf-reviews-title">
      <h2 id="pf-reviews-title" className="pf-section-title">รีวิว</h2>
      <ul className="pf-reviews">
        {notes.map((item, noteIndex) => (
          <li key={item.id} style={{ "--tilt": `${noteIndex % 2 ? 0.8 : -0.8}deg` } as React.CSSProperties}>
            <p className="pf-review-from">รีวิวจากโค้ช {item.eventName}</p>
            <p className="pf-review-text">{item.report}</p>
            {item.evaluatedAt ? <small>{thaiDate(item.evaluatedAt)}</small> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ───────────────────────── Identity row ───────────────────────── */

function IdentityRow({
  avatar,
  name,
  grade,
  handle,
  invited,
  refCode,
  onInvites,
  link,
  onSaveLink,
  onAccount,
  onLogout,
  publicProfileUrl,
  readOnly = false,
  nick = "",
  children,
}: {
  nick?: string;
  children?: ReactNode;
  avatar: string;
  name: string;
  grade: string;
  handle: string;
  invited: number;
  refCode?: string;
  onInvites: () => void;
  link: string;
  onSaveLink: (value: string) => Promise<boolean>;
  onAccount: () => void;
  onLogout: () => void;
  publicProfileUrl?: string;
  readOnly?: boolean;
}) {
  const [menu, setMenu] = useState(false);
  const [share, setShare] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(link);
  const [saving, setSaving] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => setDraft(link), [link]);
  useEffect(() => {
    if (!menu) return;
    const close = (event: MouseEvent) => { if (!menuRef.current?.contains(event.target as Node)) setMenu(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setMenu(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", escape); };
  }, [menu]);

  const submit = async () => {
    const next = draft.trim();
    if (next === link) { setEditing(false); return; }
    setSaving(true);
    const ok = await onSaveLink(next);
    setSaving(false);
    if (ok) setEditing(false);
  };

  return (
    <header className="pf-identity">
      <div className="pf-identity-main">
        <span className="pf-avatar">{avatar ? <img src={avatar} alt={name} /> : <UserRound size={28} />}</span>
        <div className="pf-identity-text">
          {nick && nick !== name ? <h1 className="pf-nick">{nick}</h1> : <h1 className="pf-nick pf-nick--long">{name}</h1>}
          <div className="pf-identity-line">
            {nick && nick !== name ? <strong>{name}</strong> : null}
            {grade ? <><i aria-hidden="true">|</i><strong>{grade}</strong></> : null}
            {handle && !refCode ? <><i aria-hidden="true">|</i><strong>@{handle}</strong></> : null}
            {refCode ? <><i aria-hidden="true">|</i><span className="pf-refcode">โค้ดชวนเพื่อน <strong>{refCode}</strong></span></> : null}
            {readOnly ? <><i aria-hidden="true">|</i><span className="pf-invited">ชวนเพื่อนแล้ว {invited} คน</span></> : null}
          </div>
          <div className="pf-link-line">
            {readOnly ? (
              link ? <a href={link} target="_blank" rel="noreferrer">{link}</a> : null
            ) : editing ? (
              <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
                <input value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="https://" inputMode="url" autoFocus aria-label="ลิงก์โปรไฟล์" disabled={saving} />
                <button type="submit" aria-label="บันทึกลิงก์" disabled={saving}><Check size={15} /></button>
                <button type="button" aria-label="ยกเลิก" onClick={() => { setDraft(link); setEditing(false); }} disabled={saving}><X size={15} /></button>
              </form>
            ) : (
              <>
                {link ? <a href={link} target="_blank" rel="noreferrer">{link}</a> : <button type="button" className="pf-text-button" onClick={() => setEditing(true)}>+ เพิ่มลิงก์โปรไฟล์</button>}
                {link ? <button type="button" className="pf-icon-button" aria-label="แก้ไขลิงก์" onClick={() => setEditing(true)}><Pencil size={15} /></button> : null}
              </>
            )}
          </div>
          {children}
          {refCode && !readOnly ? <button type="button" className="pf-invite-cta" onClick={() => setShare(true)}><img className="pf-cta-ham" src="/profile/newyear/hamster.webp" alt="" aria-hidden="true" /><span><strong>ชวนเพื่อน</strong> รับบัตรปีใหม่</span><b>{Math.min(invited, INVITE_GOAL)}/{INVITE_GOAL} คน</b><ChevronRight size={15} aria-hidden="true" /></button> : null}
        </div>
      </div>
      {readOnly ? null : <div className="pf-identity-actions">
      <div className="pf-menu" ref={menuRef}>
        <button type="button" className="pf-icon-button pf-menu-trigger" aria-label="เมนูโปรไฟล์" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((value) => !value)}><MoreVertical size={20} /></button>
        {menu ? (
          <div className="pf-menu-list" role="menu">
            <button type="button" role="menuitem" onClick={() => { setMenu(false); onInvites(); }}>ชวนเพื่อน</button>
            <button type="button" role="menuitem" onClick={() => { setMenu(false); onAccount(); }}>ข้อมูลและความเป็นส่วนตัว</button>
            {publicProfileUrl ? <a role="menuitem" href={publicProfileUrl}>ดูโปรไฟล์สาธารณะ</a> : null}
            <button type="button" role="menuitem" onClick={() => { setMenu(false); onLogout(); }}><LogOut size={14} />ออกจากระบบ</button>
          </div>
        ) : null}
      </div>
      </div>}
      {share && refCode ? createPortal(<InviteModal code={refCode} count={invited} onClose={() => setShare(false)} onDetails={() => { setShare(false); onInvites(); }} />, document.querySelector(".pf-root") ?? document.body) : null}
    </header>
  );
}

/* ───────────────────────── Invite modal ───────────────────────── */

const INVITE_GOAL = 10;
type InviteFriend = { nick: string; avatar: string; status: string };

/** "บัตรปีใหม่" sheet: a tilting foil ticket, ten friend slots (real avatars, name on hover) and copy actions. */
function InviteModal({ code, count, onClose, onDetails }: { code: string; count: number; onClose: () => void; onDetails: () => void }) {
  const [copied, setCopied] = useState("");
  const [friends, setFriends] = useState<InviteFriend[] | null>(null);
  const [closing, setClosing] = useState(false);
  const link = typeof window === "undefined" ? "" : `${window.location.origin}/kickoff`;
  const message = `ชวนมาร่วมกิจกรรมฟรี AI Kickoff! สมัครที่ ${link} แล้วใส่โค้ดชวนเพื่อน ${code} ตอนสมัครนะ`;
  const done = Math.min(count, INVITE_GOAL);
  const unlocked = done >= INVITE_GOAL;
  const close = useCallback(() => { setClosing(true); window.setTimeout(onClose, 180); }, [onClose]);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [close]);
  useEffect(() => {
    let alive = true;
    fetch("/api/profile/referrals", { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => { if (alive) setFriends(d.friends ?? []); }).catch(() => { if (alive) setFriends([]); });
    return () => { alive = false; };
  }, []);
  const copy = async (key: string, value: string) => {
    try { await navigator.clipboard.writeText(value); setCopied(key); window.setTimeout(() => setCopied(""), 1800); } catch { setCopied("fail"); }
  };
  const shown = friends?.slice(0, INVITE_GOAL) ?? [];
  return (
    <div className="pf-share-backdrop" data-closing={closing ? "true" : undefined} onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
      <div className="pf-share" role="dialog" aria-modal="true" aria-label="ชวนเพื่อน รับบัตรปีใหม่">
        <button type="button" className="pf-share-close" aria-label="ปิด" onClick={close}><X size={18} /></button>

        <div className="pf-share-mascot" aria-hidden="true"><img src="/profile/newyear/hamster.webp" alt="" /><span>{unlocked ? "ครบแล้ว เก่งมาก!" : `อีก ${INVITE_GOAL - done} คนก็ได้แล้ว!`}</span></div>
        <div className="pf-pass-wrap">
          <div className="pf-pass" data-unlocked={unlocked ? "true" : undefined}>
            <div className="pf-pass-main">
              <small>NEW YEAR PASS</small>
              <strong>บัตรปีใหม่ 2570</strong>
              <span>{unlocked ? "ปลดล็อกแล้ว" : `ชวนเพื่อนอีก ${INVITE_GOAL - done} คน เพื่อรับบัตร`}</span>
              <div className="pf-pass-bar"><i style={{ width: `${(done / INVITE_GOAL) * 100}%` }} /></div>
            </div>
            <div className="pf-pass-stub"><b>{done}</b><span>/ {INVITE_GOAL}</span></div>
          </div>
        </div>

        <ol className="pf-slots" aria-label={`ชวนแล้ว ${done} จาก ${INVITE_GOAL} คน`}>
          {Array.from({ length: INVITE_GOAL }, (_, i) => {
            const person = shown[i];
            const last = i === INVITE_GOAL - 1;
            return (
              <li key={i} style={{ "--i": i } as React.CSSProperties} data-state={person ? person.status : friends === null && i < done ? "loading" : "empty"} data-last={last ? "true" : undefined} tabIndex={person ? 0 : undefined}>
                {person ? (person.avatar ? <img src={person.avatar} alt="" /> : <b>{person.nick.slice(0, 1)}</b>) : last ? <img src="/profile/newyear/gift.webp" alt="" aria-hidden="true" /> : <span>{i + 1}</span>}
                {person ? <em role="tooltip">{person.nick}{person.status === "pending" ? " (รอยืนยัน)" : ""}</em> : null}
              </li>
            );
          })}
        </ol>

        <div className="pf-share-row">
          <div><small>ลิงก์สมัคร</small><code>{link.replace(/^https?:\/\//, "")}</code></div>
          <button type="button" onClick={() => void copy("link", link)}>{copied === "link" ? <Check size={15} /> : <Copy size={15} />}{copied === "link" ? "แล้ว" : "คัดลอก"}</button>
        </div>
        <div className="pf-share-row">
          <div><small>โค้ดชวนเพื่อนของคุณ</small><code className="pf-share-code">{code}</code></div>
          <button type="button" onClick={() => void copy("code", code)}>{copied === "code" ? <Check size={15} /> : <Copy size={15} />}{copied === "code" ? "แล้ว" : "คัดลอก"}</button>
        </div>
        <button type="button" className="pf-share-main" onClick={() => void copy("msg", message)}>{copied === "msg" ? <Check size={18} /> : <Copy size={18} />}{copied === "msg" ? "คัดลอกแล้ว ส่งให้เพื่อนได้เลย" : "คัดลอกข้อความไปส่งให้เพื่อน"}</button>
        {copied === "fail" ? <p className="pf-share-note" role="alert">คัดลอกไม่สำเร็จ กรุณาเลือกข้อความแล้วคัดลอกเอง</p> : null}
        <button type="button" className="pf-text-button pf-share-more" onClick={onDetails}>ดูรายละเอียดแต่ละคอร์ส</button>
      </div>
    </div>
  );
}

/* ───────────────────────── Course timeline ───────────────────────── */

/** What the student took home from one course: projects, a certificate, a coach's note. */
function courseGains(row: EnrollmentRow, games: MemberGameAppearance[], member: AggregateMember | undefined, readOnly: boolean) {
  const gains: string[] = [];
  const projects = projectsForCourse(games, row).length;
  if (projects) gains.push(`ผลงาน ${projects} ชิ้น`);
  if (readOnly || !member) return gains;
  const courseNo = normalize(row.course?.no);
  const courseName = normalize(row.course?.name);
  const sameCourse = (id?: string, name?: string) => Boolean((courseNo && normalize(id) === courseNo) || (courseName && normalize(name) === courseName));
  if (row.certificate?.certId || row.certificate?.fileUrl || (member.certificates || []).some((item) => sameCourse(item.courseId, item.eventName))) gains.push("เกียรติบัตร");
  if ((member.reports || []).some((item) => item.report?.trim() && sameCourse(item.courseId, item.eventName))) gains.push("รีวิวจากโค้ช");
  return gains;
}

const SKYLINE = [0.86, 1, 0.72, 0.94, 0.8, 0.98, 0.76];

/**
 * Courses as an editorial spread: the course pictures stand side by side like a skyline,
 * cut along a wave, with thin line-art leaves drawn over them; the list sits below the wave.
 */
function CourseTimeline({ games = [], member, rows, loading, failed, onRetry, onOpen, readOnly = false }: { games?: MemberGameAppearance[]; member?: AggregateMember; rows: EnrollmentRow[]; loading: boolean; failed: boolean; onRetry: () => void; onOpen: (id: string) => void; readOnly?: boolean }) {
  const [hover, setHover] = useState("");
  const heading = readOnly ? "คอร์สที่เข้าร่วม" : "คอร์สของฉัน";
  if (loading) return <section id="pf-courses" className="pf-section" aria-busy="true"><h2 className="pf-section-title">{heading}</h2><p className="pf-muted-note">กำลังโหลดคอร์ส…</p></section>;
  if (failed) return <section id="pf-courses" className="pf-section"><h2 className="pf-section-title">{heading}</h2><p className="pf-muted-note" role="alert">โหลดคอร์สไม่สำเร็จ <button type="button" className="pf-text-button" onClick={onRetry}>ลองอีกครั้ง</button></p></section>;
  if (!rows.length) return null;
  const pictured = rows.filter((row) => row.course?.image).slice(0, 7);
  return (
    <section id="pf-courses" className="pf-section pf-courses" aria-labelledby="pf-course-title">
      <div className="pf-section-head">
        <h2 id="pf-course-title" className="pf-section-title">{heading} <small>{rows.length} คอร์ส</small></h2>
      </div>
      {pictured.length ? (
        <div className="pf-skyline" aria-hidden="true">
          <svg width="0" height="0" className="pf-skyline-defs"><clipPath id="pf-wave" clipPathUnits="objectBoundingBox"><path d="M0,0 H1 V0.58 C0.86,0.9 0.7,0.62 0.52,0.8 C0.36,0.96 0.2,0.74 0,0.96 Z" /></clipPath></svg>
          <div className="pf-skyline-row">
            {pictured.map((row, index) => (
              <button type="button" tabIndex={-1} key={row.id} className={hover === row.id ? "is-on" : undefined} style={{ "--h": SKYLINE[index % SKYLINE.length], "--i": index } as React.CSSProperties} onMouseEnter={() => setHover(row.id)} onMouseLeave={() => setHover("")} onClick={() => onOpen(row.id)}>
                <img src={row.course?.image} alt="" loading="lazy" />
              </button>
            ))}
          </div>
          <svg className="pf-leaves" viewBox="0 0 1000 420" preserveAspectRatio="none">
            <path d="M-20,330 C160,250 300,380 470,300 S760,120 1020,190" />
            <path d="M-20,372 C190,300 340,410 520,346 S820,190 1020,250" />
            <path d="M110,300 C130,200 210,130 300,110 C280,200 220,270 110,300 Z" />
            <path d="M300,110 C250,170 190,240 110,300" />
            <path d="M640,250 C660,150 740,70 840,50 C820,150 750,220 640,250 Z" />
            <path d="M840,50 C780,120 710,190 640,250" />
            <path d="M880,300 C930,240 990,230 1030,250 C990,300 930,320 880,300 Z" />
          </svg>
        </div>
      ) : null}
      <ol className="pf-course-list" id="pf-course-list" aria-labelledby="pf-course-title">
        {rows.map((row, index) => {
          const pay = paymentOf(row);
          const gains = courseGains(row, games, member, readOnly);
          return (
            <li key={row.id} className={hover === row.id ? "is-on" : undefined} onMouseEnter={() => setHover(row.id)} onMouseLeave={() => setHover("")} style={{ "--i": index } as React.CSSProperties}>
              <span className="pf-course-no" aria-hidden="true">{String(index + 1).padStart(2, "0")}</span>
              <div className="pf-course-main">
                <h3>{row.course?.name || "คอร์ส HamsterHub"}</h3>
                <p className="pf-course-meta">
                  <span>{courseDates(row.course)}</span>
                  {readOnly ? <span>{projectsForCourse(games, row).length} ผลงาน</span> : <span>{pay.partial ? `จ่ายแล้ว ${Math.round(pay.paid).toLocaleString("en-US")} จาก ${baht(pay.total)}` : pay.total ? baht(pay.total) : "เรียนฟรี"}</span>}
                </p>
                {gains.length ? <ul className="pf-course-gains" aria-label="ได้จากคอร์สนี้">{gains.map((gain) => <li key={gain}>ได้{gain}</li>)}</ul> : null}
              </div>
              <div className="pf-course-actions">
                {!readOnly && pay.owes && row.actionHref ? <a className="pf-pill pf-pill--ink" href={row.actionHref}>ชำระค่าเรียน</a> : <button type="button" className="pf-pill pf-pill--line" onClick={() => onOpen(row.id)}>ดูรายละเอียดคอร์ส</button>}
                {!readOnly && pay.owes && pay.nextDue ? <small>งวดถัดไป {pay.nextDue}</small> : null}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/* ───────────────────────── Invites ───────────────────────── */

type InviteCourse = { courseNo: string; confirmed: number; pending: number; friends: { nick: string; avatar?: string; status: string }[] };

/** Own invite code, then one banner per course: the ones the student joined, plus any course where a friend used the code. */
function InvitesPage({ rows }: { rows: EnrollmentRow[] }) {
  const [data, setData] = useState<{ code: string; courses: InviteCourse[] } | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    fetch("/api/profile/referrals", { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject())).then((d) => setData(d)).catch(() => setFailed(true));
  }, []);
  if (failed) return <section className="pf-section"><h2 className="pf-section-title">ชวนเพื่อน</h2><p className="pf-muted-note" role="alert">โหลดข้อมูลไม่สำเร็จ ลองใหม่อีกครั้ง</p></section>;
  if (!data) return <section className="pf-section" aria-busy="true"><h2 className="pf-section-title">ชวนเพื่อน</h2><p className="pf-muted-note">กำลังโหลด…</p></section>;
  const byNo = new Map(data.courses.map((c) => [c.courseNo, c]));
  const cards = rows.filter((r) => r.course?.no).map((r) => ({ key: r.id, no: String(r.course?.no), name: r.course?.name || "คอร์ส HamsterHub", image: r.course?.image || "" }));
  for (const c of data.courses) if (!cards.some((x) => x.no === c.courseNo)) cards.push({ key: c.courseNo, no: c.courseNo, name: `คอร์ส ${c.courseNo}`, image: "" });
  const total = data.courses.reduce((n, c) => n + c.confirmed, 0);
  // Courses where friends used the code come first (most friends on top); the rest keep their enrolled order.
  const score = (no: string) => { const c = byNo.get(no); return c ? c.confirmed * 100 + c.pending + 1 : 0; };
  const sorted = cards.map((card, i) => ({ card, i })).sort((a, b) => score(b.card.no) - score(a.card.no) || a.i - b.i).map((x) => x.card);
  const MAX_FRIENDS = 6;
  return (
    <section className="pf-section">
      <h2 className="pf-section-title">ชวนเพื่อน</h2>
      <div className="pf-invite-hero">
        <div><small>โค้ดชวนเพื่อนของฉัน</small><strong>{data.code}</strong></div>
        <div><small>ชวนสำเร็จรวม</small><strong>{total} <em>คน</em></strong></div>
      </div>
      <div className="pf-invite-list">
        {sorted.map((card, idx) => {
          const c = byNo.get(card.no);
          const friends = c?.friends ?? [];
          return (
            <article className="pf-invite-card" key={card.key} data-empty={c ? undefined : "true"} style={{ "--c": idx } as React.CSSProperties}>
              <span className="pf-course-logo">{card.image ? <img src={card.image} alt="" /> : <GraduationCap size={26} />}</span>
              <div className="pf-invite-body">
                <h3>{card.name}</h3>
                <p>{c ? `ชวนสำเร็จ ${c.confirmed} คน${c.pending ? ` และรอยืนยัน ${c.pending} คน` : ""}` : "ยังไม่มีเพื่อนใช้โค้ดในคอร์สนี้"}</p>
                {friends.length ? <ul className="pf-invite-faces">
                  {friends.slice(0, MAX_FRIENDS).map((f, i) => <li key={i} data-status={f.status} style={{ "--f": i } as React.CSSProperties} tabIndex={0}>{f.avatar ? <img src={f.avatar} alt="" /> : <b>{f.nick.slice(0, 1)}</b>}<em role="tooltip">{f.nick}{f.status === "pending" ? " (รอยืนยัน)" : ""}</em></li>)}
                  {friends.length > MAX_FRIENDS ? <li data-status="more" style={{ "--f": MAX_FRIENDS } as React.CSSProperties} tabIndex={0}>+{friends.length - MAX_FRIENDS}<em role="tooltip">{friends.slice(MAX_FRIENDS).map((f) => f.nick).join(", ")}</em></li> : null}
                </ul> : null}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

/* ───────────────────────── Course detail ───────────────────────── */

function CertificatePreview({ owner, course, fileUrl, certId, issuedAt, verifyUrl, templateRevisionId }: { owner: string; course: string; fileUrl?: string; certId?: string; issuedAt?: string | null; verifyUrl?: string; templateRevisionId?: string }) {
  if (templateRevisionId && certId) {
    const href = `/certificate-studio/preview/index.html?certId=${encodeURIComponent(certId)}`;
    return <div className="pf-certificate">
      <iframe title="เกียรติบัตรของคุณ" src={href} scrolling="no"
        style={{ display: 'block', width: '100%', maxWidth: 760, aspectRatio: '2200 / 1556', border: 0, borderRadius: 8, boxShadow: '0 6px 24px rgba(0,0,0,.18)' }} />
      <p className="pf-certificate-meta"><span>{certId}</span>{issuedAt ? <span>{thaiDate(issuedAt)}</span> : null}</p>
      <a className="pf-pill" href={href} target="_blank" rel="noreferrer">เปิดเกียรติบัตรเต็มหน้า</a>
    </div>;
  }
  if (fileUrl) {
    // A real certificate: show the picture itself, with download and the public verify page.
    return (
      <div className="pf-certificate">
        <div className="pf-certificate-frame">
          <a className="pf-certificate-real" href={fileUrl} target="_blank" rel="noreferrer">
            <img src={fileUrl} alt={`เกียรติบัตร ${course}`} loading="lazy" />
          </a>
          <a className="pf-certificate-dl" href={fileUrl} target="_blank" rel="noreferrer" download>ดาวน์โหลด</a>
        </div>
        <p className="pf-certificate-meta">
          {certId ? <span>รหัส {certId}</span> : null}
          {issuedAt ? <span>ออกเมื่อ {thaiDate(issuedAt)}</span> : null}
        </p>
        <div className="pf-certificate-actions">
          {verifyUrl ? <a className="pf-pill" href={verifyUrl} target="_blank" rel="noreferrer">หน้าตรวจสอบ</a> : null}
        </div>
      </div>
    );
  }
  return (
    <div className="pf-certificate">
      <div className="pf-certificate-stage">
        <div className="pf-certificate-paper" aria-hidden="true">
          <small>HamsterHub</small>
          <b>เกียรติบัตร</b>
          <em>มอบให้แก่</em>
          <strong>{owner}</strong>
          <span>{course}</span>
        </div>
        <span className="pf-pill pf-pill--solid is-disabled">ยังไม่มีเกียรติบัตร</span>
      </div>
    </div>
  );
}

function CourseDetail({ row, member, onBack, onProject, readOnly = false }: { row: EnrollmentRow; member: AggregateMember; onBack: () => void; onProject: (id: string) => void; readOnly?: boolean }) {
  const pay = paymentOf(row);
  const projects = projectsForCourse(member.games, row);
  const project = projects[0];
  const certificate = (member.certificates || []).find((item) => {
    const courseKey = normalize(row.course?.no);
    return (courseKey && normalize(item.courseId) === courseKey) || normalize(item.eventName) === normalize(row.course?.name);
  });
  const owner = member.name?.trim() || member.username;
  return (
    <div className="pf-course-detail">
      <button type="button" className="pf-back" onClick={onBack}><ChevronLeft size={20} strokeWidth={3} />{readOnly ? "คอร์สที่เข้าร่วม" : "คอร์สของฉัน"}</button>
      <div className="pf-course-hero">
        <span className="pf-course-logo pf-course-logo--large">{row.course?.image ? <img src={row.course.image} alt="" /> : <GraduationCap size={52} />}</span>
        <h2>{row.course?.name || "คอร์ส HamsterHub"}</h2>
        {readOnly ? null : <p className="pf-course-price">{baht(pay.total)}</p>}
        <p className="pf-course-date">{courseDates(row.course)}</p>
      </div>
      <h3 className="pf-section-title pf-section-title--center">{readOnly ? "ผลงาน" : "ผลงานของคุณ"}</h3>
      {project ? (
        <ProjectBanner projects={[project]} onDetails={onProject} />
      ) : (
        <div className="pf-banner is-empty is-compact" role="img" aria-label="ยังไม่มีผลงานจากคอร์สนี้">
          <p className="pf-banner-empty-note">ยังไม่มีผลงานจากคอร์สนี้<br />อัปโหลดได้จากปุ่มด้านบนของหน้าโปรไฟล์</p>
        </div>
      )}
      {readOnly ? null : (
        <>
          <h3 className="pf-section-title pf-section-title--center">เกียรติบัตรของคุณ</h3>
          <CertificatePreview owner={owner} course={row.course?.name || ""} fileUrl={row.certificate?.fileUrl || certificate?.fileUrl} certId={row.certificate?.certId} issuedAt={row.certificate?.issuedAt} verifyUrl={row.certificate?.verifyUrl} templateRevisionId={row.certificate?.templateRevisionId} />
        </>
      )}
    </div>
  );
}

/* ───────────────────────── Project detail ───────────────────────── */

function ProjectDetail({ project, member, onBack }: { project: MemberGameAppearance; member: AggregateMember; onBack: () => void }) {
  const hero = project.posterSrc || project.iconSrc;
  const gallery = useMemo(() => [project.posterSrc, project.iconSrc].filter((value, index, list): value is string => Boolean(value) && list.indexOf(value) === index), [project]);
  const host = hostOf(project.videoUrl);
  const team = project.teamMembers?.length ? project.teamMembers : [{ name: member.username, username: member.username, profileSrc: member.profileSrc }];
  const ownerKey = normalize(member.username);
  return (
    <div className="pf-project">
      <div className="pf-project-hero">
        {isVideoFile(project.videoUrl) ? <video src={project.videoUrl} poster={hero} controls playsInline /> : hero ? <img src={hero} alt={project.title} /> : null}
        <button type="button" className="pf-project-close" onClick={onBack} aria-label="กลับ"><Minimize2 size={22} /></button>
      </div>
      <div className="pf-project-body">
        <div className="pf-project-main">
          <div className="pf-project-title">
            <h1>{project.title}</h1>
            {project.role ? <span>{project.role}</span> : null}
          </div>
          <p className="pf-project-meta">
            {project.event ? <span>{project.event}</span> : null}
            {project.event && host ? <i aria-hidden="true">|</i> : null}
            {host ? <a href={project.videoUrl} target="_blank" rel="noreferrer"><ExternalLink size={15} />{host}</a> : null}
          </p>
          <h2 className="pf-story-title">เรื่องราวของผลงาน</h2>
          <p className="pf-story">{project.description || "ผลงานนี้ยังไม่มีคำอธิบาย"}</p>
          <h2 className="pf-story-title pf-story-title--members">สมาชิกทีม</h2>
          <ul className="pf-members">
            {team.map((person, personIndex) => {
              const isOwner = normalize(person.username || person.name) === ownerKey || (personIndex === 0 && !project.teamMembers?.length);
              return (
                <li key={`${person.memberId || person.discordId || person.name}-${personIndex}`} title={person.name}>
                  <span className="pf-avatar pf-avatar--small">{person.profileSrc ? <img src={person.profileSrc} alt={person.name} /> : <UserRound size={18} />}</span>
                  {isOwner ? <Crown className="pf-crown" size={16} aria-label="เจ้าของผลงาน" /> : null}
                </li>
              );
            })}
          </ul>
        </div>
        {gallery.length ? <aside className="pf-project-gallery" aria-label="ภาพผลงาน">{gallery.map((src) => <img src={src} alt="" key={src} />)}</aside> : null}
      </div>
    </div>
  );
}

/* ───────────────────────── Account page ───────────────────────── */

type EditableKey = "fullname" | "nick" | "mobile" | "gradeLevel" | "school" | "birthDate";
const mobileDisplay = (value: string) => value.replace(/^(\d{3})(\d{3})(\d{4})$/, "$1-$2-$3");

function AccountPage() {
  const { member, refresh } = useAuth();
  const router = useRouter();
  const { busy: lineBusy, error: lineError, connect: connectLine, disconnect: disconnectLine } = useLineLink();
  const [editKey, setEditKey] = useState<EditableKey | null>(null);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const discordHref = `/api/join/discord/start?back=${encodeURIComponent("/profile/me?view=account")}`;
  if (!member) return null;

  // Every row saves on its own through the same endpoint the old dialog used; the other fields are sent unchanged.
  const startEdit = (key: EditableKey) => { setEditKey(key); setDraft(key === "birthDate" ? (member.birthDate || "").slice(0, 10) : (member[key] || "")); setError(""); };
  const cancelEdit = () => { if (!saving) { setEditKey(null); setError(""); } };
  const saveEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (!editKey) return;
    setSaving(true); setError("");
    try {
      const body = { fullname: member.fullname, nick: member.nick, age: member.age, school: member.school, gradeLevel: member.gradeLevel, mobile: member.mobile, [editKey]: draft.trim() };
      const response = await fetch("/api/auth/register", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success) throw new Error(data?.error || "บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง");
      await refresh();
      router.refresh();
      setEditKey(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง");
    } finally { setSaving(false); }
  };

  const rows: Array<{ icon: typeof UserRound; label: string; value: string; key?: EditableKey }> = [
    { icon: UserRound, label: "ชื่อ-นามสกุล", value: member.fullname, key: "fullname" },
    { icon: IdCard, label: "ชื่อเล่น", value: member.nick, key: "nick" },
    { icon: Phone, label: "เบอร์โทร", value: mobileDisplay(member.mobile), key: "mobile" },
    { icon: Cake, label: "วันเกิด", value: thaiDate(member.birthDate, true), key: "birthDate" },
    { icon: SignalHigh, label: "ระดับชั้น", value: GRADE_LEVEL_OPTIONS.find((option) => option.code === member.gradeLevel)?.short || member.gradeLevelLabel, key: "gradeLevel" },
    { icon: School, label: "โรงเรียน", value: member.school, key: "school" },
  ];
  return (
    <div className="pf-account">
      <h2 className="pf-account-title">ข้อมูลและความเป็นส่วนตัว</h2>
      <dl className="pf-card pf-info-list">
        {rows.map(({ icon: Icon, label, value, key }) => (
          <div key={label}>
            <Icon size={26} aria-hidden="true" />
            {key && editKey === key ? (
              <form className="pf-inline-edit" onSubmit={saveEdit}>
                <label><dt>{label}</dt>
                  {key === "gradeLevel" ? (
                    <select autoFocus required value={draft} onChange={(event) => setDraft(event.target.value)} disabled={saving}>
                      <option value="">เลือกระดับชั้นปัจจุบัน</option>
                      {GRADE_LEVEL_OPTIONS.map((option) => <option key={option.code} value={option.code}>{option.label}</option>)}
                    </select>
                  ) : key === "birthDate" ? (
                    <input autoFocus required type="date" value={draft} disabled={saving} min="1920-01-01" max={new Date().toISOString().slice(0, 10)}
                      onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === "Escape") cancelEdit(); }} />
                  ) : (
                    <input autoFocus required value={draft} disabled={saving}
                      type={key === "mobile" ? "tel" : "text"} inputMode={key === "mobile" ? "numeric" : undefined}
                      minLength={key === "mobile" ? 10 : undefined} maxLength={key === "mobile" ? 10 : undefined} pattern={key === "mobile" ? "[0-9]{10}" : undefined}
                      onChange={(event) => setDraft(key === "mobile" ? event.target.value.replace(/\D/g, "").slice(0, 10) : event.target.value)}
                      onKeyDown={(event) => { if (event.key === "Escape") cancelEdit(); }} />
                  )}
                </label>
                <button type="submit" className="pf-icon-button" aria-label={`บันทึก${label}`} disabled={saving}><Check size={18} /></button>
                <button type="button" className="pf-icon-button" aria-label="ยกเลิก" onClick={cancelEdit} disabled={saving}><X size={18} /></button>
                {error ? <p className="pf-error pf-inline-edit-error" role="alert">{error}</p> : null}
              </form>
            ) : (
              <>
                <span><dt>{label}</dt><dd>{value || "—"}</dd></span>
                {key ? <button type="button" className="pf-icon-button pf-row-pencil" aria-label={`แก้ไข${label}`} onClick={() => startEdit(key)} disabled={saving}><Pencil size={15} /></button> : null}
              </>
            )}
          </div>
        ))}
      </dl>
      <h2 className="pf-account-title pf-account-title--second">บัญชีที่เชื่อมต่อ</h2>
      <ul className="pf-card pf-service-list">
        <li>
          <span className="pf-service-name"><GoogleMark />Google<b>*</b></span>
          <span className="pf-verified"><BadgeCheck size={17} />ยืนยันแล้ว</span>
        </li>
        <li>
          <span className="pf-service-name"><DiscordMark />Discord<b>*</b></span>
          {member.discordId ? <span className="pf-verified"><BadgeCheck size={17} />ยืนยันแล้ว</span> : <a className="pf-verify" href={discordHref}>ยืนยัน</a>}
        </li>
        <li>
          <span className="pf-service-name"><LineMark />Line<b>*</b></span>
          {member.lineLinked
            ? <button type="button" className="pf-verified pf-verified--button" onClick={disconnectLine} disabled={lineBusy} title="ยกเลิกการเชื่อม LINE"><BadgeCheck size={17} />ยืนยันแล้ว</button>
            : <button type="button" className="pf-verify" onClick={connectLine} disabled={lineBusy}>{lineBusy ? "กำลังเชื่อม…" : "ยืนยัน"}</button>}
        </li>
      </ul>
      {member.lineLinked ? <button type="button" className="pf-edit-link" onClick={disconnectLine} disabled={lineBusy}>ยกเลิกการเชื่อม LINE</button> : null}
      {lineError ? <p className="pf-error" role="alert">{lineError}</p> : null}
    </div>
  );
}

function GoogleMark() {
  return <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path fill="currentColor" d="M21.35 11.1H12v2.98h5.35c-.23 1.4-1.6 4.1-5.35 4.1a5.9 5.9 0 1 1 0-11.8c1.9 0 3.17.8 3.9 1.5l2.1-2.03A8.77 8.77 0 0 0 12 3.3a8.9 8.9 0 1 0 0 17.8c5.14 0 8.55-3.6 8.55-8.7 0-.58-.06-1.02-.2-1.3Z" /></svg>;
}
function DiscordMark() {
  return <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path fill="currentColor" d="M5 3h14a2 2 0 0 1 2 2v17l-3-2.5-1-.9 .4 1.4H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm4.6 6.2c-.9 0-1.6.8-1.6 1.8s.7 1.8 1.6 1.8 1.6-.8 1.6-1.8-.7-1.8-1.6-1.8Zm4.8 0c-.9 0-1.6.8-1.6 1.8s.7 1.8 1.6 1.8 1.6-.8 1.6-1.8-.7-1.8-1.6-1.8Z" /></svg>;
}
function LineMark() {
  return <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path fill="currentColor" d="M12 2.5c-5.2 0-9.4 3.3-9.4 7.4 0 3.7 3.3 6.7 7.8 7.3.3.1.7.2.8.5.1.3.1.6 0 .9l-.1.8c0 .3-.2 1 .9.5s5.8-3.4 7.9-5.8c1.4-1.6 2.1-3.2 2.1-4.2 0-4.1-4.2-7.4-9.4-7.4Z" /><path fill="#fff" d="M7.4 12.9V8.5h.9v3.6h1.8v.8H7.4Zm3-4.4h.9v4.4h-.9V8.5Zm1.9 0h.9l1.9 2.7V8.5h.9v4.4h-.9l-1.9-2.7v2.7h-.9V8.5Zm5.3 0v.8h-1.6v.9h1.6v.8h-1.6v.9h1.6v.8h-2.5V8.5h2.5Z" /></svg>;
}

/* ───────────────────────── Root ───────────────────────── */

export function ProfileFigmaClient({ member, publicProfileUrl = "", profileLoadError = "", initialView = "profile", readOnly = false }: Props) {
  const router = useRouter();
  const { member: viewer } = useAuth();
  // Never mix the signed-in viewer's own account data into someone else's public profile.
  const account = readOnly ? null : viewer;
  const { logout } = useUnifiedAuth();
  const { rows: enrollmentRows, loading: coursesLoading, failed: coursesFailed, retry: retryCourses } = useEnrollments(!readOnly);
  const rows = useMemo(() => (readOnly ? coursesFromGames(member.games) : enrollmentRows), [readOnly, member.games, enrollmentRows]);
  const [view, setViewState] = useState<View>(initialView === "account" ? { name: "account" } : { name: "profile" });
  // Keep the browser Back button inside the profile: every view change is a history entry.
  const setView = useCallback((next: View) => {
    window.history.pushState({ pfView: next }, "");
    setViewState(next);
  }, []);
  useEffect(() => {
    window.history.replaceState({ pfView: initialView === "account" ? { name: "account" } : { name: "profile" } }, "");
    const onPop = (event: PopStateEvent) => setViewState((event.state?.pfView as View | undefined) ?? { name: "profile" });
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [initialView]);
  const [link, setLink] = useState(member.profileCustomization?.website || "");
  const [toast, setToast] = useState("");

  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(""), 3200); return () => window.clearTimeout(timer); }, [toast]);
  useEffect(() => { window.scrollTo({ top: 0 }); }, [view]);

  const grade = GRADE_LEVEL_OPTIONS.find((option) => option.code === account?.gradeLevel)?.short || "";
  const name = readOnly ? publicProfileHeadline(member) : account?.fullname?.trim() || member.name?.trim() || member.username;
  const avatar = member.profileCustomization?.avatar?.imageUrl || member.profileSrc || account?.profileImage || "";
  const games = member.games;

  const saveLink = async (value: string) => {
    if (value && !/^https?:\/\//i.test(value)) { setToast("ลิงก์ต้องขึ้นต้นด้วย http:// หรือ https://"); return false; }
    try {
      const response = await fetch("/api/profile/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ website: value, profileCustomization: { website: value } }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.success) throw new Error(payload?.message || payload?.error || "SAVE_FAILED");
      setLink(value);
      setToast("บันทึกลิงก์แล้ว");
      return true;
    } catch {
      setToast("บันทึกลิงก์ไม่สำเร็จ ลองใหม่อีกครั้ง");
      return false;
    }
  };

  // Badge colour + hero backdrop. `preview` shows the picker's choice before it is saved.
  const [look, setLook] = useState<Look>(() => lookOf(member.profileCustomization));
  const [lookPreview, setLookPreview] = useState<Look | null>(null);
  const shownLook = lookPreview ?? look;
  const saveLook = async (next: Look) => {
    try {
      const response = await fetch("/api/profile/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ profileCustomization: { crestTone: next.tone, banner: next.banner } }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.success) throw new Error(payload?.message || payload?.error || "SAVE_FAILED");
      setLook(next);
      setToast("บันทึกหน้าตาโปรไฟล์แล้ว");
      return true;
    } catch {
      setToast("บันทึกไม่สำเร็จ ลองใหม่อีกครั้ง");
      return false;
    }
  };

  const nick = (readOnly ? member.username : account?.nick || member.profileCustomization?.displayNickname || member.username || "").trim();
  const roleTags = [...new Set([...games.map((game) => game.role), ...(member.roles || [])].map((role) => String(role || "").trim()).filter(Boolean))].slice(0, 6);
  const badgeTag = ROLE_TAGS[normalize(roleTags[0])] || "นักสร้างผลงาน";
  const certificateCount = Math.max(member.certificates?.length || 0, rows.filter((row) => row.certificate).length);
  const scores = readOnly ? undefined : member.learnerScores;
  const reports = readOnly ? [] : member.reports || [];
  const tools = findTools(games, member.profileCustomization?.nowBuilding);
  const hasSkills = Boolean(tools.length || roleTags.length > 4 || member.profileCustomization?.nowBuilding || SCORE_LABELS.some(([key]) => Number(scores?.[key]) > 0));
  const hasReviews = reports.some((item) => item.report?.trim());
  const backdrop = shownLook.banner;
  const backdropMode = backdrop.mode === "image" && backdrop.imageUrl ? "image" : backdrop.mode === "color" ? "color" : "auto";
  const heroStyle = { "--hero-bg": backdrop.mode === "color" && backdrop.color ? backdrop.color : undefined, backgroundImage: backdrop.mode === "image" && backdrop.imageUrl ? `linear-gradient(rgba(29,23,18,${backdrop.overlay ?? 0.25}), rgba(29,23,18,${backdrop.overlay ?? 0.25})), url("${backdrop.imageUrl.replace(/["\\\s]/g, encodeURIComponent)}")` : undefined } as React.CSSProperties;
  // Kept here, not in ProfileTabs, so coming Back from a course or project lands on the same tab.
  const [profileTab, setProfileTab] = useState("pf-works");

  const signOut = async () => { await logout(); router.push("/"); };
  const upload = readOnly ? undefined : <SubmitProjectPanel triggerClassName="pf-pill pf-pill--ghost" triggerLabel="+ อัปโหลดผลงาน" href="/nest" onDone={() => router.refresh()} />;
  const openProject = (id: string) => setView({ name: "project", id, from: "profile" });
  const courseRow = view.name === "course" ? rows.find((row) => row.id === view.id) : undefined;
  const projectItem = view.name === "project" ? games.find((game) => game.id === view.id) : undefined;

  let content: React.ReactNode;
  let onProfile = false;
  if (view.name === "account" && !readOnly) {
    content = (
      <>
        <button type="button" className="pf-back pf-back--page" onClick={() => window.history.back()}><ChevronLeft size={20} strokeWidth={3} />โปรไฟล์</button>
        <AccountPage />
      </>
    );
  } else if (view.name === "invites" && !readOnly) {
    content = (
      <>
        <button type="button" className="pf-back pf-back--page" onClick={() => window.history.back()}><ChevronLeft size={20} strokeWidth={3} />โปรไฟล์</button>
        <InvitesPage rows={rows} />
      </>
    );
  } else if (view.name === "project" && projectItem) {
    content = <ProjectDetail project={projectItem} member={member} onBack={() => window.history.back()} />;
  } else if (view.name === "course" && courseRow) {
    content = <CourseDetail row={courseRow} member={member} onBack={() => window.history.back()} onProject={(id) => setView({ name: "project", id, from: "course" })} readOnly={readOnly} />;
  } else {
    onProfile = true;
    content = (
      <>
        {backdropMode === "image" ? null : <ContourBackdrop />}
        <div className="pf-stage">
        {backdropMode === "image" ? null : <AsciiHamsters />}
        <section className="pf-hero">
          <div className="pf-hero-inner">
            <div className="pf-hero-badge">
              <LanyardBadge nick={nick || name} name={name} avatar={avatar} tag={badgeTag} footer={[grade, member.slug ? `@${member.slug}` : ""].filter(Boolean).join(" | ")} tone={shownLook.tone} />
            </div>
            <div className="pf-hero-info" data-hamster-shy>
              <IdentityRow nick={nick} avatar={avatar} name={name} grade={grade} handle={member.slug} invited={member.invitedCount} refCode={member.referralCode} onInvites={() => setView({ name: "invites" })} link={link} onSaveLink={saveLink} onAccount={() => setView({ name: "account" })} onLogout={() => void signOut()} publicProfileUrl={publicProfileUrl} readOnly={readOnly}>
                <dl className="pf-stats">
                  <div><dt>ผลงาน</dt><dd>{games.length} <small>ชิ้น</small></dd></div>
                  {readOnly || !coursesLoading ? <div><dt>{readOnly ? "คอร์สที่เข้าร่วม" : "คอร์สที่เรียน"}</dt><dd>{rows.length} <small>คอร์ส</small></dd></div> : null}
                  {!readOnly && certificateCount ? <div><dt>เกียรติบัตร</dt><dd>{certificateCount} <small>ใบ</small></dd></div> : null}
                </dl>
                {roleTags.length ? <ul className="pf-tags" aria-label="บทบาทในผลงาน">{roleTags.slice(0, 4).map((role) => <li key={role}>{role}</li>)}</ul> : null}
                {readOnly ? null : <LookPicker value={look} onPreview={setLookPreview} onSave={saveLook} />}
              </IdentityRow>
            </div>
            <WorkShowcase games={games} onDetails={openProject} uploadSlot={upload} readOnly={readOnly} />
          </div>
        </section>
        <ProfileTabs active={profileTab} setActive={setProfileTab} tabs={([
          { id: "pf-works", label: `ผลงาน ${games.length}`, content: <WorksPanel games={games} onDetails={openProject} uploadSlot={upload} readOnly={readOnly} /> },
          hasSkills ? { id: "pf-skills", label: "เก่งอะไร", content: <SkillsSection scores={scores} roles={roleTags} nowBuilding={member.profileCustomization?.nowBuilding} tools={tools} /> } : null,
          hasReviews ? { id: "pf-reviews", label: "รีวิว", content: <ReviewsSection reports={reports} /> } : null,
          rows.length || coursesLoading || coursesFailed ? { id: "pf-courses", label: "คอร์ส", content: <CourseTimeline games={games} member={member} readOnly={readOnly} rows={rows} loading={coursesLoading} failed={coursesFailed} onRetry={retryCourses} onOpen={(id) => setView({ name: "course", id })} /> } : null,
        ] as Array<ProfileTab | null>).filter((tab): tab is ProfileTab => Boolean(tab))} />
        </div>
      </>
    );
  }

  return (
    <main className="pf-root" data-backdrop={onProfile ? backdropMode : undefined} style={onProfile ? heroStyle : undefined}>
      <Navbar />
      {profileLoadError ? <p className="pf-notice" role="alert">{profileLoadError}</p> : null}
      <div className={`pf-page pf-page--${view.name}`}>{content}</div>
      {toast ? <div className="pf-toast" role="status">{toast}</div> : null}
    </main>
  );
}
