import { useEffect, useMemo, useRef, useState } from "react";

// =====================================================================
//  QIDIRUVLI TANLASH — oddiy <select> o'rniga
//
//  Ro'yxat uzun bo'lganda (60+ ustoz) aylantirib topish qiyin. Bu yerda
//  maydon bosilsa ro'yxat ochiladi va DARHOL yozib izlash mumkin.
//
//  Klaviatura: ↑ ↓ — yurish, Enter — tanlash, Esc — yopish.
//  Qidiruv katta-kichik harfga va apostrof shakliga (o' / oʻ / o‘ / o`)
//  qaramaydi; bir nechta so'z yozilsa hammasi mos kelishi kerak
//  («ali nod» → «Aliyeva Nodira»).
//
//  Uslublar — src/styles/scheduleGrid.css dagi `.ssel*`.
// =====================================================================

function norm(text = "") {
  return String(text)
    .toLowerCase()
    .replace(/[ʻʼ’‘`´']/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export default function SearchSelect({
  options = [],            // [{ id, name }]
  value = "",
  onChange,                // (id) => void
  icon = "",
  placeholder = "Tanlang",
  searchPlaceholder = "Yozib izlang…",
  emptyText = "Hech narsa topilmadi",
  ariaLabel = "",
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const rootRef = useRef(null);
  const inputRef = useRef(null);
  const listRef = useRef(null);

  const current = options.find((o) => o.id === value) || null;

  const filtered = useMemo(() => {
    const words = norm(query).split(" ").filter(Boolean);
    if (!words.length) return options;
    return options.filter((o) => {
      const name = norm(o.name);
      return words.every((w) => name.includes(w));
    });
  }, [options, query]);

  // Tashqariga bosilsa — yopiladi
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (rootRef.current && !rootRef.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
    };
  }, [open]);

  // Ochilganda qidiruv maydoniga fokus
  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  // Faol qator ko'rinib tursin
  useEffect(() => {
    if (!open) return;
    listRef.current?.querySelector(".ssel-opt.is-active")?.scrollIntoView({ block: "nearest" });
  }, [open, active, filtered]);

  function openList() {
    setQuery("");
    setActive(Math.max(0, options.findIndex((o) => o.id === value)));
    setOpen(true);
  }

  function pick(opt) {
    if (!opt) return;
    onChange?.(opt.id);
    setOpen(false);
  }

  function onKeyDown(e) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(filtered.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(filtered[active] || filtered[0]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    }
  }

  return (
    <div className={`ssel${open ? " is-open" : ""}`} ref={rootRef}>
      <button
        type="button"
        className="ssel-trigger"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel || placeholder}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); openList(); }
        }}
      >
        {icon && <span className="ssel-icon" aria-hidden="true">{icon}</span>}
        <span className={`ssel-value${current ? "" : " is-placeholder"}`}>{current ? current.name : placeholder}</span>
        <span className="ssel-caret" aria-hidden="true" />
      </button>

      {open && (
        <div className="ssel-pop">
          <div className="ssel-search">
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" /><path d="m20 20-3.6-3.6" />
            </svg>
            <input
              ref={inputRef}
              type="text"
              value={query}
              placeholder={searchPlaceholder}
              aria-label={searchPlaceholder}
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => { setQuery(e.target.value); setActive(0); }}
              onKeyDown={onKeyDown}
            />
            {query && (
              <button type="button" className="ssel-clear" aria-label="Tozalash"
                onClick={() => { setQuery(""); setActive(0); inputRef.current?.focus(); }}>✕</button>
            )}
          </div>
          <div className="ssel-list" role="listbox" ref={listRef}>
            {filtered.length === 0 ? (
              <div className="ssel-empty">{emptyText}</div>
            ) : filtered.map((o, i) => (
              <div
                key={o.id}
                role="option"
                aria-selected={o.id === value}
                className={`ssel-opt${i === active ? " is-active" : ""}${o.id === value ? " is-selected" : ""}`}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(o)}
              >
                <span>{o.name}</span>
                {o.id === value && <span className="ssel-check" aria-hidden="true">✓</span>}
              </div>
            ))}
          </div>
          <div className="ssel-foot">
            {query ? `${filtered.length} ta topildi` : `Jami ${options.length} ta`} · ↑↓ Enter
          </div>
        </div>
      )}
    </div>
  );
}
