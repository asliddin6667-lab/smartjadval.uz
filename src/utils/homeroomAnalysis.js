// ═══════════════════════════════════════════════════════════════════
//  SINF RAHBARI ANALIZI — TAYYOR JADVALNI TO'LIQ TEKSHIRISH
// ═══════════════════════════════════════════════════════════════════
//
//  Savol: sinf rahbari BOSHQA sinfga dars bergani kirib ketganda uning
//  o'z sinfida boshqa ustozning darsi turibdimi? Turmasa — bolalar
//  qarovsiz qoladi.
//
//  [homeroom.js](./homeroom.js) dagi `findSupervisionGaps()` faqat
//  buzilishlar ro'yxatini beradi va faqat 1–4 sinfni ko'radi. Bu fayl
//  esa «🔍 Analiz» oynasi uchun TO'LIQ manzarani yig'adi:
//
//    • har bir BOSHLANG'ICH sinf (1–4), har kun, har dars soati
//      (yuqori sinflarda qoida qo'llanmaydi — ular umuman ko'rilmaydi);
//    • katak holati: rahbar o'zida / o'rnini boshqa ustoz bosgan /
//      QAROVSIZ / oyna (rahbar bo'sh) / kun tugagan;
//    • har bir qarovsiz soat uchun TAYYOR YECHIM — shu sinfning qaysi
//      darsini o'sha katakka ko'chirsa muammo yopiladi.
//
//  Yechim qidirishda qoida [moveResolver.js](./moveResolver.js) dagi
//  `checkPlace()` — ya'ni qo'lda ko'chirish bilan AYNI tekshiruv
//  (ustoz/xona/sinf bandligi, dam kuni, smena, obed). Ustoz HECH QACHON
//  almashtirilmaydi — faqat mavjud dars boshqa soatga ko'chadi.
//
import { DAYS } from "./constants";
import { isTeachingSlot, classHasLunchAt, buildTimeBuckets } from "./scheduleCore";
import { homeroomIdOf, isPrimaryClass, gradeOf } from "./homeroom";
import {
  classIdsOf, teacherIdsOf, slotAllowsClass, sameCard, collectCardEntries,
  unitOf, checkPlace, applyActions, softWarnings,
} from "./moveResolver";

// Katak holatlari
export const HR = {
  HOME: "home",         // rahbar o'z sinfida dars beryapti
  COVERED: "covered",   // rahbar boshqa sinfda, bu sinfda boshqa ustoz bor ✓
  OTHER: "other",       // sinfda boshqa ustoz, rahbar bo'sh (oddiy holat)
  GAP: "gap",           // rahbar boshqa sinfda, sinf katagi BO'SH ✗
  WINDOW: "window",     // katak bo'sh, lekin rahbar bo'sh — o'zi qaraydi
  DONE: "done",         // sinfning kuni tugagan / hali boshlanmagan
  LUNCH: "lunch",       // obed
  OFF: "off",           // sinfning dam kuni
};

function sortedTeaching(timeslots = []) {
  return [...(timeslots || [])]
    .filter(isTeachingSlot)
    .sort((a, b) => Number(a.lessonNumber || 0) - Number(b.lessonNumber || 0));
}

/**
 * Butun jadval bo'yicha sinf rahbari analizi.
 *
 * Natija:
 *   rows[]  — har sinf uchun { classId, className, teacherId, teacherName,
 *             auto, primary, skipped, slots[], days[{day, off, cells[]}],
 *             gaps[], out, covered, windows, score }
 *   noHead[] — rahbari belgilanmagan sinflar
 *   totals  — { classes, out, covered, gaps, windows, clean, score }
 */
export function analyzeHomeroom(ctx = {}) {
  const {
    classes = [], classSubjects = {}, teachers = [], subjects = [],
    timeslots = [], lunchGroups = [], schedule = {},
  } = ctx;

  const teaching = sortedTeaching(timeslots);
  const bucketArr = buildTimeBuckets(teaching).bucketOf;
  const bucketOf = new Map(teaching.map((ts, i) => [ts.id, bucketArr[i]]));
  const tName = new Map((teachers || []).map((t) => [t.id, t.name]));
  const sName = new Map((subjects || []).map((s) => [s.id, s.name]));
  const cName = new Map((classes || []).map((c) => [c.id, c.name]));

  // kun → `${band}|${ustoz}` → Set(sinf): ustoz o'sha vaqtda qayerda
  const busyByDay = new Map();
  DAYS.forEach((day) => {
    const busy = new Map();
    teaching.forEach((ts) => {
      const b = bucketOf.get(ts.id);
      (schedule?.[day]?.[ts.id] || []).forEach((l) => {
        const cids = classIdsOf(l);
        teacherIdsOf(l).forEach((tid) => {
          const k = `${b}|${tid}`;
          let set = busy.get(k);
          if (!set) busy.set(k, (set = new Set()));
          cids.forEach((cid) => set.add(cid));
        });
      });
    });
    busyByDay.set(day, busy);
  });

  const rows = [];
  const noHead = [];

  [...classes]
    .sort((a, b) => gradeOf(a.name) - gradeOf(b.name) || String(a.name).localeCompare(String(b.name)))
    .forEach((cls) => {
      // Qoida faqat boshlang'ich sinflar uchun (1–4)
      if (!isPrimaryClass(cls)) return;
      const teacherId = homeroomIdOf(cls, classSubjects);
      if (!teacherId) { noHead.push({ classId: cls.id, className: cls.name }); return; }

      const slots = teaching.filter((ts) => slotAllowsClass(ts, cls.id));
      const offDays = new Set(Array.isArray(cls.offDays) ? cls.offDays : []);
      const row = {
        classId: cls.id,
        className: cls.name,
        teacherId,
        teacherName: tName.get(teacherId) || "—",
        auto: !String(cls.headTeacherId || "").trim(),
        // «Sinflar» bo'limida nazorat qoidasi shu sinf uchun o'chirilgan
        skipped: cls.superviseOff === true,
        slots: slots.map((ts, i) => ({ id: ts.id, n: i + 1, time: ts.startTime || "" })),
        days: [],
        gaps: [],
        out: 0, covered: 0, windows: 0, score: 100,
      };

      DAYS.forEach((day) => {
        if (offDays.has(day)) {
          row.days.push({ day, off: true, cells: slots.map(() => ({ status: HR.OFF })) });
          return;
        }
        const busy = busyByDay.get(day);
        const info = slots.map((ts) => {
          const lunch = classHasLunchAt(ts, cls.id, lunchGroups, day);
          const mine = (schedule?.[day]?.[ts.id] || []).filter((l) => classIdsOf(l).includes(cls.id));
          const where = busy.get(`${bucketOf.get(ts.id)}|${teacherId}`);
          const awayIn = where ? [...where].filter((cid) => cid !== cls.id) : [];
          const here = mine.some((l) => teacherIdsOf(l).includes(teacherId));
          return { ts, lunch, mine, awayIn, here };
        });
        let last = -1;
        info.forEach((c, i) => { if (!c.lunch && c.mine.length) last = i; });

        const cells = info.map((c, i) => {
          const base = { tsId: c.ts.id, n: i + 1 };
          if (c.lunch) return { ...base, status: HR.LUNCH };
          const away = c.awayIn.map((cid) => cName.get(cid) || "").filter(Boolean);
          if (c.mine.length) {
            const lessons = c.mine.map((l) => ({
              subject: sName.get(l.subjectId) || "Fan",
              teacher: teacherIdsOf(l).map((t) => tName.get(t) || "").filter(Boolean).join(", "),
            }));
            if (c.here) return { ...base, status: HR.HOME, lessons };
            if (c.awayIn.length) return { ...base, status: HR.COVERED, lessons, away };
            return { ...base, status: HR.OTHER, lessons };
          }
          if (last < 0 || i > last) return { ...base, status: HR.DONE, away };
          if (c.awayIn.length) return { ...base, status: HR.GAP, away };
          return { ...base, status: HR.WINDOW };
        });

        cells.forEach((cell) => {
          if (cell.status === HR.COVERED) { row.covered += 1; row.out += 1; }
          else if (cell.status === HR.WINDOW) row.windows += 1;
          else if (cell.status === HR.GAP) {
            row.out += 1;
            row.gaps.push({
              classId: cls.id, className: cls.name, teacherId, teacherName: row.teacherName,
              day, tsId: cell.tsId, n: cell.n, away: cell.away,
            });
          }
        });
        row.days.push({ day, off: false, cells });
      });

      row.score = row.out > 0 ? Math.round((row.covered / row.out) * 100) : 100;
      rows.push(row);
    });

  const active = rows.filter((r) => !r.skipped);
  const out = active.reduce((s, r) => s + r.out, 0);
  const covered = active.reduce((s, r) => s + r.covered, 0);
  const gaps = active.reduce((s, r) => s + r.gaps.length, 0);
  const windows = active.reduce((s, r) => s + r.windows, 0);
  return {
    rows,
    noHead,
    totals: {
      classes: active.length,
      out, covered, gaps, windows,
      clean: active.filter((r) => !r.gaps.length).length,
      score: out > 0 ? Math.round((covered / out) * 100) : 100,
    },
  };
}

/** Faol (o'chirilmagan) sinflardagi qarovsiz soatlar kalitlari */
function gapKeys(analysis) {
  const set = new Set();
  analysis.rows.forEach((r) => {
    if (r.skipped) return;
    r.gaps.forEach((g) => set.add(`${g.classId}|${g.day}|${g.tsId}`));
  });
  return set;
}

// Katakdagi sinf darslarini "karta"larga ajratadi (guruhlar bitta karta)
function cardsOf(cell = [], classId) {
  const cards = [];
  (cell || []).forEach((l) => {
    if (!l || !classIdsOf(l).includes(classId)) return;
    if (!cards.some((c) => sameCard(c, l))) cards.push(l);
  });
  return cards;
}

/**
 * Bitta qarovsiz soat uchun YECHIM: shu sinfning boshqa ustoz beradigan
 * qaysi darsini bo'sh katakka ko'chirsa muammo yopiladi?
 *
 * Shartlar:
 *   • dars qulflanmagan, blok (2/4 soatlik) bo'lagi emas — blok buzilmasin;
 *   • `checkPlace()` hech qanday to'siq ko'rsatmaydi;
 *   • ko'chirishdan keyin shu qarovsiz soat yo'qoladi va maktab bo'yicha
 *     YANGI qarovsiz soat paydo bo'lmaydi.
 *
 * Avval shu kunning keyingi darslari (oxirgisidan boshlab), keyin boshqa
 * kunlar sinaladi. Topilmasa `null`.
 */
export function suggestFix(ctx, gap, baseAnalysis = null) {
  const teaching = sortedTeaching(ctx.timeslots);
  const dstTs = teaching.find((ts) => ts.id === gap.tsId);
  if (!dstTs) return null;
  const before = gapKeys(baseAnalysis || analyzeHomeroom(ctx));
  const key = `${gap.classId}|${gap.day}|${gap.tsId}`;
  const slots = teaching.filter((ts) => slotAllowsClass(ts, gap.classId));
  const tName = new Map((ctx.teachers || []).map((t) => [t.id, t.name]));
  const sName = new Map((ctx.subjects || []).map((s) => [s.id, s.name]));

  const dayOrder = [gap.day, ...DAYS.filter((d) => d !== gap.day)];
  for (const day of dayOrder) {
    // Kun oxiridan boshlab: oxirgi darsni olish yangi oyna qoldirmaydi
    for (let i = slots.length - 1; i >= 0; i--) {
      const ts = slots[i];
      if (day === gap.day && ts.id === gap.tsId) continue;
      const cell = ctx.schedule?.[day]?.[ts.id] || [];
      for (const card of cardsOf(cell, gap.classId)) {
        const entries = collectCardEntries(cell, card);
        if (!entries.length) continue;
        if (entries.some((l) => l.locked || Number(l.blockSize || 1) > 1)) continue;
        const unit = unitOf(entries);
        if (unit.teacherIds.includes(gap.teacherId)) continue;   // rahbarning o'zi — yordam bermaydi
        if (checkPlace(ctx, unit, gap.day, dstTs, new Set(entries)).length) continue;
        // Boshqa kundan olinsa — yumshoq qoidalar ham buzilmasin (Algebra +
        // Geometriya bir kunda, fanning kunlik takrori va h.k.)
        if (day !== gap.day && softWarnings(ctx, unit, gap.day).length) continue;
        const actions = [{ entries, fromDay: day, fromSlotId: ts.id, toDay: gap.day, toSlotId: gap.tsId }];
        const after = gapKeys(analyzeHomeroom({ ...ctx, schedule: applyActions(ctx.schedule, actions) }));
        if (after.has(key)) continue;
        let fresh = false;
        after.forEach((k) => { if (!before.has(k)) fresh = true; });
        if (fresh) continue;
        return {
          actions,
          fromDay: day,
          fromN: i + 1,
          subject: sName.get(unit.subjectId) || "Fan",
          teacher: unit.teacherIds.map((t) => tName.get(t) || "").filter(Boolean).join(", "),
          sameDay: day === gap.day,
        };
      }
    }
  }
  return null;
}

/**
 * Barcha qarovsiz soatlarni ketma-ket tuzatadi. Har qadamdan keyin jadval
 * qayta tahlil qilinadi — bir yechim ikkinchisini buzmasin.
 * Natija: { schedule, fixed, left }
 */
export function fixAllGaps(ctx) {
  let schedule = ctx.schedule;
  let fixed = 0;
  const failed = new Set();
  for (let guard = 0; guard < 300; guard++) {
    const cur = { ...ctx, schedule };
    const analysis = analyzeHomeroom(cur);
    const todo = [];
    analysis.rows.forEach((r) => { if (!r.skipped) todo.push(...r.gaps); });
    const next = todo.find((g) => !failed.has(`${g.classId}|${g.day}|${g.tsId}`));
    if (!next) return { schedule, fixed, left: todo.length };
    const fix = suggestFix(cur, next, analysis);
    if (fix) {
      schedule = applyActions(schedule, fix.actions);
      fixed += 1;
      failed.clear();   // jadval o'zgardi — oldin yechilmaganlar endi yechilishi mumkin
    } else {
      failed.add(`${next.classId}|${next.day}|${next.tsId}`);
    }
  }
  const rest = analyzeHomeroom({ ...ctx, schedule });
  return { schedule, fixed, left: rest.totals.gaps };
}

/** Matnli hisobot (buferga nusxalash uchun) */
export function analysisReport(analysis, schoolName = "") {
  const t = analysis.totals;
  const lines = [
    `SINF RAHBARI ANALIZI (1–4 sinflar)${schoolName ? ` — ${schoolName}` : ""}`,
    `Tekshirilgan sinflar: ${t.classes} · Rahbar boshqa sinfda: ${t.out} soat · ` +
      `O'rni bosilgan: ${t.covered} · Qarovsiz: ${t.gaps} · Ko'rsatkich: ${t.score}%`,
    "",
  ];
  analysis.rows.forEach((r) => {
    if (r.skipped || !r.gaps.length) return;
    lines.push(`${r.className} — rahbar: ${r.teacherName} (${r.gaps.length} soat qarovsiz)`);
    r.gaps.forEach((g) => {
      lines.push(`   • ${g.day}, ${g.n}-dars — rahbar ${g.away.join(", ") || "boshqa sinf"} da`);
    });
  });
  if (!t.gaps) lines.push("Qarovsiz soat yo'q — hamma sinf nazoratda.");
  if (analysis.noHead.length) {
    lines.push("", `Rahbari belgilanmagan sinflar: ${analysis.noHead.map((c) => c.className).join(", ")}`);
  }
  return lines.join("\n");
}
