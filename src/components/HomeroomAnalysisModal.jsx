import { useEffect, useMemo, useState } from "react";
import { applyActions } from "../utils/moveResolver";
import { HR, analyzeHomeroom, suggestFix, fixAllGaps, analysisReport } from "../utils/homeroomAnalysis";
import "../styles/homeroomAnalysis.css";

// =====================================================================
//  «🔍 Analiz» oynasi — FAQAT SUPER ADMIN
//
//  Tayyor jadvalni tekshiradi: sinf rahbari boshqa sinfga dars bergani
//  kirib ketganda uning o'z sinfida boshqa ustozning darsi turibdimi?
//  Turmasa — bolalar qarovsiz. Har bir shunday soat uchun tayyor yechim
//  taklif qilinadi va bir bosishda qo'llanadi.
//
//  Hisob — [homeroomAnalysis.js](../utils/homeroomAnalysis.js) da.
//  Oyna `ctx.schedule` ga tayanadi, ya'ni tuzatishdan keyin o'zi
//  yangilanadi.
// =====================================================================

const STATUS_LABEL = {
  [HR.HOME]: "Rahbar o'z sinfida",
  [HR.COVERED]: "Rahbar boshqa sinfda — o'rnini boshqa ustoz bosgan",
  [HR.OTHER]: "Boshqa ustozning darsi",
  [HR.GAP]: "QAROVSIZ — rahbar boshqa sinfda, katak bo'sh",
  [HR.WINDOW]: "Oyna — katak bo'sh, lekin rahbar bo'sh (o'zi qaraydi)",
  [HR.DONE]: "Dars yo'q (kun tugagan yoki boshlanmagan)",
  [HR.LUNCH]: "Obed",
  [HR.OFF]: "Dam kuni",
};

function cellTitle(day, cell) {
  const head = `${day}, ${cell.n || ""}-dars — ${STATUS_LABEL[cell.status] || ""}`;
  const parts = [head];
  (cell.lessons || []).forEach((l) => parts.push(`${l.subject}${l.teacher ? ` · ${l.teacher}` : ""}`));
  if (cell.away?.length && (cell.status === HR.GAP || cell.status === HR.COVERED)) {
    parts.push(`Rahbar: ${cell.away.join(", ")} da`);
  }
  return parts.join("\n");
}

function ScoreRing({ value, bad }) {
  const r = 30;
  const len = 2 * Math.PI * r;
  return (
    <svg className={`hra-ring${bad ? " is-bad" : ""}`} viewBox="0 0 76 76" width="76" height="76" aria-hidden="true">
      <circle className="hra-ring-track" cx="38" cy="38" r={r} />
      <circle
        className="hra-ring-bar" cx="38" cy="38" r={r}
        strokeDasharray={len} strokeDashoffset={len * (1 - Math.max(0, Math.min(100, value)) / 100)}
        transform="rotate(-90 38 38)"
      />
      <text x="38" y="43" textAnchor="middle">{value}%</text>
    </svg>
  );
}

export default function HomeroomAnalysisModal({
  ctx,              // { schedule, classes, subjects, teachers, rooms, timeslots, lunchGroups, classSubjects }
  schoolName = "",
  canEdit = false,
  onApply,          // (yangiJadval, xabar) => void
  onShowClass,      // (classId) => void — sinfni setkada ochish
  onClose,
  toast,
}) {
  const [filter, setFilter] = useState("all");     // all | bad | clean
  const [scope, setScope] = useState("all");       // all | primary | upper
  const [query, setQuery] = useState("");

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose?.(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const analysis = useMemo(() => analyzeHomeroom(ctx), [ctx]);

  // Har bir qarovsiz soat uchun tayyor yechim
  const fixes = useMemo(() => {
    const map = new Map();
    if (!canEdit) return map;
    analysis.rows.forEach((r) => {
      if (r.skipped) return;
      r.gaps.forEach((g) => {
        map.set(`${g.classId}|${g.day}|${g.tsId}`, suggestFix(ctx, g, analysis));
      });
    });
    return map;
  }, [analysis, ctx, canEdit]);

  const t = analysis.totals;
  const hasLessons = analysis.rows.some((r) => r.days.some((d) => d.cells.some((c) => c.lessons)));
  const fixable = [...fixes.values()].filter(Boolean).length;

  const scoped = analysis.rows.filter((r) => (
    scope === "all" || (scope === "primary" ? r.primary : !r.primary)
  ));
  const badCount = scoped.filter((r) => !r.skipped && r.gaps.length).length;
  const cleanCount = scoped.filter((r) => r.skipped || !r.gaps.length).length;
  const q = query.trim().toLowerCase();
  const visible = scoped
    .filter((r) => {
      const bad = !r.skipped && r.gaps.length > 0;
      if (filter === "bad" && !bad) return false;
      if (filter === "clean" && bad) return false;
      if (q && !`${r.className} ${r.teacherName}`.toLowerCase().includes(q)) return false;
      return true;
    })
    // Muammoli sinflar tepada
    .sort((a, b) => (b.skipped ? 0 : b.gaps.length) - (a.skipped ? 0 : a.gaps.length));

  function applyOne(gap) {
    const fix = fixes.get(`${gap.classId}|${gap.day}|${gap.tsId}`);
    if (!fix || !onApply) return;
    onApply(
      applyActions(ctx.schedule, fix.actions),
      `${gap.className}: ${fix.subject} ${gap.day}, ${gap.n}-darsga ko'chirildi — sinf endi qarovda ✓`,
    );
  }

  function applyAll() {
    if (!onApply) return;
    const res = fixAllGaps(ctx);
    if (!res.fixed) { toast?.("Avtomatik yechim topilmadi — darsni qo'lda ko'chiring.", "warning"); return; }
    onApply(
      res.schedule,
      res.left
        ? `${res.fixed} ta qarovsiz soat tuzatildi, ${res.left} tasi qo'lda hal qilinishi kerak.`
        : `${res.fixed} ta qarovsiz soat tuzatildi — hamma sinf qarovda ✓`,
    );
  }

  async function copyReport() {
    const text = analysisReport(analysis, schoolName);
    try {
      await navigator.clipboard.writeText(text);
      toast?.("Hisobot nusxalandi ✓", "success");
    } catch {
      toast?.("Nusxalab bo'lmadi — brauzer ruxsat bermadi.", "error");
    }
  }

  const verdict = !analysis.rows.length
    ? { cls: "is-info", icon: "ℹ️", title: "Sinf rahbarlari belgilanmagan", text: "Avval «Sinflar» bo'limida har bir sinfga rahbar tanlang — shundan keyin jadvalni tekshirish mumkin bo'ladi." }
    : !hasLessons
      ? { cls: "is-info", icon: "📭", title: "Jadval hali bo'sh", text: "Avval «⚡ Avtomatik jadval» bilan jadval tuzing, keyin analiz qiling." }
      : t.gaps > 0
        ? { cls: "is-bad", icon: "🚨", title: `${t.gaps} soat bolalar qarovsiz qolmoqda`, text: "Sinf rahbari boshqa sinfda dars berayotgan paytda o'z sinfining katagi bo'sh. O'sha soatga boshqa ustozning darsi qo'yilishi kerak." }
        : { cls: "is-good", icon: "✅", title: "Hamma sinf qarovda", text: t.out > 0 ? `Rahbarlar boshqa sinfga kirgan ${t.out} soatning hammasida o'z sinfida boshqa ustozning darsi turibdi.` : "Rahbarlar dars vaqtida o'z sinfini tashlab ketmayapti." };

  return (
    <div className="hra-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <div className="hra-modal" role="dialog" aria-modal="true" aria-label="Sinf rahbari analizi">
        <header className="hra-head">
          <div className="hra-head-icon" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="7" /><path d="m20 20-3.6-3.6" /><path d="M8.5 11.5l1.8 1.8 3.4-3.6" />
            </svg>
          </div>
          <div className="hra-head-text">
            <h2>Sinf rahbari analizi <span className="hra-badge">Super Admin</span></h2>
            <p>Rahbar boshqa sinfga kirib ketganda o'z sinfi qarovsiz qolmayaptimi — butun jadval bo'yicha tekshiruv.</p>
          </div>
          <button type="button" className="hra-close" onClick={onClose} aria-label="Yopish">✕</button>
        </header>

        <div className="hra-body">
          <div className={`hra-verdict ${verdict.cls}`}>
            <span className="hra-verdict-icon">{verdict.icon}</span>
            <div>
              <b>{verdict.title}</b>
              <span>{verdict.text}</span>
            </div>
            {analysis.rows.length > 0 && hasLessons && <ScoreRing value={t.score} bad={t.gaps > 0} />}
          </div>

          {analysis.rows.length > 0 && (
            <>
              <div className="hra-stats">
                <div className="hra-stat">
                  <span className="hra-stat-num">{t.classes}</span>
                  <span className="hra-stat-label">Tekshirilgan sinf</span>
                </div>
                <div className="hra-stat is-blue">
                  <span className="hra-stat-num">{t.out}</span>
                  <span className="hra-stat-label">Rahbar boshqa sinfda (soat)</span>
                </div>
                <div className="hra-stat is-green">
                  <span className="hra-stat-num">{t.covered}</span>
                  <span className="hra-stat-label">O'rni bosilgan</span>
                </div>
                <div className={`hra-stat ${t.gaps ? "is-red" : "is-green"}`}>
                  <span className="hra-stat-num">{t.gaps}</span>
                  <span className="hra-stat-label">Qarovsiz soat</span>
                </div>
                <div className="hra-stat is-amber">
                  <span className="hra-stat-num">{t.windows}</span>
                  <span className="hra-stat-label">Oyna (rahbar bo'sh)</span>
                </div>
              </div>

              <div className="hra-tools">
                <div className="hra-seg" role="tablist" aria-label="Holat bo'yicha">
                  <button type="button" className={filter === "all" ? "active" : ""} onClick={() => setFilter("all")}>
                    Hammasi <i>{scoped.length}</i>
                  </button>
                  <button type="button" className={filter === "bad" ? "active" : ""} onClick={() => setFilter("bad")}>
                    Muammoli <i className={badCount ? "is-red" : ""}>{badCount}</i>
                  </button>
                  <button type="button" className={filter === "clean" ? "active" : ""} onClick={() => setFilter("clean")}>
                    Toza <i>{cleanCount}</i>
                  </button>
                </div>
                <div className="hra-seg" role="tablist" aria-label="Sinflar bo'yicha">
                  <button type="button" className={scope === "all" ? "active" : ""} onClick={() => setScope("all")}>Barcha sinflar</button>
                  <button type="button" className={scope === "primary" ? "active" : ""} onClick={() => setScope("primary")}>1–4</button>
                  <button type="button" className={scope === "upper" ? "active" : ""} onClick={() => setScope("upper")}>5–11</button>
                </div>
                <label className="hra-search">
                  <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
                    <circle cx="11" cy="11" r="7" /><path d="m20 20-3.6-3.6" />
                  </svg>
                  <input
                    type="search" value={query} onChange={(e) => setQuery(e.target.value)}
                    placeholder="Sinf yoki ustoz…" aria-label="Sinf yoki ustoz bo'yicha qidirish"
                  />
                </label>
              </div>

              <div className="hra-legend">
                <span><i className="hra-dot s-home" /> rahbar o'zida</span>
                <span><i className="hra-dot s-covered" /> o'rni bosilgan</span>
                <span><i className="hra-dot s-gap" /> qarovsiz</span>
                <span><i className="hra-dot s-window" /> oyna</span>
                <span><i className="hra-dot s-other" /> boshqa ustoz</span>
                <span><i className="hra-dot s-done" /> dars yo'q</span>
              </div>

              {visible.length === 0 ? (
                <div className="hra-empty">
                  {filter === "bad" ? "Muammoli sinf yo'q 🎉" : "Bu filtr bo'yicha sinf topilmadi."}
                </div>
              ) : (
                <div className="hra-grid">
                  {visible.map((r) => {
                    const bad = !r.skipped && r.gaps.length > 0;
                    return (
                      <article key={r.classId} className={`hra-card${bad ? " is-bad" : ""}${r.skipped ? " is-skipped" : ""}`}>
                        <div className="hra-card-head">
                          <span className="hra-class">{r.className}</span>
                          <div className="hra-teacher">
                            <b title={r.teacherName}>{r.teacherName}</b>
                            <span>
                              sinf rahbari{r.auto ? " · avtomatik aniqlangan" : ""}
                            </span>
                          </div>
                          {r.skipped
                            ? <span className="hra-pill is-muted" title="«Sinflar» bo'limida bu sinf uchun nazorat qoidasi o'chirilgan">o'chirilgan</span>
                            : bad
                              ? <span className="hra-pill is-red">{r.gaps.length} qarovsiz</span>
                              : <span className="hra-pill is-green">✓ toza</span>}
                        </div>

                        <div className="hra-week" role="img" aria-label={`${r.className} haftalik manzarasi`}>
                          {r.days.map((d) => (
                            <div key={d.day} className={`hra-week-row${d.off ? " is-off" : ""}`}>
                              <span className="hra-week-day">{d.day.slice(0, 2)}</span>
                              {d.cells.map((c, i) => (
                                <span
                                  key={i}
                                  className={`hra-cell s-${c.status}`}
                                  title={cellTitle(d.day, { ...c, n: c.n || i + 1 })}
                                >
                                  {c.status === HR.GAP ? "!" : ""}
                                </span>
                              ))}
                            </div>
                          ))}
                        </div>

                        <div className="hra-card-meta">
                          <span>Tashqarida <b>{r.out}</b></span>
                          <span>Bosilgan <b>{r.covered}</b></span>
                          <span>Qarovsiz <b className={r.gaps.length && !r.skipped ? "is-red" : ""}>{r.gaps.length}</b></span>
                          {onShowClass && (
                            <button type="button" className="hra-link" onClick={() => onShowClass(r.classId)}>
                              Jadvalda ochish →
                            </button>
                          )}
                        </div>

                        {bad && (
                          <ul className="hra-gaps">
                            {r.gaps.map((g) => {
                              const fix = fixes.get(`${g.classId}|${g.day}|${g.tsId}`);
                              return (
                                <li key={`${g.day}|${g.tsId}`}>
                                  <div className="hra-gap-main">
                                    <b>{g.day} · {g.n}-dars</b>
                                    <span>rahbar {g.away.join(", ") || "boshqa sinf"} da dars bermoqda</span>
                                  </div>
                                  {fix ? (
                                    <div className="hra-fix">
                                      <span>
                                        💡 <b>{fix.subject}</b>{fix.teacher ? ` (${fix.teacher})` : ""} —{" "}
                                        {fix.sameDay ? `shu kunning ${fix.fromN}-darsidan` : `${fix.fromDay}, ${fix.fromN}-darsdan`} shu katakka ko'chirilsin
                                      </span>
                                      <button type="button" className="hra-btn hra-btn-fix" onClick={() => applyOne(g)}>Tuzatish</button>
                                    </div>
                                  ) : (
                                    <div className="hra-fix is-none">
                                      <span>
                                        {canEdit
                                          ? "Avtomatik yechim yo'q — bu katakka boshqa ustozning darsini qo'lda ko'chiring yoki ＋ orqali qo'shing."
                                          : "Bu katakka boshqa ustozning darsi qo'yilishi kerak."}
                                      </span>
                                    </div>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {analysis.noHead.length > 0 && (
            <div className="hra-note">
              <b>Rahbari belgilanmagan sinflar ({analysis.noHead.length}):</b>{" "}
              {analysis.noHead.map((c) => c.className).join(", ")}.
              {" "}Ular tekshirilmadi — «Sinflar» bo'limida rahbar tanlang.
            </div>
          )}
        </div>

        <footer className="hra-foot">
          <button type="button" className="hra-btn hra-btn-ghost" onClick={copyReport} disabled={!analysis.rows.length}>
            📋 Hisobotni nusxalash
          </button>
          <div className="hra-foot-right">
            {canEdit && t.gaps > 0 && (
              <button
                type="button" className="hra-btn hra-btn-primary" onClick={applyAll} disabled={!fixable}
                title={fixable ? "Yechimi topilgan barcha qarovsiz soatlarni ketma-ket tuzatadi" : "Avtomatik yechim topilmadi"}
              >
                ⚡ Hammasini tuzatish{fixable ? ` (${fixable})` : ""}
              </button>
            )}
            <button type="button" className="hra-btn hra-btn-ghost" onClick={onClose}>Yopish</button>
          </div>
        </footer>
      </div>
    </div>
  );
}
