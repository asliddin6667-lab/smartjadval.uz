import { useEffect, useMemo, useRef, useState } from "react";
import { DAYS, SUBJECT_COLORS } from "../utils/constants";

// =====================================================================
//  YORDAMCHILAR
// =====================================================================

function countLessons(schedule = {}) {
  let total = 0;
  Object.values(schedule).forEach((dayMap) => {
    Object.values(dayMap || {}).forEach((lessons) => {
      total += Array.isArray(lessons) ? lessons.length : 0;
    });
  });
  return total;
}

// Jadvalda HAQIQATAN qatnashgan sinf / fan / ustoz / xona / dars vaqtlari.
// Dars yozuvida ustoz va xona bir nechta maydonda turishi mumkin
// (teacherId, teacherId2, altTeacherId, swapTeacherId, ...), shuning uchun
// maydon NOMI bo'yicha yig'iladi — yangi maydon qo'shilsa ham sanoq buzilmaydi.
function scheduleUsage(schedule = {}) {
  const used = {
    classes: new Set(), subjects: new Set(), teachers: new Set(),
    rooms: new Set(), timeslots: new Set(),
  };
  Object.values(schedule || {}).forEach((dayMap) => {
    Object.entries(dayMap || {}).forEach(([slotId, lessons]) => {
      if (!Array.isArray(lessons) || lessons.length === 0) return;
      used.timeslots.add(String(slotId));
      lessons.forEach((l) => {
        if (!l || typeof l !== "object") return;
        if (Array.isArray(l.classIds)) l.classIds.forEach((id) => used.classes.add(String(id)));
        Object.keys(l).forEach((k) => {
          const v = l[k];
          if (v === "" || v === null || v === undefined || typeof v === "object") return;
          if (/^classid$/i.test(k)) used.classes.add(String(v));
          else if (/teacher\w*id\d*$/i.test(k)) used.teachers.add(String(v));
          else if (/room\w*id\d*$/i.test(k)) used.rooms.add(String(v));
          else if (/subject\w*id\d*$/i.test(k)) used.subjects.add(String(v));
        });
      });
    });
  });
  return used;
}

// O'q uchun "chiroyli" shkala: 595 → 0 / 200 / 400 / 600
function niceScale(maxVal, parts = 4) {
  const max = Math.max(1, maxVal);
  const raw = max / parts;
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const n = raw / mag;
  const m = n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10;
  const step = Math.max(1, Math.round(m * mag));
  const top = Math.ceil(max / step) * step;
  const ticks = [];
  for (let v = 0; v <= top; v += step) ticks.push(v);
  return { top, ticks };
}

const fmt = (n) => Number(n || 0).toLocaleString("ru-RU");

const UZ_MONTHS = [
  "yanvar", "fevral", "mart", "aprel", "may", "iyun",
  "iyul", "avgust", "sentabr", "oktabr", "noyabr", "dekabr",
];

const AVATAR_COLORS = ["#6366f1", "#0ea5e9", "#10b981", "#f59e0b", "#ec4899", "#8b5cf6"];

function initials(name = "") {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return (parts[0][0] + (parts[1] ? parts[1][0] : "")).toUpperCase();
}

// ——— Ikonkalar (chiziqli SVG, 24×24) ———
const ICON_PATHS = {
  search: <><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></>,
  bell: <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" /><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" /></>,
  moon: <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" /></>,
  calendar: <><rect x="3" y="4" width="18" height="18" rx="3" /><path d="M16 2v4M8 2v4M3 10h18" /></>,
  clock: <><circle cx="12" cy="12" r="9.5" /><path d="M12 6.5V12l3.5 2" /></>,
  book: <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />,
  users: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" /></>,
  cap: <><path d="M2 10l10-5 10 5-10 5z" /><path d="M6 12v5c3 3 9 3 12 0v-5M22 10v6" /></>,
  door: <><path d="M13 4h3a2 2 0 0 1 2 2v14M2 20h3M13 20h9M10 12v.01" /><path d="M13 4.562v16.157a1 1 0 0 1-1.242.97L5 20V5.562a2 2 0 0 1 1.515-1.94l4-1A2 2 0 0 1 13 4.561Z" /></>,
  zap: <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" />,
  arrow: <path d="M5 12h14M12 5l7 7-7 7" />,
  arrowUpRight: <path d="M7 17 17 7M8 7h9v9" />,
  check: <path d="M20 6 9 17l-5-5" />,
  alert: <><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" /><path d="M12 9v4M12 17h.01" /></>,
  table: <><rect x="3" y="3" width="18" height="18" rx="3" /><path d="M3 9h18M3 15h18M9 9v12" /></>,
  grid: <><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></>,
  chart: <path d="M3 3v18h18M18 17V9M13 17V5M8 17v-3" />,
  rocket: <><path d="M4.5 16.5c-1.5 1.26-2 5-2 5s3.74-.5 5-2c.71-.84.7-2.13-.09-2.91a2.18 2.18 0 0 0-2.91-.09z" /><path d="m12 15-3-3a22 22 0 0 1 2-3.95A12.88 12.88 0 0 1 22 2c0 2.72-.78 7.5-6 11a22.35 22.35 0 0 1-4 2z" /><path d="M9 12H4s.55-3.03 2-4c1.62-1.08 5 0 5 0M12 15v5s3.03-.55 4-2c1.08-1.62 0-5 0-5" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
};

function Icon({ name, size = 20, stroke = 2 }) {
  return (
    <svg
      width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round"
      aria-hidden="true" focusable="false"
    >
      {ICON_PATHS[name]}
    </svg>
  );
}

// ——— Raqamni 0 dan sanab chiqish ———
function CountUp({ value, duration = 900, suffix = "" }) {
  const [shown, setShown] = useState(0);
  const fromRef = useRef(0);
  useEffect(() => {
    const reduce = typeof window !== "undefined" && window.matchMedia
      && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const dur = reduce ? 0 : duration;
    const from = fromRef.current;
    const t0 = performance.now();
    let raf = 0;
    const tick = (now) => {
      const p = dur ? Math.min(1, (now - t0) / dur) : 1;
      const eased = 1 - Math.pow(1 - p, 3);
      setShown(Math.round(from + (value - from) * eased));
      if (p < 1) raf = requestAnimationFrame(tick);
      else fromRef.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); fromRef.current = value; };
  }, [value, duration]);
  return <>{fmt(shown)}{suffix}</>;
}

// =====================================================================
//  USLUBLAR — hammasi `.dz` ildizi ichida, ranglar o'zgaruvchilar orqali
//  (kunduzgi / tungi rejim bitta joydan boshqariladi)
// =====================================================================
const RING_R = 58;
const RING_C = 2 * Math.PI * RING_R;

const DASH_CSS = `
.dz {
  --dz-card: #ffffff;
  --dz-border: #e5e9f3;
  --dz-ink: #0f172a;
  --dz-ink2: #475569;
  --dz-mute: #8b97ad;
  --dz-soft: #f3f5fb;
  --dz-track: #e9ecf7;
  --dz-grid: #edf0f7;
  --dz-p1: #4f46e5;
  --dz-p2: #7c3aed;
  --dz-p-ink: #4f46e5;
  --dz-ok: #059669;
  --dz-shadow: 0 1px 2px rgba(15,23,42,.04), 0 14px 34px -14px rgba(30,41,99,.16);
  --dz-shadow-lg: 0 2px 4px rgba(15,23,42,.05), 0 24px 48px -18px rgba(30,41,99,.26);
  --dz-ease: cubic-bezier(.2,.75,.2,1);
  padding-bottom: 40px;
  color: var(--dz-ink);
  font-variant-numeric: tabular-nums;
}
body.dark-mode .dz {
  --dz-card: #141927;
  --dz-border: #242c42;
  --dz-ink: #e8edf7;
  --dz-ink2: #a7b1c6;
  --dz-mute: #6f7a93;
  --dz-soft: #1a2133;
  --dz-track: #232b42;
  --dz-grid: #1f2740;
  --dz-p-ink: #a5b4fc;
  --dz-ok: #34d399;
  --dz-shadow: 0 1px 2px rgba(0,0,0,.3), 0 14px 34px -14px rgba(0,0,0,.6);
  --dz-shadow-lg: 0 2px 4px rgba(0,0,0,.35), 0 24px 48px -18px rgba(0,0,0,.75);
}
.dz *, .dz *::before, .dz *::after { box-sizing: border-box; }
.dz button { font-family: inherit; }
.dz button:focus-visible, .dz [tabindex]:focus-visible {
  outline: 2px solid var(--dz-p-ink); outline-offset: 2px;
}

/* ——— Kirish animatsiyasi ——— */
@keyframes dzUp { from { opacity: 0; transform: translateY(16px); } }
@keyframes dzFade { from { opacity: 0; } }
@keyframes dzGrowH { from { height: 0; } }
@keyframes dzGrowW { from { width: 0; } }
@keyframes dzRing { from { stroke-dashoffset: ${RING_C.toFixed(2)}; } }
@keyframes dzPulse {
  0% { box-shadow: 0 0 0 0 color-mix(in srgb, currentColor 45%, transparent); }
  70%, 100% { box-shadow: 0 0 0 7px transparent; }
}
@keyframes dzFloatA { 0%,100% { transform: translate(0,0) scale(1); } 50% { transform: translate(40px,-18px) scale(1.15); } }
@keyframes dzFloatB { 0%,100% { transform: translate(0,0) scale(1); } 50% { transform: translate(-50px,22px) scale(1.2); } }
@keyframes dzShine { 0% { transform: translateX(-120%); } 60%, 100% { transform: translateX(220%); } }
@keyframes dzBell { 0%,100% { transform: rotate(0); } 20% { transform: rotate(-14deg); } 40% { transform: rotate(11deg); } 60% { transform: rotate(-7deg); } 80% { transform: rotate(4deg); } }
.dz-in { animation: dzUp .6s var(--dz-ease) backwards; animation-delay: calc(var(--i, 0) * 55ms); }

/* ===================== HEADER ===================== */
.dz-head {
  display: flex; align-items: center; justify-content: space-between;
  gap: 18px; margin-bottom: 26px; flex-wrap: wrap;
}
.dz-eyebrow {
  display: inline-flex; align-items: center; gap: 8px;
  font-size: 12px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase;
  color: var(--dz-p-ink); margin-bottom: 6px;
}
.dz-eyebrow i {
  width: 7px; height: 7px; border-radius: 50%; background: currentColor; color: var(--dz-ok);
  animation: dzPulse 2s infinite;
}
.dz-title { font-size: 32px; font-weight: 800; letter-spacing: -.8px; line-height: 1.1; margin: 0; color: var(--dz-ink); }
.dz-sub { color: var(--dz-mute); margin-top: 6px; font-size: 13.5px; }
.dz-tools { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }

.dz-search-wrap { position: relative; }
.dash-search {
  width: 300px; display: flex; align-items: center; gap: 10px;
  background: var(--dz-card); border: 1px solid var(--dz-border);
  box-shadow: var(--dz-shadow); border-radius: 14px; padding: 0 14px; height: 46px;
  color: var(--dz-mute); transition: border-color .2s, box-shadow .2s;
}
.dash-search:focus-within {
  border-color: var(--dz-p-ink);
  box-shadow: 0 0 0 4px color-mix(in srgb, var(--dz-p1) 16%, transparent), var(--dz-shadow);
  color: var(--dz-p-ink);
}
.dash-search input {
  border: none; outline: none; background: transparent; font-family: inherit;
  font-size: 14px; color: var(--dz-ink); width: 100%; min-width: 0;
}
.dash-search input::placeholder { color: var(--dz-mute); }
.dz-drop {
  position: absolute; top: calc(100% + 8px); z-index: 60;
  background: var(--dz-card); border: 1px solid var(--dz-border); border-radius: 16px;
  box-shadow: var(--dz-shadow-lg); padding: 8px;
  animation: dzUp .22s var(--dz-ease);
}
.dz-drop.search { left: 0; right: 0; max-height: 320px; overflow-y: auto; }
.dz-drop.notif { right: 0; width: 300px; }
.dz-drop-title { font-size: 12px; font-weight: 800; letter-spacing: .06em; text-transform: uppercase; color: var(--dz-mute); padding: 8px 10px; }
.dz-drop-item {
  display: flex; align-items: center; gap: 10px; width: 100%;
  border: none; background: none; cursor: pointer; padding: 9px 10px; border-radius: 10px;
  font-size: 13.5px; font-weight: 600; color: var(--dz-ink); text-align: left;
}
.dz-drop-item:hover { background: var(--dz-soft); }
.dz-drop-item .ic {
  width: 30px; height: 30px; border-radius: 9px; flex-shrink: 0;
  display: flex; align-items: center; justify-content: center;
  color: var(--c, var(--dz-p-ink));
  background: color-mix(in srgb, var(--c, var(--dz-p1)) 14%, transparent);
}
.dz-drop-item .nm { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dz-drop-item small { margin-left: auto; color: var(--dz-mute); font-weight: 600; flex-shrink: 0; }
.dz-drop-empty { padding: 12px 10px; color: var(--dz-mute); font-size: 13.5px; }
.dz-drop-ok { padding: 10px; color: var(--dz-ok); font-size: 13.5px; font-weight: 700; display: flex; gap: 8px; align-items: center; }

.dz-ibtn {
  position: relative; width: 46px; height: 46px; border-radius: 14px;
  border: 1px solid var(--dz-border); background: var(--dz-card); color: var(--dz-ink2);
  box-shadow: var(--dz-shadow); cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  transition: transform .2s var(--dz-ease), color .2s, border-color .2s;
}
.dz-ibtn:hover { transform: translateY(-2px); color: var(--dz-p-ink); border-color: color-mix(in srgb, var(--dz-p1) 40%, var(--dz-border)); }
.dz-ibtn.has-badge:hover svg { animation: dzBell .7s ease; transform-origin: 50% 10%; }
.dz-badge {
  position: absolute; top: -5px; right: -5px; min-width: 19px; height: 19px; padding: 0 5px;
  border-radius: 999px; background: #ef4444; color: #fff; font-size: 11px; font-weight: 800;
  display: flex; align-items: center; justify-content: center; border: 2px solid var(--dz-card);
}
.dz-notif-wrap { position: relative; }
.dz-date {
  display: flex; align-items: center; gap: 9px; height: 46px;
  background: var(--dz-card); border: 1px solid var(--dz-border); box-shadow: var(--dz-shadow);
  border-radius: 14px; padding: 0 16px; font-size: 13.5px; color: var(--dz-mute); white-space: nowrap;
}
.dz-date svg { color: var(--dz-p-ink); }
.dz-date b { color: var(--dz-ink); font-weight: 700; }

/* ===================== UMUMIY KARTA ===================== */
.dz-card {
  position: relative; background: var(--dz-card); border: 1px solid var(--dz-border);
  border-radius: 22px; padding: 22px; box-shadow: var(--dz-shadow);
}
.dz-card-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 18px; flex-wrap: wrap; }
.dz-card-title { display: flex; align-items: center; gap: 10px; font-size: 16px; font-weight: 800; letter-spacing: -.2px; color: var(--dz-ink); }
.dz-chip-ic {
  width: 32px; height: 32px; border-radius: 10px; flex-shrink: 0;
  display: flex; align-items: center; justify-content: center;
  color: var(--c-ink, var(--dz-p-ink));
  background: color-mix(in srgb, var(--c, var(--dz-p1)) 13%, transparent);
}
body.dark-mode .dz [style*="--c:"] { --c-ink: color-mix(in srgb, var(--c) 62%, #fff); }
.dz [style*="--c:"] { --c-ink: var(--c); }

/* ===================== STAT KARTALAR ===================== */
.dz-stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 16px; margin-bottom: 20px; }
.dz-stat {
  position: relative; overflow: hidden; text-align: left; cursor: pointer;
  background: var(--dz-card); border: 1px solid var(--dz-border); border-radius: 20px;
  padding: 18px; box-shadow: var(--dz-shadow); color: var(--dz-ink);
  display: flex; flex-direction: column; min-height: 168px;
  transition: transform .28s var(--dz-ease), box-shadow .28s, border-color .28s;
}
.dz-stat::before {
  content: ""; position: absolute; inset: 0; pointer-events: none;
  background: radial-gradient(120% 90% at 100% 0%, color-mix(in srgb, var(--c) 15%, transparent), transparent 58%);
  opacity: .55; transition: opacity .28s;
}
.dz-stat::after {
  content: ""; position: absolute; left: 18px; right: 18px; top: 0; height: 3px;
  border-radius: 0 0 4px 4px; background: var(--c); opacity: 0;
  transform: scaleX(.3); transition: opacity .28s, transform .35s var(--dz-ease);
}
.dz-stat:hover {
  transform: translateY(-5px);
  border-color: color-mix(in srgb, var(--c) 42%, var(--dz-border));
  box-shadow: 0 2px 4px rgba(15,23,42,.04), 0 22px 40px -16px color-mix(in srgb, var(--c) 45%, transparent);
}
.dz-stat:hover::before { opacity: 1; }
.dz-stat:hover::after { opacity: 1; transform: scaleX(1); }
.dz-stat > * { position: relative; }
.dz-stat-top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 14px; }
.dz-stat-ic {
  width: 44px; height: 44px; border-radius: 13px;
  display: flex; align-items: center; justify-content: center;
  color: var(--c-ink); background: color-mix(in srgb, var(--c) 13%, transparent);
  transition: transform .35s var(--dz-ease), background .28s, color .28s;
}
.dz-stat:hover .dz-stat-ic { transform: scale(1.08) rotate(-6deg); background: var(--c); color: #fff; }
.dz-stat-go { color: var(--dz-mute); opacity: .55; transition: transform .28s var(--dz-ease), opacity .28s, color .28s; display: flex; }
.dz-stat:hover .dz-stat-go { opacity: 1; color: var(--c-ink); transform: translate(2px, -2px); }
.dz-delta {
  font-size: 11.5px; font-weight: 800; padding: 4px 8px; border-radius: 999px;
  color: var(--c-ink); background: color-mix(in srgb, var(--c) 13%, transparent); white-space: nowrap;
}
.dz-delta.neg { color: #e11d48; background: color-mix(in srgb, #e11d48 12%, transparent); }
.dz-stat-label { font-size: 13px; font-weight: 600; color: var(--dz-ink2); }
.dz-stat-value { font-size: 30px; font-weight: 800; letter-spacing: -1px; line-height: 1.15; color: var(--dz-ink); }
.dz-stat-foot { margin-top: auto; padding-top: 12px; }
.dz-meter { height: 6px; border-radius: 999px; background: var(--dz-track); overflow: hidden; }
.dz-meter i {
  display: block; height: 100%; border-radius: 999px; background: var(--c);
  animation: dzGrowW 1.1s var(--dz-ease) backwards; animation-delay: calc(var(--i, 0) * 55ms + 250ms);
}
.dz-meter-note { margin-top: 7px; font-size: 11.5px; font-weight: 600; color: var(--dz-mute); display: flex; justify-content: space-between; gap: 8px; }
.dz-meter-note b { color: var(--dz-ink2); font-weight: 700; }
.dz-minibars { display: flex; align-items: flex-end; gap: 4px; height: 26px; }
.dz-minibars i {
  flex: 1; border-radius: 3px 3px 1px 1px; background: var(--c); min-height: 3px; opacity: .85;
  animation: dzGrowH .8s var(--dz-ease) backwards;
}

/* ===================== O'RTA QATOR ===================== */
.dz-mid { display: grid; grid-template-columns: minmax(300px, 1fr) minmax(0, 2.1fr); gap: 20px; margin-bottom: 20px; }

/* — To'ldirilish — */
.dz-fillcard { display: flex; flex-direction: column; }
.dz-fill { flex: 1; display: flex; align-items: center; gap: 22px; flex-wrap: wrap; align-content: center; }
.dz-ring { position: relative; width: 156px; height: 156px; flex-shrink: 0; margin: 0 auto; }
.dz-ring svg { display: block; transform: rotate(-90deg); }
.dz-ring .trk { stroke: var(--dz-track); }
.dz-ring .val {
  stroke-linecap: round;
  animation: dzRing 1.4s var(--dz-ease) backwards; animation-delay: .25s;
  filter: drop-shadow(0 4px 8px color-mix(in srgb, var(--dz-p1) 35%, transparent));
}
.dz-ring-mid { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; }
.dz-ring-pct {
  font-size: 34px; font-weight: 800; letter-spacing: -1.2px; line-height: 1;
  background: linear-gradient(135deg, var(--dz-p1), var(--dz-p2)); -webkit-background-clip: text;
  background-clip: text; -webkit-text-fill-color: transparent; color: transparent;
}
body.dark-mode .dz-ring-pct { background-image: linear-gradient(135deg, #a5b4fc, #c4b5fd); }
.dz-ring-cap { font-size: 11.5px; font-weight: 600; color: var(--dz-mute); margin-top: 5px; }
.dz-facts { flex: 1; min-width: 170px; display: flex; flex-direction: column; gap: 4px; }
.dz-fact { display: flex; align-items: center; gap: 10px; padding: 9px 0; border-bottom: 1px dashed var(--dz-border); font-size: 13px; color: var(--dz-ink2); }
.dz-fact:last-child { border-bottom: none; }
.dz-fact i { width: 9px; height: 9px; border-radius: 3px; flex-shrink: 0; }
.dz-fact b { margin-left: auto; color: var(--dz-ink); font-weight: 800; font-size: 14px; }
.dz-status {
  display: inline-flex; align-items: center; gap: 7px; font-size: 12px; font-weight: 700;
  padding: 5px 11px; border-radius: 999px;
  color: var(--c-ink); background: color-mix(in srgb, var(--c) 13%, transparent);
}
.dz-status i { width: 6px; height: 6px; border-radius: 50%; background: currentColor; animation: dzPulse 2s infinite; }

/* — Haftalik yuklama — */
.dz-legend { display: flex; align-items: center; gap: 16px; font-size: 12.5px; color: var(--dz-mute); font-weight: 600; flex-wrap: wrap; }
.dz-legend b { color: var(--dz-ink); font-weight: 800; }
.dz-legend .dash { display: inline-block; width: 20px; border-top: 2px dashed color-mix(in srgb, var(--dz-p-ink) 70%, transparent); vertical-align: middle; margin-right: 7px; }
.dz-wk { display: grid; grid-template-columns: auto minmax(0, 1fr); column-gap: 12px; }
.dz-wk-axis, .dz-wk-plot { position: relative; height: 236px; margin-top: 30px; }
.dz-wk-tick { position: absolute; right: 0; transform: translateY(50%); font-size: 11.5px; color: var(--dz-mute); font-weight: 600; line-height: 1; }
.dz-wk-line { position: absolute; left: 0; right: 0; border-top: 1px solid var(--dz-grid); }
.dz-wk-line.base { border-top-color: var(--dz-border); }
.dz-wk-avg { position: absolute; left: 0; right: 0; border-top: 2px dashed color-mix(in srgb, var(--dz-p-ink) 55%, transparent); z-index: 1; animation: dzFade .8s 1s backwards; }
.dz-wk-cols, .dz-wk-days { display: flex; gap: clamp(6px, 2vw, 28px); padding: 0 10px; }
.dz-wk-cols { position: absolute; inset: 0; }
.dz-wk-col { flex: 1; min-width: 0; position: relative; cursor: default; }
.dz-wk-bar {
  position: absolute; left: 50%; bottom: 0; width: min(100%, 62px); margin-left: calc(min(100%, 62px) / -2);
  height: max(4px, var(--h)); border-radius: 12px 12px 3px 3px; overflow: hidden;
  background: linear-gradient(180deg, #8b93fb 0%, #6366f1 45%, #7c3aed 100%);
  box-shadow: 0 12px 22px -10px rgba(99,102,241,.75);
  animation: dzGrowH .95s var(--dz-ease) backwards; animation-delay: calc(var(--i) * 80ms + 200ms);
  transition: opacity .25s, filter .25s;
}
.dz-wk-bar::before { content: ""; position: absolute; inset: 0; background: linear-gradient(90deg, rgba(255,255,255,.28), rgba(255,255,255,0) 55%); }
.dz-wk-bar::after {
  content: ""; position: absolute; top: 0; bottom: 0; left: 0; width: 45%;
  background: linear-gradient(100deg, transparent, rgba(255,255,255,.35), transparent);
  animation: dzShine 4.5s ease-in-out infinite; animation-delay: calc(var(--i) * 250ms + 1.4s);
  transform: translateX(-120%);
}
.dz-wk-col.empty .dz-wk-bar { background: var(--dz-track); box-shadow: none; }
.dz-wk-col.empty .dz-wk-bar::before, .dz-wk-col.empty .dz-wk-bar::after { display: none; }
.dz-wk-cols:hover .dz-wk-col:not(:hover) .dz-wk-bar { opacity: .42; }
.dz-wk-col:hover .dz-wk-bar { filter: brightness(1.08) saturate(1.1); }
.dz-wk-val {
  position: absolute; left: 50%; bottom: calc(max(4px, var(--h)) + 6px); transform: translateX(-50%);
  z-index: 2; white-space: nowrap; font-size: 13px; font-weight: 800; color: var(--dz-ink);
  padding: 3px 8px; border-radius: 999px;
  animation: dzFade .5s backwards; animation-delay: calc(var(--i) * 80ms + 800ms);
  transition: background .2s, color .2s;
}
.dz-wk-val span { display: none; font-weight: 600; }
.dz-wk-col:hover .dz-wk-val, .dz-wk-col:focus-visible .dz-wk-val { background: var(--dz-ink); color: var(--dz-card); box-shadow: var(--dz-shadow); }
.dz-wk-col:hover .dz-wk-val span, .dz-wk-col:focus-visible .dz-wk-val span { display: inline; }
.dz-wk-empty {
  position: absolute; inset: 0; z-index: 3; display: flex; flex-direction: column; gap: 10px;
  align-items: center; justify-content: center; text-align: center; color: var(--dz-mute); font-size: 13px; font-weight: 600;
}
.dz-wk-empty .ic { width: 46px; height: 46px; border-radius: 14px; display: flex; align-items: center; justify-content: center; background: var(--dz-soft); }
.dz-wk-days { grid-column: 2; padding-top: 10px; }
.dz-wk-day { flex: 1; min-width: 0; text-align: center; color: var(--dz-mute); font-size: 12.5px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dz-wk-day.today span { color: var(--dz-p-ink); font-weight: 800; background: color-mix(in srgb, var(--dz-p1) 13%, transparent); padding: 3px 9px; border-radius: 999px; }

/* ===================== PASTKI QATOR ===================== */
.dz-info { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 20px; }
.dz-list { display: flex; flex-direction: column; gap: 2px; margin: 0 -8px; }
.dz-row {
  display: flex; align-items: center; gap: 12px; width: 100%; border: none; background: none;
  padding: 8px; border-radius: 12px; cursor: pointer; text-align: left; color: var(--dz-ink);
  transition: background .18s, transform .22s var(--dz-ease);
}
.dz-row:hover { background: var(--dz-soft); transform: translateX(3px); }
.dz-ava {
  width: 36px; height: 36px; border-radius: 11px; flex-shrink: 0;
  display: flex; align-items: center; justify-content: center;
  font-size: 12.5px; font-weight: 800; letter-spacing: -.2px;
  color: var(--c-ink); background: color-mix(in srgb, var(--c) 14%, transparent);
}
.dz-ava.round { border-radius: 50%; color: #fff; background: linear-gradient(135deg, var(--c), color-mix(in srgb, var(--c) 60%, #1e1b4b)); }
.dz-ava.dot i { width: 10px; height: 10px; border-radius: 50%; background: var(--c); box-shadow: 0 0 0 4px color-mix(in srgb, var(--c) 22%, transparent); }
.dz-row-name { flex: 1; min-width: 0; font-size: 13.5px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dz-row-meta { flex-shrink: 0; font-size: 12px; font-weight: 600; color: var(--dz-mute); }
.dz-live { flex-shrink: 0; display: inline-flex; align-items: center; gap: 6px; font-size: 11.5px; font-weight: 800; color: var(--dz-ok); background: color-mix(in srgb, var(--dz-ok) 12%, transparent); padding: 4px 9px; border-radius: 999px; }
.dz-live i { width: 6px; height: 6px; border-radius: 50%; background: currentColor; animation: dzPulse 2s infinite; }
.dz-more {
  margin-top: 14px; width: 100%; border: 1px solid transparent; cursor: pointer;
  background: color-mix(in srgb, var(--dz-p1) 9%, transparent); color: var(--dz-p-ink);
  font-weight: 700; font-size: 13px; padding: 11px 12px; border-radius: 12px;
  display: flex; align-items: center; justify-content: center; gap: 8px;
  transition: background .2s, color .2s, box-shadow .2s;
}
.dz-more svg { transition: transform .25s var(--dz-ease); }
.dz-more:hover { background: linear-gradient(135deg, var(--dz-p1), var(--dz-p2)); color: #fff; box-shadow: 0 12px 22px -10px rgba(99,102,241,.8); }
.dz-more:hover svg { transform: translateX(4px); }
.dz-empty { text-align: center; padding: 22px 8px; color: var(--dz-mute); font-size: 13px; }
.dz-empty .ic { width: 46px; height: 46px; margin: 0 auto 10px; border-radius: 14px; display: flex; align-items: center; justify-content: center; background: var(--dz-soft); color: var(--dz-mute); }
.dz-listcard { display: flex; flex-direction: column; }
.dz-listcard .dz-more { margin-top: auto; }
.dz-listcard .dz-list { margin-bottom: 14px; }

.dz-quick { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.dz-qa {
  position: relative; overflow: hidden; min-height: 96px; border-radius: 16px; cursor: pointer;
  background: var(--dz-soft); border: 1px solid var(--dz-border); color: var(--dz-ink);
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 9px;
  font-weight: 700; font-size: 12px; text-align: center; padding: 10px 6px; line-height: 1.25;
  transition: transform .25s var(--dz-ease), border-color .25s, box-shadow .25s, background .25s;
}
.dz-qa .ic {
  width: 38px; height: 38px; border-radius: 12px; display: flex; align-items: center; justify-content: center;
  color: var(--c-ink); background: color-mix(in srgb, var(--c) 15%, transparent);
  transition: transform .3s var(--dz-ease), background .25s, color .25s;
}
.dz-qa:hover {
  transform: translateY(-4px); background: var(--dz-card);
  border-color: color-mix(in srgb, var(--c) 45%, var(--dz-border));
  box-shadow: 0 16px 28px -16px color-mix(in srgb, var(--c) 60%, transparent);
}
.dz-qa:hover .ic { background: var(--c); color: #fff; transform: scale(1.1) rotate(-6deg); }

/* ===================== GRADIENT PANELLAR (onboarding / banner) ===================== */
.dz-glow {
  position: relative; overflow: hidden; color: #fff; border-radius: 24px;
  background: linear-gradient(120deg, #4338ca 0%, #6d28d9 55%, #7e22ce 100%);
  box-shadow: 0 24px 48px -20px rgba(79,70,229,.7);
}
.dz-glow::before, .dz-glow::after { content: ""; position: absolute; border-radius: 50%; filter: blur(46px); pointer-events: none; }
.dz-glow::before { width: 300px; height: 300px; left: -70px; top: -150px; background: rgba(56,189,248,.5); animation: dzFloatA 11s ease-in-out infinite; }
.dz-glow::after { width: 340px; height: 340px; right: -60px; bottom: -200px; background: rgba(236,72,153,.5); animation: dzFloatB 13s ease-in-out infinite; }
.dz-glow > * { position: relative; z-index: 1; }
.dz-glow-grid {
  position: absolute !important; inset: 0; z-index: 0 !important; pointer-events: none; opacity: .5;
  background-image: linear-gradient(rgba(255,255,255,.07) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.07) 1px, transparent 1px);
  background-size: 34px 34px;
  -webkit-mask-image: linear-gradient(90deg, transparent, #000 30%, #000 70%, transparent);
  mask-image: linear-gradient(90deg, transparent, #000 30%, #000 70%, transparent);
}

.dz-banner { margin-top: 22px; padding: 26px 32px; display: flex; align-items: center; justify-content: space-between; gap: 18px; flex-wrap: wrap; }
.dz-banner-l { display: flex; align-items: center; gap: 18px; min-width: 0; }
.dz-banner-ic { width: 54px; height: 54px; border-radius: 17px; flex-shrink: 0; display: flex; align-items: center; justify-content: center; background: rgba(255,255,255,.16); border: 1px solid rgba(255,255,255,.28); backdrop-filter: blur(6px); }
.dz-banner-title { font-size: 21px; font-weight: 800; letter-spacing: -.3px; }
.dz-banner-text { opacity: .86; font-size: 14px; margin-top: 3px; }
.dz-banner-btn {
  background: #fff; color: #4338ca; border: none; padding: 13px 20px; border-radius: 14px;
  font-weight: 800; font-size: 14px; cursor: pointer; display: inline-flex; align-items: center; gap: 9px;
  transition: transform .22s var(--dz-ease), box-shadow .22s;
}
.dz-banner-btn svg { transition: transform .25s var(--dz-ease); }
.dz-banner-btn:hover { transform: translateY(-2px); box-shadow: 0 14px 28px -8px rgba(15,23,42,.45); }
.dz-banner-btn:hover svg { transform: translateX(4px); }

.dz-onb { padding: 22px 24px; margin-bottom: 20px; }
.dz-onb-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 12px; }
.dz-onb-title { font-size: 17px; font-weight: 800; display: flex; align-items: center; gap: 10px; }
.dz-onb-sub { font-size: 13px; opacity: .86; margin-top: 3px; }
.dz-onb-pct { font-size: 28px; font-weight: 800; letter-spacing: -1px; }
.dz-onb-bar { height: 6px; border-radius: 999px; background: rgba(255,255,255,.2); overflow: hidden; margin-bottom: 16px; }
.dz-onb-bar i { display: block; height: 100%; border-radius: 999px; background: #fff; animation: dzGrowW 1.1s var(--dz-ease) backwards; }
.dz-onb-steps { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.dz-onb-step {
  display: flex; align-items: center; gap: 10px; border: 1px solid rgba(255,255,255,.3);
  background: rgba(255,255,255,.1); color: #fff; border-radius: 13px; padding: 11px 13px;
  font-size: 13px; font-weight: 700; cursor: pointer; text-align: left; line-height: 1.3;
  transition: background .18s, transform .2s var(--dz-ease);
}
.dz-onb-step:hover { background: rgba(255,255,255,.2); transform: translateY(-2px); }
.dz-onb-step.done { background: rgba(255,255,255,.94); color: #047857; border-color: transparent; }
.dz-onb-num { width: 24px; height: 24px; border-radius: 50%; flex-shrink: 0; display: inline-flex; align-items: center; justify-content: center; background: rgba(255,255,255,.24); font-size: 12px; font-weight: 800; }
.dz-onb-step.done .dz-onb-num { background: #d1fae5; color: #047857; }

/* ===================== RESPONSIVE ===================== */
@media (max-width: 1350px) { .dz-info { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 1100px) { .dz-mid { grid-template-columns: 1fr; } }
@media (max-width: 900px) { .dz-onb-steps { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 800px) {
  .dz-info { grid-template-columns: 1fr; }
  .dz-search-wrap { flex: 1; min-width: 200px; }
  .dash-search { width: 100%; }
  .dz-title { font-size: 26px; }
  .dz-banner { padding: 22px; }
  .dz-wk-val { font-size: 11.5px; padding: 2px 5px; }
}
@media (max-width: 560px) {
  .dz-onb-steps { grid-template-columns: 1fr; }
  .dz-date { display: none; }
  .dz-stats { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
  .dz-card { padding: 18px; border-radius: 20px; }
}
@media (prefers-reduced-motion: reduce) {
  .dz *, .dz *::before, .dz *::after { animation: none !important; transition: none !important; }
}
@media print {
  .dz-tools, .dz-banner-btn { display: none !important; }
  .dz *, .dz *::before, .dz *::after { animation: none !important; }
}
`;

// =====================================================================
//  SAHIFA
// =====================================================================
export default function DashboardPage({
  classes = [],
  subjects = [],
  teachers = [],
  rooms = [],
  timeslots = [],
  schedule = {},
  classSubjects = {},
  setActivePage,
  darkMode,
  setDarkMode,
}) {
  const go = (page) => { if (setActivePage) setActivePage(page); };
  const totalLessons = useMemo(() => countLessons(schedule), [schedule]);
  const capacity = classes.length * timeslots.length * DAYS.length; // taxminiy sig'im
  const percent = Math.round((totalLessons / Math.max(capacity, 1)) * 100);
  const ringPct = Math.min(100, Math.max(0, percent));

  const recentClasses = [...classes].slice(-5).reverse();
  const recentSubjects = [...subjects].slice(-5).reverse();
  const recentTeachers = [...teachers].slice(-5).reverse();

  // ——— Jadvalda haqiqatan ishlatilgan ma'lumotlar ———
  const usage = useMemo(() => {
    const used = scheduleUsage(schedule);
    const hit = (list, set) => list.filter((x) => x && set.has(String(x.id))).length;
    return {
      classes: hit(classes, used.classes),
      subjects: hit(subjects, used.subjects),
      teachers: hit(teachers, used.teachers),
      rooms: hit(rooms, used.rooms),
      timeslots: hit(timeslots, used.timeslots),
    };
  }, [schedule, classes, subjects, teachers, rooms, timeslots]);

  // ——— Oylik o'sish: joriy oy boshidagi holat localStorage'da saqlanadi ———
  const [deltas, setDeltas] = useState({});
  useEffect(() => {
    const monthKey = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, "0")}`;
    const current = {
      classes: classes.length,
      subjects: subjects.length,
      teachers: teachers.length,
      rooms: rooms.length,
      timeslots: timeslots.length,
      lessons: totalLessons,
    };
    try {
      const raw = localStorage.getItem("dash_month_snapshot");
      const snap = raw ? JSON.parse(raw) : null;
      if (!snap || snap.month !== monthKey || !snap.values) {
        localStorage.setItem("dash_month_snapshot", JSON.stringify({ month: monthKey, values: current }));
        setDeltas({});
      } else {
        const d = {};
        Object.keys(current).forEach((k) => {
          const prev = typeof snap.values[k] === "number" ? snap.values[k] : current[k];
          d[k] = current[k] - prev;
        });
        setDeltas(d);
      }
    } catch {
      setDeltas({});
    }
  }, [classes.length, subjects.length, teachers.length, rooms.length, timeslots.length, totalLessons]);

  // ——— Haftalik yuklama — kunlik dars soni ———
  const dayCounts = DAYS.map((day) =>
    Object.values(schedule?.[day] || {}).reduce((sum, arr) => sum + (Array.isArray(arr) ? arr.length : 0), 0)
  );
  const rawMax = Math.max(0, ...dayCounts);
  const scale = niceScale(rawMax);
  const dayAvg = Math.round(totalLessons / DAYS.length);
  const busiestIdx = rawMax > 0 ? dayCounts.indexOf(rawMax) : -1;

  const stats = [
    { key: "classes", label: "Sinflar", value: classes.length, color: "#6366f1", page: "classes", icon: "cap", used: usage.classes, note: "jadvalda" },
    { key: "subjects", label: "Fanlar", value: subjects.length, color: "#10b981", page: "subjects", icon: "book", used: usage.subjects, note: "jadvalda" },
    { key: "teachers", label: "O‘qituvchilar", value: teachers.length, color: "#f59e0b", page: "teachers", icon: "users", used: usage.teachers, note: "dars beradi" },
    { key: "rooms", label: "Xonalar", value: rooms.length, color: "#0ea5e9", page: "rooms", icon: "door", used: usage.rooms, note: "band" },
    { key: "timeslots", label: "Dars vaqtlari", value: timeslots.length, color: "#ec4899", page: "timeslots", icon: "clock", used: usage.timeslots, note: "ishlatilgan" },
    { key: "lessons", label: "Jadval darslar", value: totalLessons, color: "#8b5cf6", page: "schedule", icon: "calendar" },
  ];

  const quickActions = [
    { icon: "zap", title: "Avtomatik jadval", page: "schedule", color: "#f59e0b" },
    { icon: "grid", title: "Jadvalni ko‘rish", page: "schedule", color: "#6366f1" },
    { icon: "table", title: "Excel export", page: "importExport", color: "#10b981" },
    { icon: "cap", title: "Sinflar", page: "classes", color: "#0ea5e9" },
    { icon: "book", title: "Fanlar", page: "subjects", color: "#ec4899" },
    { icon: "users", title: "O‘qituvchilar", page: "teachers", color: "#8b5cf6" },
  ];

  // ——— Onboarding checklist ———
  const onboardSteps = [
    { key: "classes", label: "Sinflarni kiriting", page: "classes", done: classes.length > 0 },
    { key: "subjects", label: "Fanlarni qo'shing", page: "subjects", done: subjects.length > 0 },
    { key: "teachers", label: "O'qituvchilarni kiriting", page: "teachers", done: teachers.length > 0 },
    { key: "timeslots", label: "Dars vaqtlarini sozlang", page: "timeslots", done: timeslots.length > 0 },
    { key: "classSubjects", label: "Sinf-fan soatlarini bog'lang", page: "classSubjects", done: Object.keys(classSubjects || {}).length > 0 },
    { key: "schedule", label: "Jadvalni tuzing", page: "schedule", done: totalLessons > 0 },
  ];
  const doneCount = onboardSteps.filter((s) => s.done).length;
  const onboardingDone = doneCount === onboardSteps.length;
  const pendingSteps = onboardSteps.filter((s) => !s.done);
  const onboardPct = Math.round((doneCount / onboardSteps.length) * 100);

  // ——— Qidiruv (sinf / fan / o'qituvchi bo'yicha) ———
  const [q, setQ] = useState("");
  const searchResults = useMemo(() => {
    const term = q.trim().toLowerCase();
    if (!term) return [];
    const out = [];
    classes.forEach((c) => {
      if ((c.name || "").toLowerCase().includes(term)) out.push({ id: `c-${c.id}`, icon: "cap", color: "#6366f1", name: c.name, meta: "Sinf", page: "classes" });
    });
    subjects.forEach((s) => {
      if ((s.name || "").toLowerCase().includes(term)) out.push({ id: `s-${s.id}`, icon: "book", color: "#10b981", name: s.name, meta: "Fan", page: "subjects" });
    });
    teachers.forEach((t) => {
      if ((t.name || "").toLowerCase().includes(term)) out.push({ id: `t-${t.id}`, icon: "users", color: "#f59e0b", name: t.name, meta: "O‘qituvchi", page: "teachers" });
    });
    return out.slice(0, 8);
  }, [q, classes, subjects, teachers]);

  // ——— Bildirishnomalar (bajarilmagan bosqichlar) ———
  const [notifOpen, setNotifOpen] = useState(false);
  const notifRef = useRef(null);
  useEffect(() => {
    if (!notifOpen) return undefined;
    const onDown = (e) => { if (notifRef.current && !notifRef.current.contains(e.target)) setNotifOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") setNotifOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [notifOpen]);

  // ——— Sana va salomlashuv ———
  const now = new Date();
  const dateLabel = `${now.getDate()}-${UZ_MONTHS[now.getMonth()]}, ${now.getFullYear()}`;
  const todayIdx = now.getDay() - 1; // yakshanba → -1 (jadvalda yo'q)
  const hour = now.getHours();
  const greeting = hour < 5 ? "Xayrli tun" : hour < 11 ? "Xayrli tong" : hour < 18 ? "Xayrli kun" : "Xayrli kech";

  // ——— Tungi rejim: App holati orqali (saqlanadi); prop bo'lmasa — body klassi ———
  const [localDark, setLocalDark] = useState(
    () => typeof document !== "undefined" && document.body.classList.contains("dark-mode")
  );
  const isDark = typeof darkMode === "boolean" ? darkMode : localDark;
  const toggleDark = () => {
    if (typeof setDarkMode === "function") { setDarkMode((v) => !v); return; }
    const next = !document.body.classList.contains("dark-mode");
    document.body.classList.toggle("dark-mode", next);
    setLocalDark(next);
  };

  // ——— To'ldirilish holati ———
  const fillStatus = totalLessons === 0
    ? { text: "Boshlanmagan", color: "#64748b" }
    : percent >= 90 ? { text: "A’lo", color: "#10b981" }
    : percent >= 60 ? { text: "Yaxshi", color: "#6366f1" }
    : { text: "Jarayonda", color: "#f59e0b" };
  const freeSlots = Math.max(0, capacity - totalLessons);

  return (
    <div className="dz">
      <style>{DASH_CSS}</style>

      {/* ===================== HEADER ===================== */}
      <div className="dz-head dz-in">
        <div>
          <div className="dz-eyebrow"><i />{greeting}</div>
          <h1 className="dz-title">Dashboard</h1>
          <div className="dz-sub dash-sub">Smartjadval.uz — Avtomatik dars jadvali platformasi</div>
        </div>

        <div className="dz-tools">
          <div className="dz-search-wrap">
            <label className="dash-search">
              <Icon name="search" size={18} />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Escape") setQ(""); }}
                placeholder="Qidirish..."
                aria-label="Sinf, fan yoki o‘qituvchini qidirish"
              />
            </label>
            {q.trim() && (
              <div className="dz-drop search">
                {searchResults.length === 0 ? (
                  <div className="dz-drop-empty">Hech narsa topilmadi</div>
                ) : (
                  searchResults.map((r) => (
                    <button
                      type="button"
                      key={r.id}
                      className="dz-drop-item"
                      style={{ "--c": r.color }}
                      onClick={() => { setQ(""); go(r.page); }}
                    >
                      <span className="ic"><Icon name={r.icon} size={16} /></span>
                      <span className="nm">{r.name}</span>
                      <small>{r.meta}</small>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <div className="dz-notif-wrap" ref={notifRef}>
            <button
              type="button"
              className={`dz-ibtn ${pendingSteps.length > 0 ? "has-badge" : ""}`}
              title="Bildirishnomalar"
              aria-label="Bildirishnomalar"
              aria-expanded={notifOpen}
              onClick={() => setNotifOpen((v) => !v)}
            >
              <Icon name="bell" />
              {pendingSteps.length > 0 && <span className="dz-badge">{pendingSteps.length}</span>}
            </button>
            {notifOpen && (
              <div className="dz-drop notif">
                <div className="dz-drop-title">Bildirishnomalar</div>
                {pendingSteps.length === 0 ? (
                  <div className="dz-drop-ok"><Icon name="check" size={17} /> Barcha bosqichlar bajarilgan!</div>
                ) : (
                  pendingSteps.map((s) => (
                    <button
                      type="button"
                      key={s.key}
                      className="dz-drop-item"
                      style={{ "--c": "#f59e0b" }}
                      onClick={() => { setNotifOpen(false); go(s.page); }}
                    >
                      <span className="ic"><Icon name="alert" size={16} /></span>
                      <span className="nm">{s.label}</span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>

          <button
            type="button"
            className="dz-ibtn"
            title={isDark ? "Kunduzgi rejim" : "Tungi rejim"}
            aria-label={isDark ? "Kunduzgi rejim" : "Tungi rejim"}
            onClick={toggleDark}
          >
            <Icon name={isDark ? "sun" : "moon"} />
          </button>

          <div className="dz-date">
            <Icon name="calendar" size={17} />
            <span>Bugun: <b>{dateLabel}</b></span>
          </div>
        </div>
      </div>

      {/* ===================== ONBOARDING ===================== */}
      {!onboardingDone && (
        <div className="dz-glow dz-onb dz-in" style={{ "--i": 1 }}>
          <div className="dz-glow-grid" />
          <div className="dz-onb-head">
            <div>
              <div className="dz-onb-title"><Icon name="rocket" size={20} /> Boshlash bosqichlari</div>
              <div className="dz-onb-sub">
                Jadval tuzish uchun quyidagi qadamlarni bajaring — {doneCount}/{onboardSteps.length} bajarildi
              </div>
            </div>
            <div className="dz-onb-pct">{onboardPct}%</div>
          </div>
          <div className="dz-onb-bar"><i style={{ width: `${onboardPct}%` }} /></div>
          <div className="dz-onb-steps">
            {onboardSteps.map((st, i) => (
              <button
                type="button"
                key={st.key}
                className={`dz-onb-step ${st.done ? "done" : ""}`}
                onClick={() => go(st.page)}
                title={st.label}
              >
                <span className="dz-onb-num">{st.done ? <Icon name="check" size={13} stroke={3} /> : i + 1}</span>
                <span>{st.label}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ===================== STAT KARTALAR ===================== */}
      <div className="dz-stats">
        {stats.map((s, i) => {
          const delta = deltas[s.key] || 0;
          const usedPct = s.value > 0 ? Math.min(100, Math.round(((s.used || 0) / s.value) * 100)) : 0;
          return (
            <button
              type="button"
              className="dz-stat dz-in"
              key={s.key}
              style={{ "--c": s.color, "--i": i + 1 }}
              onClick={() => go(s.page)}
              title={`${s.label} bo'limi`}
            >
              <div className="dz-stat-top">
                <span className="dz-stat-ic"><Icon name={s.icon} size={22} /></span>
                {delta !== 0 ? (
                  <span className={`dz-delta ${delta < 0 ? "neg" : ""}`} title="Joriy oy boshidan beri">
                    {delta > 0 ? `+${fmt(delta)}` : `−${fmt(Math.abs(delta))}`} bu oy
                  </span>
                ) : (
                  <span className="dz-stat-go"><Icon name="arrowUpRight" size={18} /></span>
                )}
              </div>
              <div className="dz-stat-label">{s.label}</div>
              <div className="dz-stat-value"><CountUp value={s.value} /></div>

              <div className="dz-stat-foot">
                {s.key === "lessons" ? (
                  <>
                    <div className="dz-minibars" aria-hidden="true">
                      {dayCounts.map((c, d) => (
                        <i
                          key={DAYS[d]}
                          style={{
                            height: `${rawMax > 0 ? Math.round((c / rawMax) * 100) : 0}%`,
                            animationDelay: `${400 + d * 70}ms`,
                          }}
                        />
                      ))}
                    </div>
                    <div className="dz-meter-note">
                      <span>Du – Sha</span>
                      {totalLessons > 0
                        ? <span>kuniga <b>~{fmt(dayAvg)}</b></span>
                        : <span>Hali tuzilmagan</span>}
                    </div>
                  </>
                ) : s.value === 0 ? (
                  <div className="dz-meter-note"><span>Hali kiritilmagan</span></div>
                ) : (
                  <>
                    <div className="dz-meter"><i style={{ width: `${usedPct}%` }} /></div>
                    <div className="dz-meter-note">
                      <span><b>{fmt(s.used)}</b> / {fmt(s.value)} {s.note}</span>
                      <span>{usedPct}%</span>
                    </div>
                  </>
                )}
              </div>
            </button>
          );
        })}
      </div>

      {/* ===================== O'RTA QATOR ===================== */}
      <div className="dz-mid">
        <div className="dz-card dz-fillcard dz-in" style={{ "--i": 7 }}>
          <div className="dz-card-head">
            <div className="dz-card-title">Jadval to‘ldirilishi</div>
            <span className="dz-status" style={{ "--c": fillStatus.color }}><i />{fillStatus.text}</span>
          </div>
          <div className="dz-fill">
            <div className="dz-ring" role="img" aria-label={`Jadval ${percent}% to‘ldirilgan`}>
              <svg width="156" height="156" viewBox="0 0 156 156">
                <defs>
                  <linearGradient id="dzRingGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#818cf8" />
                    <stop offset="55%" stopColor="#6366f1" />
                    <stop offset="100%" stopColor="#a855f7" />
                  </linearGradient>
                </defs>
                <circle className="trk" cx="78" cy="78" r={RING_R} fill="none" strokeWidth="14" />
                {ringPct > 0 && (
                  <circle
                    className="val" cx="78" cy="78" r={RING_R} fill="none" strokeWidth="14"
                    stroke="url(#dzRingGrad)"
                    strokeDasharray={RING_C.toFixed(2)}
                    strokeDashoffset={(RING_C * (1 - ringPct / 100)).toFixed(2)}
                  />
                )}
              </svg>
              <div className="dz-ring-mid">
                <div className="dz-ring-pct"><CountUp value={percent} duration={1400} suffix="%" /></div>
                <div className="dz-ring-cap">to‘ldirilgan</div>
              </div>
            </div>
            <div className="dz-facts">
              <div className="dz-fact"><i style={{ background: "#6366f1" }} />Joylashtirilgan<b>{fmt(totalLessons)}</b></div>
              <div className="dz-fact"><i style={{ background: "var(--dz-track)" }} />Bo‘sh o‘rin<b>{fmt(freeSlots)}</b></div>
              <div className="dz-fact"><i style={{ background: "#a855f7" }} />Taxminiy maksimum<b>{fmt(capacity)}</b></div>
            </div>
          </div>
        </div>

        <div className="dz-card dz-in" style={{ "--i": 8 }}>
          <div className="dz-card-head">
            <div className="dz-card-title">Haftalik dars yuklamasi</div>
            {totalLessons > 0 && (
              <div className="dz-legend">
                <span><i className="dash" />O‘rtacha <b>{fmt(dayAvg)}</b></span>
                {busiestIdx >= 0 && <span>Eng yuklangan: <b>{DAYS[busiestIdx]}</b></span>}
              </div>
            )}
          </div>
          <div className="dz-wk">
            <div className="dz-wk-axis" style={{ width: `${String(scale.top).length * 7.5 + 4}px` }}>
              {scale.ticks.map((t) => (
                <div key={t} className="dz-wk-tick" style={{ bottom: `${(t / scale.top) * 100}%` }}>{fmt(t)}</div>
              ))}
            </div>
            <div className="dz-wk-plot">
              {scale.ticks.map((t) => (
                <div key={t} className={`dz-wk-line ${t === 0 ? "base" : ""}`} style={{ bottom: `${(t / scale.top) * 100}%` }} />
              ))}
              {totalLessons > 0 && (
                <div className="dz-wk-avg" style={{ bottom: `${(dayAvg / scale.top) * 100}%` }} />
              )}
              {totalLessons === 0 && (
                <div className="dz-wk-empty">
                  <span className="ic"><Icon name="chart" /></span>
                  Jadval tuzilgach, kunlik yuklama shu yerda ko‘rinadi
                </div>
              )}
              <div className="dz-wk-cols">
                {DAYS.map((day, i) => {
                  const count = dayCounts[i];
                  const share = totalLessons > 0 ? Math.round((count / totalLessons) * 100) : 0;
                  return (
                    <div
                      className={`dz-wk-col ${count === 0 ? "empty" : ""}`}
                      key={day}
                      tabIndex={0}
                      style={{ "--h": `${(count / scale.top) * 100}%`, "--i": i }}
                      aria-label={`${day}: ${count} ta dars, haftaning ${share}%`}
                    >
                      <div className="dz-wk-val">{fmt(count)}<span> dars · {share}%</span></div>
                      <div className="dz-wk-bar" />
                    </div>
                  );
                })}
              </div>
            </div>
            <div className="dz-wk-days">
              {DAYS.map((day, i) => (
                <div className={`dz-wk-day ${i === todayIdx ? "today" : ""}`} key={day} title={i === todayIdx ? "Bugun" : day}>
                  <span>{day}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ===================== PASTKI QATOR ===================== */}
      <div className="dz-info">
        <div className="dz-card dz-listcard dz-in" style={{ "--i": 9 }}>
          <div className="dz-card-head">
            <div className="dz-card-title">
              <span className="dz-chip-ic" style={{ "--c": "#6366f1" }}><Icon name="cap" size={17} /></span>
              Oxirgi sinflar
            </div>
          </div>
          {recentClasses.length === 0 ? (
            <div className="dz-empty"><div className="ic"><Icon name="cap" /></div>Hozircha sinflar yo‘q</div>
          ) : (
            <div className="dz-list">
              {recentClasses.map((c, i) => (
                <button type="button" className="dz-row" key={c.id} onClick={() => go("classes")}>
                  <span className="dz-ava" style={{ "--c": AVATAR_COLORS[i % AVATAR_COLORS.length] }}>
                    {(String(c.name || "").match(/\d+/) || [String(c.name || "?").charAt(0)])[0]}
                  </span>
                  <span className="dz-row-name">{c.name}</span>
                  <span className="dz-row-meta">{c.students || 25} o‘quvchi</span>
                </button>
              ))}
            </div>
          )}
          <button type="button" className="dz-more" onClick={() => go("classes")}>
            {recentClasses.length === 0 ? "Sinf qo‘shish" : "Barchasini ko‘rish"} <Icon name="arrow" size={16} />
          </button>
        </div>

        <div className="dz-card dz-listcard dz-in" style={{ "--i": 10 }}>
          <div className="dz-card-head">
            <div className="dz-card-title">
              <span className="dz-chip-ic" style={{ "--c": "#10b981" }}><Icon name="book" size={17} /></span>
              Oxirgi fanlar
            </div>
          </div>
          {recentSubjects.length === 0 ? (
            <div className="dz-empty"><div className="ic"><Icon name="book" /></div>Hozircha fanlar yo‘q</div>
          ) : (
            <div className="dz-list">
              {recentSubjects.map((s, i) => (
                <button type="button" className="dz-row" key={s.id} onClick={() => go("subjects")} title={s.name}>
                  <span className="dz-ava dot" style={{ "--c": s.color || SUBJECT_COLORS[i % SUBJECT_COLORS.length] }}><i /></span>
                  <span className="dz-row-name">{s.name}</span>
                  <span className="dz-row-meta">{s.weeklyHours || 1} soat</span>
                </button>
              ))}
            </div>
          )}
          <button type="button" className="dz-more" onClick={() => go("subjects")}>
            {recentSubjects.length === 0 ? "Fan qo‘shish" : "Barchasini ko‘rish"} <Icon name="arrow" size={16} />
          </button>
        </div>

        <div className="dz-card dz-listcard dz-in" style={{ "--i": 11 }}>
          <div className="dz-card-head">
            <div className="dz-card-title">
              <span className="dz-chip-ic" style={{ "--c": "#f59e0b" }}><Icon name="users" size={17} /></span>
              Oxirgi o‘qituvchilar
            </div>
          </div>
          {recentTeachers.length === 0 ? (
            <div className="dz-empty"><div className="ic"><Icon name="users" /></div>Hozircha o‘qituvchilar yo‘q</div>
          ) : (
            <div className="dz-list">
              {recentTeachers.map((t, i) => (
                <button type="button" className="dz-row" key={t.id} onClick={() => go("teachers")} title={t.name}>
                  <span className="dz-ava round" style={{ "--c": AVATAR_COLORS[i % AVATAR_COLORS.length] }}>{initials(t.name)}</span>
                  <span className="dz-row-name">{t.name}</span>
                  <span className="dz-live"><i />Faol</span>
                </button>
              ))}
            </div>
          )}
          <button type="button" className="dz-more" onClick={() => go("teachers")}>
            {recentTeachers.length === 0 ? "O‘qituvchi qo‘shish" : "Barchasini ko‘rish"} <Icon name="arrow" size={16} />
          </button>
        </div>

        <div className="dz-card dz-in" style={{ "--i": 12 }}>
          <div className="dz-card-head">
            <div className="dz-card-title">
              <span className="dz-chip-ic" style={{ "--c": "#8b5cf6" }}><Icon name="zap" size={17} /></span>
              Tezkor amallar
            </div>
          </div>
          <div className="dz-quick">
            {quickActions.map((a) => (
              <button
                type="button"
                className="dz-qa"
                key={a.title}
                style={{ "--c": a.color }}
                onClick={() => go(a.page)}
                title={a.title}
              >
                <span className="ic"><Icon name={a.icon} size={19} /></span>
                <span>{a.title}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ===================== BANNER ===================== */}
      <div className="dz-glow dz-banner dz-in" style={{ "--i": 13 }}>
        <div className="dz-glow-grid" />
        <div className="dz-banner-l">
          <div className="dz-banner-ic"><Icon name={totalLessons > 0 ? "chart" : "zap"} size={26} /></div>
          <div>
            <div className="dz-banner-title">
              {totalLessons > 0 ? "Zo‘r ish! Jadvalingiz mukammallashib bormoqda" : "Jadvalni tuzishga tayyormisiz?"}
            </div>
            <div className="dz-banner-text">
              {totalLessons > 0
                ? `${fmt(totalLessons)} ta dars joylashtirildi — batafsil tahlilni ko‘rib chiqing.`
                : "Ma’lumotlarni kiriting va avtomatik jadvalni bir bosishda yarating."}
            </div>
          </div>
        </div>
        <button type="button" className="dz-banner-btn" onClick={() => go(totalLessons > 0 ? "analytics" : "schedule")}>
          {totalLessons > 0 ? "Ko‘proq statistika ko‘rish" : "Jadval tuzish"} <Icon name="arrow" size={17} />
        </button>
      </div>
    </div>
  );
}
