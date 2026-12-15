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
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";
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
import { publicProfileHeadline, type AggregateMember, type MemberGameAppearance } from "@/app/go/lib/members";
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
}: {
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
          <div className="pf-identity-line">
            <strong>{name}</strong>
            {grade ? <><i aria-hidden="true">|</i><strong>{grade}</strong></> : null}
            {handle && !refCode ? <><i aria-hidden="true">|</i><strong>{handle}</strong></> : null}
            {refCode ? <><i aria-hidden="true">|</i><span className="pf-refcode">โค้ดชวนเพื่อน <strong>{refCode}</strong></span></> : null}
            {refCode && !readOnly ? <button type="button" className="pf-invite-cta" onClick={() => setShare(true)}><img className="pf-cta-ham" src="/profile/newyear/hamster.webp" alt="" aria-hidden="true" /><span><strong>ชวนเลย!</strong> รับบัตรปีใหม่</span><b>{Math.min(invited, INVITE_GOAL)}/{INVITE_GOAL}</b><ChevronRight size={15} aria-hidden="true" /></button> : null}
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
      {share && refCode ? <InviteModal code={refCode} count={invited} onClose={() => setShare(false)} onDetails={() => { setShare(false); onInvites(); }} /> : null}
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
                {person ? <em role="tooltip">{person.nick}{person.status === "pending" ? " · รอยืนยัน" : ""}</em> : null}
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

function CourseTimeline({ games = [], rows, loading, failed, onRetry, onOpen, readOnly = false }: { games?: MemberGameAppearance[]; rows: EnrollmentRow[]; loading: boolean; failed: boolean; onRetry: () => void; onOpen: (id: string) => void; readOnly?: boolean }) {
  const timelineRef = useRef<HTMLOListElement>(null);
  const [scrollState, setScrollState] = useState({ left: false, right: false });
  const updateScrollState = useCallback(() => {
    const list = timelineRef.current;
    if (!list) return;
    const next = { left: list.scrollLeft > 1, right: list.scrollLeft + list.clientWidth < list.scrollWidth - 1 };
    setScrollState((previous) => previous.left === next.left && previous.right === next.right ? previous : next);
  }, []);

  useEffect(() => {
    const list = timelineRef.current;
    if (!list) return;
    updateScrollState();
    const observer = new ResizeObserver(updateScrollState);
    observer.observe(list);
    if (list.firstElementChild) observer.observe(list.firstElementChild);
    return () => observer.disconnect();
  }, [rows, loading, failed, updateScrollState]);

  const scrollCourses = (direction: -1 | 1) => {
    const list = timelineRef.current;
    if (!list) return;
    const itemWidth = list.firstElementChild?.getBoundingClientRect().width || 173;
    const step = itemWidth * Math.max(1, Math.floor(list.clientWidth / itemWidth) - 1);
    list.scrollBy({ left: direction * step, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
  };
  const heading = readOnly ? "คอร์สที่เข้าร่วม" : "คอร์สของฉัน";
  if (loading) return <section className="pf-section" aria-busy="true"><h2 className="pf-section-title">{heading}</h2><p className="pf-muted-note">กำลังโหลดคอร์ส…</p></section>;
  if (failed) return <section className="pf-section"><h2 className="pf-section-title">{heading}</h2><p className="pf-muted-note" role="alert">โหลดคอร์สไม่สำเร็จ <button type="button" className="pf-text-button" onClick={onRetry}>ลองอีกครั้ง</button></p></section>;
  if (!rows.length) return null;
  return (
    <section className="pf-section" aria-labelledby="pf-course-title">
      <div className="pf-course-heading">
        <h2 id="pf-course-title" className="pf-section-title">{heading}</h2>
        {scrollState.left || scrollState.right ? <div className="pf-course-arrows" role="group" aria-label="เลื่อนรายการคอร์ส">
          <button type="button" aria-label="เลื่อนคอร์สไปทางซ้าย" aria-controls="pf-course-list" disabled={!scrollState.left} onClick={() => scrollCourses(-1)}><ChevronLeft size={19} aria-hidden="true" /></button>
          <button type="button" aria-label="เลื่อนคอร์สไปทางขวา" aria-controls="pf-course-list" disabled={!scrollState.right} onClick={() => scrollCourses(1)}><ChevronRight size={19} aria-hidden="true" /></button>
        </div> : null}
      </div>
      <ol className="pf-timeline" id="pf-course-list" ref={timelineRef} onScroll={updateScrollState} tabIndex={0} aria-labelledby="pf-course-title">
        {rows.map((row) => {
          const pay = paymentOf(row);
          return (
            <li className="pf-timeline-item" key={row.id}>
              <span className="pf-course-logo">{row.course?.image ? <img src={row.course.image} alt="" /> : <GraduationCap size={26} />}</span>
              <p className="pf-course-name">{row.course?.name || "คอร์ส HamsterHub"}</p>
              {readOnly ? <p className="pf-course-price">{projectsForCourse(games, row).length} ผลงาน</p> : <p className="pf-course-price">{pay.partial ? `${Math.round(pay.paid).toLocaleString("en-US")} / ${baht(pay.total)}` : baht(pay.total)}</p>}
              <p className="pf-course-date">{courseDates(row.course)}</p>
              {!readOnly && pay.owes && row.actionHref ? <a className="pf-chip pf-chip--pay" href={row.actionHref}>ชำระเลย</a> : <button type="button" className="pf-chip" onClick={() => onOpen(row.id)}>รายละเอียด</button>}
              {!readOnly && pay.owes && pay.nextDue ? <small className="pf-next-due">งวดถัดไป {pay.nextDue}</small> : null}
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
                <p>{c ? `ชวนสำเร็จ ${c.confirmed} คน${c.pending ? ` · รอยืนยัน ${c.pending}` : ""}` : "ยังไม่มีเพื่อนใช้โค้ดในคอร์สนี้"}</p>
                {friends.length ? <ul className="pf-invite-faces">
                  {friends.slice(0, MAX_FRIENDS).map((f, i) => <li key={i} data-status={f.status} style={{ "--f": i } as React.CSSProperties} tabIndex={0}>{f.avatar ? <img src={f.avatar} alt="" /> : <b>{f.nick.slice(0, 1)}</b>}<em role="tooltip">{f.nick}{f.status === "pending" ? " · รอยืนยัน" : ""}</em></li>)}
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

  const signOut = async () => { await logout(); router.push("/"); };
  const upload = readOnly ? undefined : <SubmitProjectPanel triggerClassName="pf-pill pf-pill--ghost" triggerLabel="+ อัปโหลดผลงาน" href="/nest" onDone={() => router.refresh()} />;
  const courseRow = view.name === "course" ? rows.find((row) => row.id === view.id) : undefined;
  const projectItem = view.name === "project" ? games.find((game) => game.id === view.id) : undefined;

  let content: React.ReactNode;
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
    content = (
      <>
        <ProjectBanner projects={games} onDetails={(id) => setView({ name: "project", id, from: "profile" })} uploadSlot={upload} />
        <IdentityRow avatar={avatar} name={name} grade={grade} handle={member.slug} invited={member.invitedCount} refCode={member.referralCode} onInvites={() => setView({ name: "invites" })} link={link} onSaveLink={saveLink} onAccount={() => setView({ name: "account" })} onLogout={() => void signOut()} publicProfileUrl={publicProfileUrl} readOnly={readOnly} />
        <CourseDetail row={courseRow} member={member} onBack={() => window.history.back()} onProject={(id) => setView({ name: "project", id, from: "course" })} readOnly={readOnly} />
      </>
    );
  } else {
    content = (
      <>
        <ProjectBanner projects={games} onDetails={(id) => setView({ name: "project", id, from: "profile" })} uploadSlot={upload} />
        <IdentityRow avatar={avatar} name={name} grade={grade} handle={member.slug} invited={member.invitedCount} refCode={member.referralCode} onInvites={() => setView({ name: "invites" })} link={link} onSaveLink={saveLink} onAccount={() => setView({ name: "account" })} onLogout={() => void signOut()} publicProfileUrl={publicProfileUrl} readOnly={readOnly} />
        <CourseTimeline games={games} readOnly={readOnly} rows={rows} loading={coursesLoading} failed={coursesFailed} onRetry={retryCourses} onOpen={(id) => setView({ name: "course", id })} />
      </>
    );
  }

  return (
    <main className="pf-root">
      <Navbar />
      {profileLoadError ? <p className="pf-notice" role="alert">{profileLoadError}</p> : null}
      <div className={`pf-page pf-page--${view.name}`}>{content}</div>
      {toast ? <div className="pf-toast" role="status">{toast}</div> : null}
    </main>
  );
}
