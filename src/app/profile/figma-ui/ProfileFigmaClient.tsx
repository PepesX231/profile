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
  LayoutGrid,
  LogOut,
  MessageSquareQuote,
  Minimize2,
  MoreVertical,
  Paintbrush,
  Pause,
  Pencil,
  Play,
  Phone,
  School,
  SignalHigh,
  Star,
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
/** Page backgrounds. "เรียบ" (plain) is the default; the coloured ones keep the drifting lines; the pictures are art made in Figma. */
const BACKDROPS: Array<{ label: string; banner: Look["banner"]; thumb?: string }> = [
  { label: "เรียบ", banner: { mode: "auto" } },
  { label: "แฮมสเตอร์", banner: { mode: "color", color: "#FFF4E8" } },
  { label: "พีช", banner: { mode: "color", color: "#FFE3C2" } },
  { label: "มิ้นต์", banner: { mode: "color", color: "#DDF3E8" } },
  { label: "ฟ้า", banner: { mode: "color", color: "#E1EEFB" } },
  { label: "ม่วง", banner: { mode: "color", color: "#ECEAFD" } },
  { label: "ทุ่งหญ้า", banner: { mode: "image", imageUrl: "/profile/backgrounds/field.webp", overlay: 0 }, thumb: "/profile/backgrounds/field-thumb.webp" },
  { label: "เมืองพิกเซล", banner: { mode: "image", imageUrl: "/profile/backgrounds/pixel.webp", overlay: 0 }, thumb: "/profile/backgrounds/pixel-thumb.webp" },
  { label: "โปสเตอร์ภูเขา", banner: { mode: "image", imageUrl: "/profile/backgrounds/poster.webp", overlay: 0 }, thumb: "/profile/backgrounds/poster-thumb.webp" },
  { label: "เมืองเงาแดง", banner: { mode: "image", imageUrl: "/profile/backgrounds/noir.webp", overlay: 0 }, thumb: "/profile/backgrounds/noir-thumb.webp" },
];
/** The strip across the top. "เรียบ" (plain, light) is the default; the owner picks another in แต่งโปรไฟล์ (kept on this device). */
type CoverStyle = "plain" | "hamster" | "silk" | "topo" | "dotwave" | "stars" | "rays" | "grid";
const COVER_STYLES: Array<{ id: CoverStyle; label: string }> = [
  { id: "plain", label: "เรียบ" },
  { id: "hamster", label: "แฮมสเตอร์" },
  { id: "silk", label: "แสงน้ำเงิน" },
  { id: "topo", label: "เส้นภูเขา" },
  { id: "dotwave", label: "คลื่นจุด" },
  { id: "stars", label: "ดวงดาว" },
  { id: "rays", label: "แสงพุ่ง" },
  { id: "grid", label: "ตาราง" },
];
const COVER_KEY = "hh-profile-cover";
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
  spin: number; spinSpeed: number; zoom: number; trail: Array<{ x: number; y: number }>;
};

/**
 * The tab bar draws the hamster as a hologram when it walks into the bar. The hamster canvas
 * leaves this painter here each frame; the bar calls it with its own offset and canvas.
 */
const hamsterHologram: {
  paint: ((context: CanvasRenderingContext2D, dx: number, dy: number) => void) | null;
  /** Is any hamster inside a strip that starts dy below the stage's top and is this tall? */
  hits: ((dy: number, height: number) => boolean) | null;
  stage: HTMLElement | null;
} = { paint: null, hits: null, stage: null };

/** What the hamster leaves behind as it walks: a few pixels and code characters that float up and fade. */
type TrailBit = { x: number; y: number; life: number; glyph: string; color: string };
const TRAIL_GLYPHS = ["■", "■", "■", "0", "1", "<", ">", "{", "}", ";", "/", "="];
const TRAIL_COLORS = ["#FF7A1A", "#FF7A1A", "#1D1712", "#C9A24A"];
const TRAIL_LIFE = 54;

/** A sprite redrawn as a cyan hologram: brightness kept, every other pixel row dimmed like scan lines. */
function hologramOf(sprite: HTMLCanvasElement, cellPx: number) {
  const holo = document.createElement("canvas");
  holo.width = sprite.width;
  holo.height = sprite.height;
  const context = holo.getContext("2d");
  const source = sprite.getContext("2d");
  if (!context || !source || !sprite.width) return holo;
  const picture = source.getImageData(0, 0, sprite.width, sprite.height);
  const { data } = picture;
  const row = Math.max(1, Math.round(cellPx / 2));
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const y = Math.floor(i / 4 / sprite.width);
    const light = (data[i] * .3 + data[i + 1] * .59 + data[i + 2] * .11) / 255;
    const scan = Math.floor(y / row) % 2 ? .45 : 1;
    data[i] = 80 + light * 150;
    data[i + 1] = 220 + light * 35;
    data[i + 2] = 255;
    data[i + 3] = (110 + light * 145) * scan;
  }
  context.putImageData(picture, 0, 0);
  return holo;
}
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
    let holograms: HTMLCanvasElement[] = []; // the same sprites as holograms, drawn by the tab bar
    let shy: DOMRect[] = [];
    let herd: Hamster[] = [];
    let seeds: Seed[] = [];
    let puffs: Puff[] = [];
    let bits: TrailBit[] = [];
    // Only the spots drawn last frame are wiped, not the whole canvas (it is as tall as the page).
    let dirty: number[] = [];
    const mark = (x: number, y: number, w: number, h: number) => { dirty.push(x - 2, y - 2, w + 4, h + 4); };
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
      // a box laid out with display: contents has no size of its own: use the boxes of its parts instead
      const boxes = (element: Element): DOMRect[] => getComputedStyle(element).display === "contents"
        ? [...element.children].flatMap(boxes)
        : [element.getBoundingClientRect()];
      shy = [...stage.querySelectorAll<HTMLElement>("[data-hamster-shy]")].flatMap(boxes).filter((box) => box.width && box.height).map((box) =>
        new DOMRect(box.left - origin.left - 12, box.top - origin.top - 12, box.width + 24, box.height + 24));
    };
    const say = (hamster: Hamster, text: string, life = 60) => { hamster.emote = { text, life }; };
    const hop = (hamster: Hamster, power = 1) => { if (hamster.jump <= 0) hamster.jumpSpeed = cell * .55 * power; };
    const spawn = (count: number) => {
      herd = [];
      for (let tries = 0; herd.length < count && tries < 400; tries += 1) {
        const x = Math.random() * width;
        const y = Math.random() * height;
        if (!blocked(x, y)) herd.push({ x, y, heading: Math.random() < .5 ? 0 : Math.PI, speed: 0, step: 0, mode: "walk", timer: 60 + Math.random() * 120, flee: 0, blink: 60 + Math.random() * 200, jump: 0, jumpSpeed: 0, seed: -1, emote: null, spin: 0, spinSpeed: 0, zoom: 0, trail: [] });
      }
    };
    const feet = (hamster: Hamster) => ({ x: hamster.x + size().w / 2, y: hamster.y + size().h });
    const draw = () => {
      for (let i = 0; i < dirty.length; i += 4) context.clearRect(dirty[i], dirty[i + 1], dirty[i + 2], dirty[i + 3]);
      dirty = [];
      const { w, h } = size();
      for (const bit of bits) {
        context.globalAlpha = Math.max(0, bit.life / TRAIL_LIFE) * .75;
        context.fillStyle = bit.color;
        if (bit.glyph === "■") {
          context.fillRect(bit.x, bit.y, cell * .7, cell * .7);
          mark(bit.x, bit.y, cell, cell);
        } else {
          context.font = `700 ${Math.round(cell * 1.6)}px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace`;
          context.textAlign = "left";
          context.textBaseline = "top";
          context.fillText(bit.glyph, bit.x, bit.y);
          mark(bit.x, bit.y, cell * 1.6, cell * 2);
        }
      }
      context.globalAlpha = 1;
      for (const seed of seeds) {
        mark(seed.x - cell, seed.y - cell * 1.2, cell * 2, cell * 2);
        context.fillStyle = "#3B2A1E";
        context.fillRect(seed.x - cell * .5, seed.y - cell, cell, cell * 1.6);
        context.fillStyle = "#E9DCC6";
        context.fillRect(seed.x - cell * .12, seed.y - cell * .8, cell * .24, cell * 1.2);
      }
      for (const puff of puffs) {
        context.globalAlpha = Math.max(0, puff.life / 24) * .5;
        context.fillStyle = "#C9AE91";
        context.fillRect(puff.x - puff.size / 2, puff.y - puff.size / 2, puff.size, puff.size);
        mark(puff.x - puff.size / 2, puff.y - puff.size / 2, puff.size, puff.size);
      }
      context.globalAlpha = 1;
      for (const hamster of [...herd].sort((a, b) => a.y - b.y)) {
        paintHamsterOn(context, hamster, sprites, true);
        // room for spin, squash, the jump and the speech bubble above
        const base = feet(hamster);
        mark(base.x - w * 1.1 - 40, base.y - hamster.jump - h * 1.3 - cell * 7 - 24, w * 2.2 + 80, hamster.jump + h * 1.3 + cell * 9 + 24);
        for (const ghost of hamster.trail) mark(ghost.x, ghost.y, w, h);
      }
    };
    /** One hamster: afterimages, shadow, the sprite with squash and spin, and its speech bubble. */
    const paintHamsterOn = (context: CanvasRenderingContext2D, hamster: Hamster, set: HTMLCanvasElement[], withShadow: boolean) => {
      {
        const { w, h } = size();
        const facingLeft = Math.cos(hamster.heading) < 0;
        const walking = hamster.speed > 0.08 && hamster.mode === "walk";
        const shut = hamster.mode === "sleep" || hamster.blink < 6;
        const sprite = set[(shut ? 2 : walking ? Math.floor(hamster.step) % 2 : 0) * 2 + (facingLeft ? 1 : 0)];
        if (!sprite) return;
        const base = feet(hamster);
        // afterimages while doing zoomies
        hamster.trail.forEach((ghost, ghostIndex) => {
          context.globalAlpha = (ghostIndex + 1) / (hamster.trail.length + 1) * .35;
          context.drawImage(sprite, ghost.x, ghost.y, w, h);
        });
        context.globalAlpha = 1;
        // ground shadow
        if (withShadow) {
          context.fillStyle = "rgba(29, 23, 18, .12)";
          context.beginPath();
          context.ellipse(base.x, base.y - cell * .3, w * .36 * (1 - Math.min(hamster.jump, 30) / 90), cell * .7, 0, 0, Math.PI * 2);
          context.fill();
        }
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
        if (hamster.spin) {
          // backflip turns around the middle of the body
          context.translate(0, -h / 2);
          context.rotate(facingLeft ? hamster.spin : -hamster.spin);
          context.translate(0, h / 2);
        }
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
        hamster.spin += hamster.spinSpeed;
        if (hamster.jump <= 0) {
          hamster.jump = 0; hamster.jumpSpeed = 0;
          if (hamster.spinSpeed) {
            // stuck the landing: a little dust ring
            hamster.spin = 0; hamster.spinSpeed = 0;
            for (let k = 0; k < 6; k += 1) puffs.push({ x: feet(hamster).x + (k - 2.5) * cell * 1.2, y: feet(hamster).y - 2, life: 24, size: cell * (.5 + Math.random() * .6) });
            say(hamster, "เป๊ะ!", 50);
          }
        }
      }
      if (hamster.zoom > 0) {
        hamster.zoom -= 1;
        hamster.trail.push({ x: hamster.x, y: hamster.y - hamster.jump });
        if (hamster.trail.length > 6) hamster.trail.shift();
      } else if (hamster.trail.length) hamster.trail.shift();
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
      } else if (hamster.zoom > 0) {
        target = 6;
        if (hamster.zoom % 14 === 0) hamster.heading += (Math.random() < .5 ? -1 : 1) * (1.2 + Math.random());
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
      if (hamster.speed > .5 && tick % (hamster.zoom > 0 ? 3 : 9) === 0 && bits.length < 24) {
        const foot = feet(hamster);
        bits.push({
          x: foot.x - Math.cos(hamster.heading) * w * .45 + (Math.random() - .5) * cell * 2,
          y: foot.y - cell * (1 + Math.random() * 5),
          life: TRAIL_LIFE,
          glyph: TRAIL_GLYPHS[Math.floor(Math.random() * TRAIL_GLYPHS.length)],
          color: TRAIL_COLORS[Math.floor(Math.random() * TRAIL_COLORS.length)],
        });
      }
    };
    // A fixed 60 steps a second, so hamsters walk at the same speed on 60, 120 and 144 Hz screens,
    // and a fast screen doesn't do double the work.
    let lastTime = -1;
    let owed = 0;
    const phone = window.matchMedia("(max-width: 560px)");
    let skip = false;
    const step = (now: number) => {
      frame = 0;
      owed += lastTime < 0 ? 1000 / 60 : Math.min(now - lastTime, 100);
      lastTime = now;
      let moved = false;
      while (owed >= 1000 / 60 - .5) {
        owed -= 1000 / 60;
        tick += 1;
        if (tick % 45 === 0) measure();
        herd.forEach(move);
        puffs = puffs.filter((puff) => (puff.life -= 1) > 0);
        bits = bits.filter((bit) => { bit.y -= .35; return (bit.life -= 1) > 0; });
        moved = true;
      }
      // phones: draw every other frame (30 a second) to save battery and keep scrolling smooth; the walk speed is unchanged
      if (moved && (!phone.matches || (skip = !skip))) draw();
      if (visible && !document.hidden && !motion.matches) frame = requestAnimationFrame(step);
    };
    const start = () => { if (!frame && !motion.matches && visible && !document.hidden) { lastTime = -1; owed = 0; frame = requestAnimationFrame(step); } };
    const resize = () => {
      // pixel art: drawn 1:1 and enlarged by the browser without smoothing (CSS image-rendering), so it looks the same
      // while the canvas, which is as big as the page area, has a quarter of the pixels on sharp screens
      const ratio = 1;
      width = stage.clientWidth;
      height = stage.clientHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      dirty = [];
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.imageSmoothingEnabled = false;
      const nextCell = width < 560 ? 5 : 8;
      if (nextCell !== cell || !sprites.length) {
        cell = nextCell;
        sprites = [0, 1, 2].flatMap((pose) => [paintHamster(cell, pose, false, ratio), paintHamster(cell, pose, true, ratio)]);
        holograms = sprites.map((sprite) => hologramOf(sprite, cell * ratio));
      }
      measure();
      if (!herd.length || herd.some((hamster) => blocked(hamster.x, hamster.y))) spawn(1);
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
      if (target?.closest("a, button, input, textarea, select, label, [role=tab], .pf-lanyard, .pf-showcase, .pf-bigwork, [data-hamster-shy]")) return;
      const point = local(event);
      const { w, h } = size();
      const hit = herd.find((hamster) => point.x > hamster.x && point.x < hamster.x + w && point.y > hamster.y - hamster.jump && point.y < hamster.y + h);
      if (hit) {
        hit.mode = "walk"; hit.flee = 0;
        const roll = Math.random();
        if (roll < .4 && hit.jump <= 0) { hit.jumpSpeed = cell * .95; hit.spinSpeed = (Math.PI * 2) / 26; say(hit, "ฮึบ!", 30); }
        else if (roll < .75) { hit.zoom = 70; hit.heading = Math.random() * Math.PI * 2; say(hit, "ซิ่ง!", 50); }
        else { hop(hit, 1.3); say(hit, "♥", 60); }
        start();
        return;
      }
      if (seeds.length >= 6 || blocked(point.x - w / 2, point.y - h)) return;
      seeds.push({ x: point.x, y: point.y, id: (seedId += 1) });
      start();
      if (motion.matches) draw();
    };
    const onLeave = () => { pointer = { x: -999, y: -999 }; };
    const sizeObserver = new ResizeObserver(resize);
    sizeObserver.observe(stage);
    hamsterHologram.stage = stage;
    hamsterHologram.hits = (dy, stripHeight) => herd.some((hamster) => {
      const top = hamster.y - hamster.jump - cell * 2 + dy;
      return top < stripHeight && hamster.y + size().h + dy > 0;
    });
    hamsterHologram.paint = (target, dx, dy) => {
      target.save();
      target.translate(dx, dy);
      for (const hamster of herd) paintHamsterOn(target, hamster, holograms, false);
      target.restore();
    };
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
      hamsterHologram.paint = null;
      hamsterHologram.hits = null;
      hamsterHologram.stage = null;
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
 * Draws the drifting contour lines onto a canvas and keeps them moving, about 20 frames a second.
 * Self-contained on purpose (no outside names): the page runs it inside a background worker when the
 * browser can, so the drawing never slows down scrolling or the hamsters, and on the page itself when it can't.
 */
function runContours(canvas: HTMLCanvasElement | OffscreenCanvas) {
  const context = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
  const gap = 14;
  const levels = [-1.8, -1.35, -.9, -.45, 0, .45, .9, 1.35, 1.8];
  let width = 0;
  let height = 0;
  let columns = 0;
  let rows = 0;
  let field = new Float32Array(0);
  let time = Math.random() * 100;
  let timer: ReturnType<typeof setTimeout> | 0 = 0;
  let running = false;
  const sample = (x: number, y: number, t: number) =>
    Math.sin(x * .0062 + Math.sin(y * .0047 + t * .31) * 1.6)
    + Math.sin(y * .0071 + Math.sin(x * .0053 - t * .23) * 1.4)
    + .55 * Math.sin((x + y) * .0039 + t * .17);
  // Marching squares; a frame allocates nothing.
  const draw = () => {
    if (!context) return;
    const stride = columns + 1;
    for (let row = 0; row <= rows; row += 1) for (let column = 0; column <= columns; column += 1) field[row * stride + column] = sample(column * gap, row * gap, time);
    context.clearRect(0, 0, width, height);
    context.lineWidth = 1;
    for (let index = 0; index < levels.length; index += 1) {
      const level = levels[index];
      context.strokeStyle = index === 4 ? "rgba(168, 66, 12, .22)" : "rgba(90, 46, 20, .13)";
      context.beginPath();
      for (let row = 0; row < rows; row += 1) {
        const top = row * stride, below = top + stride, y = row * gap;
        for (let column = 0; column < columns; column += 1) {
          const a = field[top + column], b = field[top + column + 1], c = field[below + column + 1], d = field[below + column];
          const kind = (a > level ? 8 : 0) | (b > level ? 4 : 0) | (c > level ? 2 : 0) | (d > level ? 1 : 0);
          if (kind === 0 || kind === 15) continue;
          const x = column * gap;
          const tx = x + gap * ((level - a) / (b - a || 1e-6));
          const ry = y + gap * ((level - b) / (c - b || 1e-6));
          const bx = x + gap * ((level - d) / (c - d || 1e-6));
          const ly = y + gap * ((level - a) / (d - a || 1e-6));
          switch (kind) {
            case 1: case 14: context.moveTo(x, ly); context.lineTo(bx, y + gap); break;
            case 2: case 13: context.moveTo(bx, y + gap); context.lineTo(x + gap, ry); break;
            case 3: case 12: context.moveTo(x, ly); context.lineTo(x + gap, ry); break;
            case 4: case 11: context.moveTo(tx, y); context.lineTo(x + gap, ry); break;
            case 5: context.moveTo(x, ly); context.lineTo(tx, y); context.moveTo(bx, y + gap); context.lineTo(x + gap, ry); break;
            case 6: case 9: context.moveTo(tx, y); context.lineTo(bx, y + gap); break;
            case 7: case 8: context.moveTo(x, ly); context.lineTo(tx, y); break;
            default: context.moveTo(tx, y); context.lineTo(x + gap, ry); context.moveTo(x, ly); context.lineTo(bx, y + gap);
          }
        }
      }
      context.stroke();
    }
  };
  const tick = () => {
    timer = 0;
    if (!running) return;
    // narrow screens (phones): half the frames, same speed
    const slow = width < 600;
    time += slow ? .036 : .018;
    draw();
    timer = setTimeout(tick, slow ? 100 : 50);
  };
  return {
    resize(nextWidth: number, nextHeight: number, ratio: number) {
      width = nextWidth;
      height = nextHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context?.setTransform(ratio, 0, 0, ratio, 0, 0);
      columns = Math.ceil(width / gap);
      rows = Math.ceil(height / gap);
      field = new Float32Array((columns + 1) * (rows + 1));
      draw();
    },
    run(on: boolean) {
      running = on;
      if (on && !timer) timer = setTimeout(tick, 50);
      if (!on && timer) { clearTimeout(timer); timer = 0; }
    },
  };
}

type ContourMessage = { type: "init"; canvas: OffscreenCanvas } | { type: "resize"; width: number; height: number; ratio: number } | { type: "run"; on: boolean };

const contourWorkers = new WeakMap<HTMLCanvasElement, Worker>();

/** Starts runContours in a worker made from its own source (no extra file, nothing fetched). Null if the browser can't.
 *  A canvas can be handed to a worker only once, so a canvas keeps its worker if the effect runs again. */
function contourWorker(canvas: HTMLCanvasElement) {
  const existing = contourWorkers.get(canvas);
  if (existing) return existing;
  if (typeof Worker === "undefined" || typeof OffscreenCanvas === "undefined" || !("transferControlToOffscreen" in canvas)) return null;
  try {
    const source = `const runContours = ${runContours.toString()};
let painter = null;
self.onmessage = (event) => {
  const message = event.data;
  if (message.type === "init") painter = runContours(message.canvas);
  else if (message.type === "resize") painter && painter.resize(message.width, message.height, message.ratio);
  else if (message.type === "run") painter && painter.run(message.on);
};`;
    const url = URL.createObjectURL(new Blob([source], { type: "text/javascript" }));
    const worker = new Worker(url);
    URL.revokeObjectURL(url);
    const offscreen = canvas.transferControlToOffscreen();
    worker.postMessage({ type: "init", canvas: offscreen } satisfies ContourMessage, [offscreen]);
    contourWorkers.set(canvas, worker);
    return worker;
  } catch {
    return null;
  }
}

/**
 * Backdrop from the two refs: slow-drifting contour lines (topographic map) over soft warm glows.
 * A fixed canvas behind the page; stops when the tab is hidden, still for reduced motion.
 */
function ContourBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const worker = contourWorker(canvas);
    const local = worker ? null : runContours(canvas);
    const send = (message: ContourMessage) => {
      if (worker) worker.postMessage(message);
      else if (local && message.type === "resize") local.resize(message.width, message.height, message.ratio);
      else if (local && message.type === "run") local.run(message.on);
    };
    // the lines are faint and 1px, so a 1:1 canvas looks the same and has a quarter of the pixels on sharp screens
    const resize = () => send({ type: "resize", width: window.innerWidth, height: window.innerHeight, ratio: 1 });
    const start = () => send({ type: "run", on: !motion.matches && !document.hidden });
    window.addEventListener("resize", resize);
    document.addEventListener("visibilitychange", start);
    motion.addEventListener("change", start);
    resize();
    start();
    return () => {
      send({ type: "run", on: false });
      // end the worker only when the canvas is really gone (not on a quick re-run of this effect)
      if (worker) setTimeout(() => { if (!canvas.isConnected) { worker.terminate(); contourWorkers.delete(canvas); } }, 0);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", start);
      motion.removeEventListener("change", start);
    };
  }, []);
  return (
    <div className="pf-ambient" aria-hidden="true">
      <i className="pf-glow pf-glow--a" />
      <i className="pf-glow pf-glow--b" />
      {/* keyed so a remount (e.g. fast refresh) gets a fresh canvas: one handed to a worker can't be reused */}
      <canvas ref={canvasRef} key="contours" />
    </div>
  );
}

/** "แต่งโปรไฟล์": badge colour + backdrop, previewed live, saved together. */

/** แต่งโปรไฟล์: cover, page background and badge colour. Opened from the ⋯ menu; shows each choice before it is saved. */
function LookPicker({ open, onClose, value, onPreview, onSave, cover, onCoverPreview, onCoverSave }: { open: boolean; onClose: () => void; value: Look; onPreview: (look: Look | null) => void; onSave: (look: Look) => Promise<boolean>; cover: CoverStyle; onCoverPreview: (cover: CoverStyle | null) => void; onCoverSave: (cover: CoverStyle) => void }) {
  const [draft, setDraft] = useState(value);
  const [coverDraft, setCoverDraft] = useState(cover);
  const [saving, setSaving] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const pick = (next: Look) => { setDraft(next); onPreview(next); };
  const pickCover = (next: CoverStyle) => { setCoverDraft(next); onCoverPreview(next); };
  const close = useCallback(() => { onClose(); onPreview(null); onCoverPreview(null); }, [onClose, onPreview, onCoverPreview]);
  useEffect(() => { if (open) { setDraft(value); setCoverDraft(cover); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!open) return;
    const outside = (event: MouseEvent) => { if (!boxRef.current?.contains(event.target as Node)) close(); };
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    document.addEventListener("mousedown", outside);
    document.addEventListener("keydown", escape);
    return () => { document.removeEventListener("mousedown", outside); document.removeEventListener("keydown", escape); };
  }, [open, close]);
  if (!open) return null;
  const sameBackdrop = (banner: Look["banner"]) => banner.mode === draft.banner.mode && (banner.mode !== "color" || banner.color === draft.banner.color) && (banner.mode !== "image" || banner.imageUrl === draft.banner.imageUrl);
  return (
    <div className="pf-look" ref={boxRef}>
      <div className="pf-look-panel" role="dialog" aria-label="แต่งโปรไฟล์">
        <p className="pf-look-label">ปก</p>
        <div className="pf-look-row">
          {COVER_STYLES.map((option) => (
            <button type="button" key={option.id} className="pf-look-backdrop" aria-pressed={coverDraft === option.id} onClick={() => pickCover(option.id)}>
              <i className="pf-cover-chip" data-cover={option.id} />{option.label}
            </button>
          ))}
        </div>
        <p className="pf-look-label">พื้นหลัง</p>
        <div className="pf-look-row">
          {BACKDROPS.map((option) => (
            <button type="button" key={option.label} className="pf-look-backdrop" aria-pressed={sameBackdrop(option.banner)} onClick={() => pick({ ...draft, banner: option.banner })}>
              <i style={{ background: option.thumb ? `center / cover url("${option.thumb}")` : option.banner.mode === "color" ? option.banner.color : "#FFFFFF" }} />{option.label}
            </button>
          ))}
        </div>
        <p className="pf-look-label">สีบัตร</p>
        <div className="pf-look-row">
          {(Object.keys(TONES) as Tone[]).map((tone) => (
            <button type="button" key={tone} className="pf-look-swatch" aria-pressed={draft.tone === tone} aria-label={`บัตรสี${TONES[tone].label}`} style={{ background: TONES[tone].bg }} onClick={() => pick({ ...draft, tone })} />
          ))}
        </div>
        <div className="pf-look-actions">
          <button type="button" className="pf-text-button" onClick={close} disabled={saving}>ยกเลิก</button>
          <button type="button" className="pf-pill pf-pill--ink" disabled={saving} onClick={async () => { setSaving(true); const ok = await onSave(draft); setSaving(false); if (ok) { onCoverSave(coverDraft); close(); } }}>{saving ? "กำลังบันทึก…" : "บันทึก"}</button>
        </div>
      </div>
    </div>
  );
}

/* ───────────────────────── Tabs (Fastwork-style: one panel at a time) ───────────────────────── */

/**
 * Behind the tab bar: a dark strip with silky threads of warm light that slowly fold and drift.
 * When the hamster walks into the strip it is drawn here as a flickering pixel hologram.
 * About 30 frames a second, only while on screen; one still frame for reduced motion.
 */
function TabSilk() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    const bar = canvas?.parentElement;
    const context = canvas?.getContext("2d");
    if (!canvas || !bar || !context) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let width = 0, height = 0, raf = 0, last = 0, visible = true;
    const THREADS = 26;
    const paint = (now: number) => {
      const t = motion.matches ? 8 : now / 1000;
      context.globalCompositeOperation = "source-over";
      context.globalAlpha = 1;
      context.fillStyle = "#150F0B";
      context.fillRect(0, 0, width, height);
      context.globalCompositeOperation = "lighter";
      const gx = width * (.5 + .32 * Math.sin(t * .21));
      const glow = context.createRadialGradient(gx, height * .8, 0, gx, height * .8, Math.max(width * .32, 120));
      glow.addColorStop(0, "rgba(255, 122, 26, .30)");
      glow.addColorStop(1, "rgba(255, 122, 26, 0)");
      context.fillStyle = glow;
      context.fillRect(0, 0, width, height);
      context.lineWidth = 1;
      for (let sheet = 0; sheet < 2; sheet += 1) {
        const phase = t * (.32 + sheet * .11) + sheet * 2.1;
        for (let k = 0; k < THREADS; k += 1) {
          const u = k / (THREADS - 1);
          const y0 = height * (.9 - .55 * u) + Math.sin(phase + u * 1.4) * height * .2;
          const y3 = height * (.1 + .65 * u) + Math.cos(phase * .8 + u * 2) * height * .22;
          const c1 = height * (.5 + .95 * Math.sin(phase * 1.1 + u * .9));
          const c2 = height * (.5 - .95 * Math.cos(phase * .9 + u * 1.3));
          const alpha = Math.pow(Math.sin(u * Math.PI), 1.5) * (sheet ? .13 : .18);
          context.strokeStyle = sheet ? `rgba(255, 205, 150, ${alpha})` : `rgba(255, 128, 40, ${alpha})`;
          context.beginPath();
          context.moveTo(-10, y0);
          context.bezierCurveTo(width * .33, c1, width * .66, c2, width + 10, y3);
          context.stroke();
        }
      }
      context.globalCompositeOperation = "source-over";
      const stage = hamsterHologram.stage;
      const from = stage?.getBoundingClientRect();
      const to = from ? bar.getBoundingClientRect() : null;
      if (hamsterHologram.paint && from && to && hamsterHologram.hits?.(from.top - to.top, height)) {
        context.save();
        context.globalAlpha = .82 + Math.sin(now / 41) * .12;
        context.shadowColor = "rgba(110, 235, 255, .9)";
        context.shadowBlur = 10;
        hamsterHologram.paint(context, from.left - to.left, from.top - to.top);
        if (!motion.matches && Math.random() < .05) {
          // a quick glitch: the hologram jumps sideways for a frame
          context.globalAlpha = .35;
          hamsterHologram.paint(context, from.left - to.left + 4, from.top - to.top);
        }
        context.restore();
      }
    };
    const phoneBar = window.matchMedia("(max-width: 560px)");
    const frame = (now: number) => {
      raf = 0;
      if (!visible || document.hidden || motion.matches) return;
      if (now - last > (phoneBar.matches ? 100 : 40)) { last = now; paint(now); }
      raf = requestAnimationFrame(frame);
    };
    const start = () => { if (!raf && visible && !document.hidden && !motion.matches) raf = requestAnimationFrame(frame); };
    const resize = () => {
      const ratio = Math.min(window.devicePixelRatio || 1, 1.5);
      width = bar.clientWidth;
      height = bar.clientHeight;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      context.imageSmoothingEnabled = false;
      paint(performance.now());
    };
    const sizeObserver = new ResizeObserver(resize);
    sizeObserver.observe(bar);
    const viewObserver = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; start(); });
    viewObserver.observe(bar);
    document.addEventListener("visibilitychange", start);
    motion.addEventListener("change", resize);
    resize();
    start();
    return () => {
      cancelAnimationFrame(raf);
      sizeObserver.disconnect();
      viewObserver.disconnect();
      document.removeEventListener("visibilitychange", start);
      motion.removeEventListener("change", resize);
    };
  }, []);
  return <canvas className="pf-tabs-silk" ref={canvasRef} aria-hidden="true" />;
}

type ProfileTab = { id: string; label: string; content: ReactNode };

/** Icons for the phone's bottom bar (on wider screens the tabs show words only). */
const TAB_ICONS: Record<string, typeof LayoutGrid> = {
  "pf-works": LayoutGrid,
  "pf-skills": Star,
  "pf-reviews": MessageSquareQuote,
  "pf-about": UserRound,
  "pf-courses": GraduationCap,
};

function ProfileTabs({ tabs, active, setActive }: { tabs: ProfileTab[]; active: string; setActive: (id: string) => void }) {
  const listRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = tabs.find((tab) => tab.id === active) ?? tabs[0];
  // Clicking a tab takes you down to it: the bar settles at its sticky spot and the new section starts right under it.
  const open = (id: string) => {
    setActive(id);
    requestAnimationFrame(() => {
      const root = rootRef.current;
      const bar = root?.querySelector<HTMLElement>(".pf-tabs");
      if (!root || !bar) return;
      // On phones the bar is pinned to the bottom of the screen (position: fixed), so its "top" is far down the screen
      // and must not be used: there the section simply starts a little below the top edge.
      const target = () => {
        const pinned = getComputedStyle(bar).position === "fixed";
        // (on phones the site's menu bar stays at the top of the screen: start the section below it)
        const menu = document.querySelector<HTMLElement>(".navbar");
        const offset = pinned ? (menu ? menu.getBoundingClientRect().height : 0) + 12 : (parseFloat(getComputedStyle(bar).top) || 0);
        const section = pinned ? root.querySelector<HTMLElement>(".pf-tabpanel") ?? root : root;
        return Math.max(0, section.getBoundingClientRect().top + window.scrollY - offset);
      };
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      // the site's top menu hides while scrolling down, which moves the bar's sticky spot; settle once the scroll ends
      // (only right after this click, and only if a scroll really happens, so it never pulls back a later scroll of yours)
      const clicked = performance.now();
      if ("onscrollend" in window && Math.abs(target() - window.scrollY) > 2) {
        window.addEventListener("scrollend", () => {
          if (performance.now() - clicked < 1500 && Math.abs(target() - window.scrollY) > 2) window.scrollTo({ top: target() });
        }, { once: true });
      }
      window.scrollTo({ top: target(), behavior: still ? "auto" : "smooth" });
    });
  };
  if (!current) return null;
  const move = (step: number) => {
    const index = tabs.findIndex((tab) => tab.id === current.id);
    const next = tabs[(index + step + tabs.length) % tabs.length];
    setActive(next.id);
    listRef.current?.querySelector<HTMLButtonElement>(`[data-tab="${next.id}"]`)?.focus();
  };
  return (
    <div className="pf-tabset" ref={rootRef}>
      <div className="pf-tabs">
        <TabSilk />
        <div className="pf-tabs-inner" role="tablist" aria-label="ส่วนของโปรไฟล์" ref={listRef} onKeyDown={(event) => {
          if (event.key === "ArrowRight") { event.preventDefault(); move(1); }
          if (event.key === "ArrowLeft") { event.preventDefault(); move(-1); }
        }}>
          {/* phone only: the orange bubble that slides to the chosen tab */}
          <i className="pf-tab-bubble" aria-hidden="true" style={{ "--i": Math.max(0, tabs.findIndex((tab) => tab.id === current.id)), "--n": tabs.length } as React.CSSProperties} />
          {tabs.map((tab) => {
            const Icon = TAB_ICONS[tab.id] ?? LayoutGrid;
            return (
              <button type="button" role="tab" key={tab.id} id={`${tab.id}-tab`} data-tab={tab.id} aria-selected={tab.id === current.id} aria-controls={`${tab.id}-panel`} tabIndex={tab.id === current.id ? 0 : -1} onClick={() => open(tab.id)}>
                <span className="pf-tab-icon" aria-hidden="true"><Icon size={20} strokeWidth={2.2} /></span>
                <span className="pf-tab-label">{tab.label}</span>
              </button>
            );
          })}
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

const SHOWCASE_SECONDS = 5;
const BLOB_FALLBACK = "#FF7A1A";
const blobColors = new Map<string, Promise<string>>();

/** A strong colour taken from a work's picture, kept dark enough for white text on it. Falls back to Hamster orange. */
function blobColorOf(src: string): Promise<string> {
  if (!src) return Promise.resolve(BLOB_FALLBACK);
  const known = blobColors.get(src);
  if (known) return known;
  const job = new Promise<string>((resolve) => {
    const image = new Image();
    image.decoding = "async";
    image.onerror = () => resolve(BLOB_FALLBACK);
    image.onload = () => {
      try {
        const canvas = document.createElement("canvas");
        canvas.width = 24; canvas.height = 24;
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) return resolve(BLOB_FALLBACK);
        context.drawImage(image, 0, 0, 24, 24);
        const { data } = context.getImageData(0, 0, 24, 24);
        let r = 0, g = 0, b = 0, total = 0;
        for (let i = 0; i < data.length; i += 4) {
          const max = Math.max(data[i], data[i + 1], data[i + 2]), min = Math.min(data[i], data[i + 1], data[i + 2]);
          const weight = ((max - min) / 255) ** 2 * (data[i + 3] / 255) + .002; // colourful pixels count most
          r += data[i] * weight; g += data[i + 1] * weight; b += data[i + 2] * weight; total += weight;
        }
        const [h, s] = rgbToHsl(r / total, g / total, b / total);
        resolve(s < .12 ? BLOB_FALLBACK : `hsl(${Math.round(h)} ${Math.round(Math.min(Math.max(s, .5), .8) * 100)}% 42%)`);
      } catch {
        resolve(BLOB_FALLBACK); // a picture from another site can't be read; keep orange
      }
    };
    image.src = src;
  });
  blobColors.set(src, job);
  return job;
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > .5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s, l];
}

type ShowcaseLeaving = { key: number; src: string; title: string; role: string; meta: string };

/**
 * Hero, right side: one big picture of the chosen work (like a portfolio cover), in an ink frame
 * whose hard shadow takes the work's own colour. Clicking the picture opens the work.
 * Switching: an orange pixel strip wipes across in steps and uncovers the next work while the old one
 * slides back and dims. Moves on every few seconds (the chosen dot fills up) and stops while pointed at;
 * arrows, dots and swipes change it by hand.
 */
function WorkShowcase({ games, onDetails, uploadSlot, readOnly = false }: { games: MemberGameAppearance[]; onDetails: (id: string) => void; uploadSlot?: ReactNode; readOnly?: boolean }) {
  const works = games.slice(0, 6);
  const [index, setIndex] = useState(0);
  const [leaving, setLeaving] = useState<ShowcaseLeaving | null>(null);
  const [colors, setColors] = useState<Record<string, string>>({});
  const current = works[Math.min(index, Math.max(works.length - 1, 0))];
  const sources = works.map((game) => game.posterSrc || game.iconSrc || "").join("|");
  // the header's endless animations (blob, glows, floating bits) pause while the header is scrolled out of view
  useEffect(() => {
    const hero = document.querySelector<HTMLElement>(".pf-hero");
    if (!hero || typeof IntersectionObserver === "undefined") return;
    // (a sliver of the header still showing above a section counts as out of view)
    const observer = new IntersectionObserver(([entry]) => { hero.toggleAttribute("data-off", !entry.isIntersecting); }, { rootMargin: "-60px 0px 0px 0px" });
    observer.observe(hero);
    return () => { observer.disconnect(); hero.removeAttribute("data-off"); };
  }, []);
  useEffect(() => {
    let live = true;
    works.forEach((game) => {
      blobColorOf(game.posterSrc || game.iconSrc || "").then((color) => { if (live) setColors((known) => (known[game.id] === color ? known : { ...known, [game.id]: color })); });
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sources]);
  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setLeaving(null), 700);
    return () => window.clearTimeout(timer);
  }, [leaving]);
  if (!current) {
    return readOnly ? null : (
      <section className="pf-showcase is-empty" aria-label="ผลงานเด่น">
        <div className="pf-feature-blob" aria-hidden="true" />
        <div className="pf-showcase-empty"><p>ยังไม่มีผลงาน<br />อัปโหลดชิ้นแรกได้เลย เพื่อนและครูจะเห็นตรงนี้</p>{uploadSlot}</div>
      </section>
    );
  }
  const image = current.posterSrc || current.iconSrc;
  const metaOf = (game: MemberGameAppearance) => [game.event, game.teamName].filter(Boolean).join(" | ");
  const meta = metaOf(current);
  const choose = (next: number) => {
    if (next === index) return;
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setLeaving({ key: Date.now(), src: image || "", title: current.title, role: current.role || "ผู้สร้างผลงาน", meta });
    }
    setIndex(next);
  };
  // swipe left/right to change the work (on phones this replaces the automatic change)
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const swipeStart = (event: React.PointerEvent<HTMLElement>) => { if (event.pointerType !== "mouse") swipe.current = { x: event.clientX, y: event.clientY }; };
  const swipeEnd = (event: React.PointerEvent<HTMLElement>) => {
    const from = swipe.current;
    swipe.current = null;
    if (!from || works.length < 2) return;
    const dx = event.clientX - from.x, dy = event.clientY - from.y;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.3) choose((index + (dx < 0 ? 1 : -1) + works.length) % works.length);
  };
  const step = (by: number) => choose((index + by + works.length) % works.length);
  return (
    <section className="pf-showcase pf-bigwork" aria-label="ผลงานเด่น" onPointerDown={swipeStart} onPointerUp={swipeEnd} style={{ "--blob": colors[current.id] || BLOB_FALLBACK } as React.CSSProperties}>
      <div className="pf-bw-frame">
        {leaving?.src ? <img className="pf-bw-img pf-bw-img--out" key={`out-${leaving.key}`} src={leaving.src} alt="" aria-hidden="true" /> : null}
        <button type="button" className={`pf-bw-stage${leaving ? " is-new" : ""}`} key={`in-${current.id}`} onClick={() => onDetails(current.id)} aria-label={`เปิดดูผลงาน ${current.title}`}>
          {image ? <img className="pf-bw-img" src={image} alt="" /> : <GraduationCap size={56} />}
          {current.videoUrl ? <ProjectBannerVideo key={`${current.id}:${current.videoUrl}`} project={current} image={image} /> : null}
        </button>
        {leaving ? <i className="pf-bw-wipe" key={`wipe-${leaving.key}`} aria-hidden="true" /> : null}
        <div className="pf-bw-cap" key={`cap-${current.id}`} aria-hidden="true">
          <b>{current.title}</b>
          <span>{[current.role || "ผู้สร้างผลงาน", meta].filter(Boolean).join(" · ")}</span>
        </div>
        {works.length > 1 ? (
          <>
            <span className="pf-bw-count" aria-hidden="true">{index + 1}/{works.length}</span>
            <button type="button" className="pf-bw-arrow pf-bw-arrow--prev" onClick={() => step(-1)} aria-label="ผลงานก่อนหน้า"><ChevronRight size={22} strokeWidth={2.6} /></button>
            <button type="button" className="pf-bw-arrow pf-bw-arrow--next" onClick={() => step(1)} aria-label="ผลงานถัดไป"><ChevronRight size={22} strokeWidth={2.6} /></button>
          </>
        ) : null}
      </div>
      {works.length > 1 ? (
        <div className="pf-bw-dots" role="group" aria-label={`เลือกผลงานเด่น จาก ${works.length} ชิ้น`}>
          {works.map((game, gameIndex) => (
            <button type="button" key={game.id} aria-pressed={gameIndex === index} aria-label={game.title} onClick={() => choose(gameIndex)}>
              {gameIndex === index ? (
                <i key={`timer-${current.id}`} style={{ animationDuration: `${SHOWCASE_SECONDS}s` }} onAnimationEnd={() => step(1)} />
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
    </section>
  );
}
/** "ผลงาน" tab: every work as a pinned card. */
function WorksPanel({ games, onDetails, uploadSlot, readOnly = false }: { games: MemberGameAppearance[]; onDetails: (id: string) => void; uploadSlot?: ReactNode; readOnly?: boolean }) {
  return (
    <section className="pf-section" aria-labelledby="pf-works-title">
      <div className="pf-section-head">
        <h2 id="pf-works-title" className="pf-section-title">ผลงานทั้งหมด</h2>
        {uploadSlot}
      </div>
      {games.length ? (
        <ul className="pf-work-grid">
          {games.map((game, gameIndex) => (
            <li key={game.id} style={{ "--tilt": `${TILTS[gameIndex % TILTS.length] / 2}deg` } as React.CSSProperties}>
              <button type="button" onClick={() => onDetails(game.id)}>
                <span className="pf-work-cover">{game.posterSrc || game.iconSrc ? <img loading="lazy" decoding="async" src={game.posterSrc || game.iconSrc} alt="" /> : null}<i className="pf-tape" aria-hidden="true" /></span>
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
   The profile data has no tools field yet, so this reads what the student already wrote.
   Logos are the brands' own marks (Simple Icons, CC0), saved in public/profile/tools. */
type ToolInfo = { name: string; kind: string; logo: string; color: string; pattern: RegExp };
const TOOLS: ToolInfo[] = [
  { name: "Unity", kind: "โปรแกรมสร้างเกม", logo: "unity", color: "#1D1712", pattern: /\bunity\b/i },
  { name: "Godot", kind: "โปรแกรมสร้างเกม", logo: "godotengine", color: "#478CBF", pattern: /\bgodot\b/i },
  { name: "Unreal Engine", kind: "โปรแกรมสร้างเกม", logo: "unrealengine", color: "#0E1128", pattern: /\bunreal\b/i },
  { name: "Roblox Studio", kind: "สร้างเกมใน Roblox", logo: "robloxstudio", color: "#00A2FF", pattern: /\broblox\b/i },
  { name: "Construct 3", kind: "สร้างเกมแบบลากวาง", logo: "construct3", color: "#00FFDA", pattern: /\bconstruct\s*3?\b/i },
  { name: "Scratch", kind: "เขียนโค้ดแบบต่อบล็อก", logo: "scratch", color: "#855CD6", pattern: /\bscratch\b/i },
  { name: "C#", kind: "ภาษาเขียนโค้ด", logo: "csharp", color: "#512BD4", pattern: /(^|[^a-z])c#/i },
  { name: "C++", kind: "ภาษาเขียนโค้ด", logo: "cplusplus", color: "#00599C", pattern: /(^|[^a-z])c\+\+/i },
  { name: "Lua", kind: "ภาษาเขียนโค้ด", logo: "lua", color: "#000080", pattern: /\blua\b/i },
  { name: "Python", kind: "ภาษาเขียนโค้ด", logo: "python", color: "#3776AB", pattern: /\bpython\b/i },
  { name: "TypeScript", kind: "ภาษาเขียนโค้ด", logo: "typescript", color: "#3178C6", pattern: /\btypescript\b/i },
  { name: "JavaScript", kind: "ภาษาเขียนโค้ด", logo: "javascript", color: "#F7DF1E", pattern: /\bjavascript\b/i },
  { name: "Blender", kind: "ปั้นโมเดล 3 มิติ", logo: "blender", color: "#E87D0D", pattern: /\bblender\b/i },
  { name: "Aseprite", kind: "วาดภาพพิกเซล", logo: "aseprite", color: "#7D929E", pattern: /\baseprite\b/i },
  { name: "Figma", kind: "ออกแบบหน้าจอ", logo: "figma", color: "#F24E1E", pattern: /\bfigma\b/i },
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

/** What each coach score is about, in words a parent uses. */
const SCORE_MEANING: Record<string, string> = {
  "ไอเดีย": "คิดเกมหรือวิธีแก้ปัญหาแบบใหม่ได้เอง",
  "ทำจนเสร็จ": "ทำงานที่เริ่มไว้จนจบ เอาไปเล่นได้จริง",
  "ไม่ยอมแพ้": "เจอปัญหาหรือบั๊กแล้วยังลองแก้ต่อ",
  "สื่อสาร": "เล่าและอธิบายงานของตัวเองให้คนอื่นเข้าใจ",
  "ทำงานเป็นทีม": "ช่วยเพื่อนและรับฟังความเห็นในทีม",
};

/** The score as a word, so you can tell how good it is without knowing the scale. */
const SCORE_LEVELS = [
  { from: .9, word: "เก่งมาก" },
  { from: .7, word: "เก่ง" },
  { from: .5, word: "กำลังพัฒนา" },
  { from: 0, word: "เริ่มต้น" },
];
const scoreLevel = (ratio: number) => (SCORE_LEVELS.find((level) => ratio >= level.from - 1e-9) ?? SCORE_LEVELS[SCORE_LEVELS.length - 1]).word;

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
      </div>
      {/* the answer first: the one thing this student is best at, in a sentence a parent reads in a second */}
      {bars.length ? <p className="pf-skill-sum">เด่นที่สุดเรื่อง <b>{bars[0].label}</b> โค้ชให้ระดับ <b>{scoreLevel(bars[0].value / scale)}</b></p> : null}
      {tools.length ? (
        <div className="pf-tools">
          <h3>เครื่องมือที่ใช้</h3>
          <ul>
            {tools.map((tool) => (
              <li key={tool.name} title={`${tool.kind} · ${tool.works ? `ใช้ใน ${tool.works} ผลงาน` : "กำลังใช้อยู่"}`}>
                <span className="pf-tool-mark" style={{ "--tool": tool.color } as React.CSSProperties} aria-hidden="true"><img loading="lazy" decoding="async" src={"/profile/tools/" + tool.logo + ".svg"} alt="" /></span>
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
              const shown = Math.round(bar.value * 10) / 10;
              const level = scoreLevel(bar.value / scale);
              return (
                <li key={bar.label} className={index === 0 ? "is-top" : undefined} aria-label={`${bar.label}: ${level}, โค้ชให้ ${shown} จาก ${scale}`} title={SCORE_MEANING[bar.label] || undefined}>
                  <span className="pf-score-skill" aria-hidden="true">{bar.label}</span>
                  <b className="pf-score-level" aria-hidden="true">{level}</b>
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
  const [allNotes, setAllNotes] = useState(false);
  if (!notes.length) return null;
  const shownNotes = allNotes ? notes : notes.slice(0, 1);
  return (
    <section id="pf-reviews" className="pf-section" aria-labelledby="pf-reviews-title">
      <h2 id="pf-reviews-title" className="pf-section-title">รีวิว</h2>
      <ul className="pf-reviews">
        {shownNotes.map((item, noteIndex) => (
          <li key={item.id} style={{ "--tilt": `${noteIndex % 2 ? 0.8 : -0.8}deg` } as React.CSSProperties}>
            <p className="pf-review-from">รีวิวจากโค้ช {item.eventName}</p>
            <p className="pf-review-text">{item.report}</p>
            {item.evaluatedAt ? <small>{thaiDate(item.evaluatedAt)}</small> : null}
          </li>
        ))}
      </ul>
      {notes.length > 1 ? <button type="button" className="pf-reviews-more" aria-expanded={allNotes} onClick={() => setAllNotes((value) => !value)}>{allNotes ? "ย่อรีวิว" : `อ่านรีวิวอีก ${notes.length - 1} ใบ`}</button> : null}
    </section>
  );
}

/* ───────────────────────── Identity row ───────────────────────── */

function IdentityRow({
  onStyle,
  stylePanel,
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
  onStyle?: () => void;
  stylePanel?: React.ReactNode;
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
          <h1 className="pf-sr">{nick && nick !== name ? `${nick} (${name})` : name}</h1>
          {/* phones only: the name under the round photo, like a portfolio profile (the h1 above stays for screen readers) */}
          <div className="pf-m-name" aria-hidden="true"><strong>{nick || name}</strong><span>{[nick && nick !== name ? name : "", handle ? `@${handle}` : "", grade].filter(Boolean).join(" · ")}</span></div>
          <div className="pf-identity-line" hidden>
            {nick && nick !== name ? <strong>{name}</strong> : null}
            {grade ? <><i aria-hidden="true">|</i><strong>{grade}</strong></> : null}
            {handle && !refCode ? <><i aria-hidden="true">|</i><strong>@{handle}</strong></> : null}
            {refCode ? <><i aria-hidden="true">|</i><span className="pf-refcode">โค้ดชวนเพื่อน <strong>{refCode}</strong></span></> : null}
            {readOnly ? <><i aria-hidden="true">|</i><span className="pf-invited">ชวนเพื่อนแล้ว {invited} คน</span></> : null}
          </div>
          {link || editing ? <div className="pf-link-line">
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
          </div> : null}
          {children}
          {refCode && !readOnly ? <button type="button" className="pf-invite-cta" onClick={() => setShare(true)}><img className="pf-cta-ham" src="/profile/newyear/hamster.webp" alt="" aria-hidden="true" /><span><strong>ชวนเพื่อน</strong> รับบัตรปีใหม่</span><b>{Math.min(invited, INVITE_GOAL)}/{INVITE_GOAL} คน</b><ChevronRight size={15} aria-hidden="true" /></button> : null}
        </div>
      </div>
      {readOnly ? null : <div className="pf-identity-actions">
      <div className="pf-menu" ref={menuRef}>
        <button type="button" className="pf-icon-button pf-menu-trigger" aria-label="เมนูโปรไฟล์" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu((value) => !value)}><MoreVertical size={20} /></button>
        {menu ? (
          <div className="pf-menu-list" role="menu">
            {onStyle ? <button type="button" role="menuitem" onClick={() => { setMenu(false); onStyle(); }}><Paintbrush size={14} />แต่งโปรไฟล์</button> : null}
            <button type="button" role="menuitem" onClick={() => { setMenu(false); setEditing(true); }}><Pencil size={14} />{link ? "แก้ลิงก์โปรไฟล์" : "เพิ่มลิงก์โปรไฟล์"}</button>
            <button type="button" role="menuitem" onClick={() => { setMenu(false); onInvites(); }}>ชวนเพื่อน</button>
            <button type="button" role="menuitem" onClick={() => { setMenu(false); onAccount(); }}>ข้อมูลและความเป็นส่วนตัว</button>
            {publicProfileUrl ? <a role="menuitem" href={publicProfileUrl}>ดูโปรไฟล์สาธารณะ</a> : null}
            <button type="button" role="menuitem" onClick={() => { setMenu(false); onLogout(); }}><LogOut size={14} />ออกจากระบบ</button>
          </div>
        ) : null}
      </div>
      {stylePanel}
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


/** Ribbon edges in 0..1 of the box: top and bottom of the picture band, sampled so the labels can sit right on them. */
const RIBBON_GROW = 2.4;
const RIBBON_TOP = (x: number) => .13 + .08 * Math.sin(x * 6.6 + .9) + .03 * Math.sin(x * 15 + 2);
const RIBBON_BOTTOM = (x: number) => .87 + .08 * Math.sin(x * 6.1 + 2.6) + .03 * Math.sin(x * 13 + .4);
const RIBBON_PATH = (() => {
  const top: string[] = [], bottom: string[] = [];
  for (let step = 0; step <= 60; step += 1) {
    const x = step / 60;
    top.push(`${x.toFixed(4)},${RIBBON_TOP(x).toFixed(4)}`);
    bottom.unshift(`${x.toFixed(4)},${RIBBON_BOTTOM(x).toFixed(4)}`);
  }
  return `M${top.join(" L")} L${bottom.join(" L")} Z`;
})();
const RIBBON_DOTS = ["#D9A25F", "#A88BB5", "#5A4A42", "#4F9A98", "#D9663F", "#C9A46A", "#7A9A5E"];

/** Course pictures side by side in one wavy band; a numbered name sits above or below each picture, alternating. */
function CourseRibbon({ rows, hover, setHover, onOpen }: { rows: EnrollmentRow[]; hover: string; setHover: (id: string) => void; onOpen: (id: string) => void }) {
  // the pointed picture grows to RIBBON_GROW times its share; the numbered names follow their picture's new middle
  const widths = rows.map((row) => (row.id === hover ? RIBBON_GROW : 1));
  const total = widths.reduce((sum, w) => sum + w, 0);
  const middles = widths.map((w, i) => (widths.slice(0, i).reduce((sum, v) => sum + v, 0) + w / 2) / total);
  return (
    <div className="pf-ribbon" aria-hidden="true">
      <div className="pf-ribbon-inner" style={{ "--n": rows.length } as React.CSSProperties}>
        <svg width="0" height="0" className="pf-ribbon-defs"><clipPath id="pf-ribbon-clip" clipPathUnits="objectBoundingBox"><path d={RIBBON_PATH} /></clipPath></svg>
        <div className="pf-ribbon-band">
          {rows.map((row, index) => (
            <button type="button" tabIndex={-1} key={row.id} className={hover === row.id ? "is-on" : undefined} style={{ "--dot": RIBBON_DOTS[index % RIBBON_DOTS.length] } as React.CSSProperties} onMouseEnter={() => setHover(row.id)} onMouseLeave={() => setHover("")} onClick={() => onOpen(row.id)}>
              <img src={row.course?.image} alt="" loading="lazy" decoding="async" />
              <span className="pf-ribbon-cta">ดูคอร์ส<ChevronRight size={16} strokeWidth={3} /></span>
            </button>
          ))}
        </div>
        {rows.map((row, index) => {
          const base = (index + .5) / rows.length;
          const x = middles[index];
          const up = index % 2 === 0;
          return (
            <button type="button" tabIndex={-1} key={row.id} className={`pf-ribbon-label${up ? " is-up" : ""}${base > .78 ? " is-end" : ""}${hover === row.id ? " is-on" : ""}`} style={{ "--x": x, "--y": up ? RIBBON_TOP(x) : RIBBON_BOTTOM(x), "--dot": RIBBON_DOTS[index % RIBBON_DOTS.length] } as React.CSSProperties} onMouseEnter={() => setHover(row.id)} onMouseLeave={() => setHover("")} onClick={() => onOpen(row.id)}>
              <b>{index + 1}</b><span>{row.course?.name || "คอร์ส HamsterHub"}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Courses as an editorial spread: the course pictures stand side by side like a skyline,
 * cut along one smooth wave, with two thin lines that follow the cut; the courses sit below as cards.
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
        <CourseRibbon rows={pictured} hover={hover} setHover={setHover} onOpen={onOpen} />
      ) : null}
      <ol className="pf-course-list" id="pf-course-list" aria-labelledby="pf-course-title">
        {rows.map((row, index) => {
          const pay = paymentOf(row);
          const gains = courseGains(row, games, member, readOnly);
          return (
            <li key={row.id} className={hover === row.id ? "is-on" : undefined} onMouseEnter={() => setHover(row.id)} onMouseLeave={() => setHover("")} style={{ "--i": index } as React.CSSProperties}>
              <button type="button" className="pf-course-pic" tabIndex={-1} aria-hidden="true" onClick={() => onOpen(row.id)}>{row.course?.image ? <img src={row.course.image} alt="" loading="lazy" /> : <GraduationCap size={28} />}</button>
              <div className="pf-course-main">
                <h3>{row.course?.name || "คอร์ส HamsterHub"}</h3>
                <p className="pf-course-meta">
                  <span>{courseDates(row.course)}</span>
                  {readOnly ? <span>{projectsForCourse(games, row).length} ผลงาน</span> : <span>{pay.partial ? `จ่ายแล้ว ${Math.round(pay.paid).toLocaleString("en-US")} จาก ${baht(pay.total)}` : pay.total ? baht(pay.total) : "เรียนฟรี"}</span>}
                </p>
                {gains.length ? <ul className="pf-course-gains" aria-label="ได้จากคอร์สนี้">{gains.map((gain) => <li key={gain}><Check size={14} aria-hidden="true" />ได้{gain}</li>)}</ul> : null}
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
              <span className="pf-course-logo">{card.image ? <img loading="lazy" decoding="async" src={card.image} alt="" /> : <GraduationCap size={26} />}</span>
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
  // No certificate yet: say so plainly. (A sample certificate with the student's name on it looked like a real one.)
  return (
    <div className="pf-banner is-empty is-compact pf-certificate-none">
      <p className="pf-banner-empty-note">คอร์สนี้ยังไม่มีเกียรติบัตร<br />เมื่อได้รับแล้วจะขึ้นที่นี่</p>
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
        {readOnly ? null : <p className="pf-course-price">{pay.total ? baht(pay.total) : "เรียนฟรี"}</p>}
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
                <li key={`${person.memberId || person.discordId || person.name}-${personIndex}`}>
                  <span className="pf-avatar pf-avatar--small">{person.profileSrc ? <img src={person.profileSrc} alt="" /> : <UserRound size={18} />}</span>
                  {isOwner ? <Crown className="pf-crown" size={16} aria-label="เจ้าของผลงาน" /> : null}
                  <span className="pf-member-name">{person.name || person.username}</span>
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
  // the top menu's links get the main site's pointing effects (Navbar.jsx can't be edited, so this page adds
  // the extra pieces itself): Home rolls to its Thai name, Course shines gold, About (the third link) gets a hand-drawn
  // circle and a paw, HamsQuest (the fourth) hops letter by letter with a pixel "!". The link's own text stays for screen readers.
  useEffect(() => {
    const KINDS = ["roll", "gold", "circle", "hop"] as const;
    const ROLL_TO: Record<string, string> = { Home: "หน้าแรก", Course: "คอร์สเรียน", About: "เกี่ยวกับเรา" };
    // the owner's new menu names: the third link reads "About", the fourth "HamsQuest" (where they lead is unchanged)
    const RENAME: Record<string, string> = { Activity: "About", About: "HamsQuest" };
    const svgNs = "http://www.w3.org/2000/svg";
    const el = (tag: string, cls?: string, text?: string) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text) node.textContent = text; return node; };
    const dress = () => {
      document.querySelectorAll<HTMLAnchorElement>(".mobile-menu .mobile-menu-item").forEach((item) => {
        if (item.dataset.pfLabel) return;
        const name = RENAME[(item.textContent || "").trim()];
        if (name) { item.dataset.pfLabel = name; item.setAttribute("aria-label", name); }
      });
      document.querySelectorAll<HTMLAnchorElement>(".navbar .nav-center .nav-link-item").forEach((link, linkIndex) => {
        if (link.dataset.pfFx) return;
        const kind = KINDS[linkIndex % KINDS.length];
        const raw = (link.textContent || "").trim();
        const label = RENAME[raw] || raw;
        if (label !== raw) link.setAttribute("aria-label", label);
        const fx = el("span", `pf-fx pf-fx--${kind}`);
        fx.setAttribute("aria-hidden", "true");
        if (kind === "roll") {
          const roll = el("span", "pf-fx-roll");
          roll.append(el("span", "", label), el("span", "pf-fx-next", ROLL_TO[label] || label));
          fx.append(roll);
        } else if (kind === "gold") {
          fx.append(el("span", "pf-fx-gold", label));
        } else if (kind === "circle") {
          fx.append(label);
          const svg = document.createElementNS(svgNs, "svg");
          svg.setAttribute("viewBox", "0 0 120 40");
          svg.setAttribute("preserveAspectRatio", "none");
          svg.setAttribute("class", "pf-fx-ring");
          const path = document.createElementNS(svgNs, "path");
          path.setAttribute("pathLength", "1");
          path.setAttribute("d", "M70 4C40 1 8 6 5 19c-3 14 40 19 72 17 30-2 42-11 38-21C111 4 86 1 56 4");
          const paw = document.createElementNS(svgNs, "g");
          paw.setAttribute("class", "pf-fx-paw");
          [["ellipse", { cx: "117", cy: "5.5", rx: "3.6", ry: "3" }], ["circle", { cx: "111.6", cy: "1.2", r: "1.5" }], ["circle", { cx: "115.3", cy: "-1.2", r: "1.5" }], ["circle", { cx: "119.4", cy: "-1", r: "1.5" }], ["circle", { cx: "122.6", cy: "1.6", r: "1.5" }]].forEach(([tag, attrs]) => {
            const dot = document.createElementNS(svgNs, tag as string);
            Object.entries(attrs as Record<string, string>).forEach(([key, value]) => dot.setAttribute(key, value));
            paw.append(dot);
          });
          svg.append(path, paw);
          fx.append(svg);
        } else {
          const word = el("span", "pf-fx-hop");
          [...label].forEach((letter, letterIndex) => { const b = el("b", "", letter); b.style.setProperty("--i", String(letterIndex)); word.append(b); });
          word.append(el("i", "pf-fx-mark", "!"));
          fx.append(word);
        }
        link.append(fx);
        link.dataset.pfFx = kind;
      });
    };
    dress();
    const watch = new MutationObserver(dress);
    const bar = document.querySelector(".navbar");
    if (bar) watch.observe(bar, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, []);
  // the top menu's Project Showcase button opens the works page in this same tab (owner's request);
  // the shared Navbar can't be edited, so this page points its button there itself
  useEffect(() => {
    const WORKS = "https://www.hamsterhub.co/works";
    const pick = (target: EventTarget | null) => (target instanceof Element ? target.closest<HTMLAnchorElement>(".nav-showcase-btn, .mobile-menu-showcase") : null);
    const point = () => document.querySelectorAll<HTMLAnchorElement>(".nav-showcase-btn, .mobile-menu-showcase").forEach((a) => { a.href = WORKS; a.removeAttribute("target"); });
    const onClick = (event: MouseEvent) => {
      const link = pick(event.target);
      if (!link || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      event.stopPropagation();
      window.location.assign(WORKS);
    };
    point();
    const watch = new MutationObserver(point);
    const bar = document.querySelector(".navbar");
    if (bar) watch.observe(bar, { childList: true, subtree: true });
    window.addEventListener("click", onClick, true);
    return () => { watch.disconnect(); window.removeEventListener("click", onClick, true); };
  }, []);
  const router = useRouter();
  const { member: viewer } = useAuth();
  // Never mix the signed-in viewer's own account data into someone else's public profile.
  const account = readOnly ? null : viewer;
  const { logout } = useUnifiedAuth();
  const { rows: enrollmentRows, loading: coursesLoading, failed: coursesFailed, retry: retryCourses } = useEnrollments(!readOnly);
  const rows = useMemo(() => (readOnly ? coursesFromGames(member.games) : enrollmentRows), [readOnly, member.games, enrollmentRows]);
  const [view, setViewState] = useState<View>(initialView === "account" ? { name: "account" } : { name: "profile" });
  // Keep the browser Back button inside the profile: every view change is a history entry.
  // Next.js's own entries in the history state are kept: without them, Back made Next.js reload the whole page
  // (slow, and it lost the chosen tab and the scroll position).
  // where the profile was scrolled to when a course or work was opened, so Back returns to the same spot
  const profileY = useRef<number | null>(null);
  const setView = useCallback((next: View) => {
    if (document.querySelector(".pf-page--profile")) profileY.current = window.scrollY;
    window.history.pushState({ ...(window.history.state ?? {}), pfView: next }, "");
    setViewState(next);
  }, []);
  useEffect(() => {
    window.history.replaceState({ ...(window.history.state ?? {}), pfView: initialView === "account" ? { name: "account" } : { name: "profile" } }, "");
    const onPop = (event: PopStateEvent) => setViewState((event.state?.pfView as View | undefined) ?? { name: "profile" });
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [initialView]);
  const [link, setLink] = useState(member.profileCustomization?.website || "");
  const [toast, setToast] = useState("");

  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(""), 3200); return () => window.clearTimeout(timer); }, [toast]);
  useEffect(() => {
    if (view.name === "profile" && profileY.current !== null) {
      const y = profileY.current;
      profileY.current = null;
      requestAnimationFrame(() => window.scrollTo({ top: y, behavior: "instant" }));
      return;
    }
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [view]);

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
  const [styling, setStyling] = useState(false);
  const [cover, setCover] = useState<CoverStyle>("plain");
  const [coverPreview, setCoverPreview] = useState<CoverStyle | null>(null);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(COVER_KEY);
      if (COVER_STYLES.some((option) => option.id === saved)) setCover(saved as CoverStyle);
    } catch { /* storage blocked: keep the default */ }
  }, []);
  const saveCover = (next: CoverStyle) => {
    setCover(next);
    try { window.localStorage.setItem(COVER_KEY, next); } catch { /* storage blocked */ }
  };
  const closeStyling = useCallback(() => setStyling(false), []);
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
  const backdropMode = backdrop.mode === "image" && backdrop.imageUrl ? "image" : backdrop.mode === "color" ? "color" : "plain";
  const heroStyle = { "--hero-bg": backdrop.mode === "color" && backdrop.color ? backdrop.color : undefined, backgroundImage: backdrop.mode === "image" && backdrop.imageUrl ? `linear-gradient(rgba(29,23,18,${backdrop.overlay ?? 0.25}), rgba(29,23,18,${backdrop.overlay ?? 0.25})), url("${backdrop.imageUrl.replace(/["\\\s]/g, encodeURIComponent)}")` : undefined } as React.CSSProperties;
  // Kept here, not in ProfileTabs, so coming Back from a course or project lands on the same tab.
  const [profileTab, setProfileTab] = useState("pf-courses");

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
        {backdropMode === "color" ? <ContourBackdrop /> : null}
        <div className="pf-stage">
        {backdropMode === "color" ? <AsciiHamsters /> : null}
        <section className="pf-hero">
          <div className="pf-hero-inner">
            {/* the cover strip the badge hangs from; its colours follow the chosen background */}
            <div className="pf-cover" aria-hidden="true" data-cover={coverPreview ?? cover} />
            <div className="pf-hero-badge">
              <LanyardBadge nick={nick || name} name={name} avatar={avatar} tag={badgeTag} footer={[grade, member.slug ? `@${member.slug}` : ""].filter(Boolean).join(" | ")} tone={shownLook.tone} />
            </div>
            <div className="pf-hero-info" data-hamster-shy>
              <IdentityRow nick={nick} avatar={avatar} name={name} grade={grade} handle={member.slug} invited={member.invitedCount} refCode={member.referralCode} onInvites={() => setView({ name: "invites" })} link={link} onSaveLink={saveLink} onAccount={() => setView({ name: "account" })} onLogout={() => void signOut()} publicProfileUrl={publicProfileUrl} readOnly={readOnly} onStyle={readOnly ? undefined : () => setStyling(true)} stylePanel={readOnly ? null : <LookPicker open={styling} onClose={closeStyling} value={look} onPreview={setLookPreview} onSave={saveLook} cover={cover} onCoverPreview={setCoverPreview} onCoverSave={saveCover} />}>
                <dl className="pf-stats">
                  <div><dt>ผลงาน</dt><dd>{games.length} <small>ชิ้น</small></dd></div>
                  {readOnly || !coursesLoading ? <div><dt>{readOnly ? "คอร์สที่เข้าร่วม" : "คอร์สที่เรียน"}</dt><dd>{rows.length} <small>คอร์ส</small></dd></div> : null}
                  {!readOnly && certificateCount ? <div><dt>เกียรติบัตร</dt><dd>{certificateCount} <small>ใบ</small></dd></div> : null}
                </dl>
                {roleTags.length ? <ul className="pf-tags" aria-label="บทบาทในผลงาน">{roleTags.slice(0, 4).map((role) => <li key={role}>{role}</li>)}</ul> : null}
              </IdentityRow>
            </div>
            <WorkShowcase games={games} onDetails={openProject} uploadSlot={upload} readOnly={readOnly} />
          </div>
        </section>
        <ProfileTabs active={profileTab} setActive={setProfileTab} tabs={([
          rows.length || coursesLoading || coursesFailed ? { id: "pf-courses", label: "คอร์ส", content: <CourseTimeline games={games} member={member} readOnly={readOnly} rows={rows} loading={coursesLoading} failed={coursesFailed} onRetry={retryCourses} onOpen={(id) => setView({ name: "course", id })} /> } : null,
          // "เกี่ยวกับ": what the student is good at, then the coaches' reviews, in one tab
          hasSkills || hasReviews ? { id: "pf-about", label: "เกี่ยวกับ", content: <>{hasSkills ? <SkillsSection scores={scores} roles={roleTags} nowBuilding={member.profileCustomization?.nowBuilding} tools={tools} /> : null}{hasReviews ? <ReviewsSection reports={reports} /> : null}</> } : null,
          { id: "pf-works", label: "ผลงาน", content: <WorksPanel games={games} onDetails={openProject} uploadSlot={upload} readOnly={readOnly} /> },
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
