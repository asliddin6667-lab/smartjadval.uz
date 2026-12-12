import { useEffect, useMemo, useRef, useState } from "react";

// =====================================================================
//  QIDIRUVLI TANLASH — oddiy <select> o'rniga
//
//  Ro'yxat uzun bo'lganda (60+ ustoz) aylantirib topish qiyin. Bu yerda
//  maydonning O'ZIGA yoziladi (alohida qidiruv qatori yo'q): bosilsa
//  tanlangan nom xira bo'lib qoladi va ro'yxat yozilgan sari qisqaradi.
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
    inputRef.current?.blur();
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
      inputRef.current?.blur();
    }
  }

  return (
    <div className={`ssel${open ? " is-open" : ""}`} ref={rootRef}>
      {/* Maydonning O'ZI qidiruv qatori: yopiq holatda tanlangan nom turadi,
          bosilganda bo'shaydi (nom xira bo'lib qoladi) va shu yerga yoziladi. */}
      <div className="ssel-field" onMouseDown={(e) => {
        if (e.target.closest("button")) return;
        e.preventDefault();
        if (!open) openList();
        inputRef.current?.focus();
      }}>
        {icon && <span className="ssel-icon" aria-hidden="true">{icon}</span>}
        <input
          ref={inputRef}
          className="ssel-input"
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-label={ariaLabel || placeholder}
          autoComplete="off"
          spellCheck={false}
          value={open ? query : (current ? current.name : "")}
          placeholder={open ? (current ? current.name : searchPlaceholder) : placeholder}
          onFocus={() => { if (!open) openList(); }}
          onChange={(e) => { if (!open) setOpen(true); setQuery(e.target.value); setActive(0); }}
          onKeyDown={(e) => {
            if (!open && e.key !== "Tab" && e.key !== "Escape") openList();
            if (e.key === "Tab") { setOpen(false); return; }
            onKeyDown(e);
          }}
        />
        {open && query && (
          <button type="button" className="ssel-clear" aria-label="Tozalash" tabIndex={-1}
            onClick={() => { setQuery(""); setActive(0); inputRef.current?.focus(); }}>✕</button>
        )}
        <button type="button" className="ssel-caret-btn" tabIndex={-1}
          aria-label={open ? "Ro'yxatni yopish" : "Ro'yxatni ochish"}
          onClick={() => {
            if (open) { setOpen(false); inputRef.current?.blur(); }
            else { openList(); inputRef.current?.focus(); }
          }}>
          <span className="ssel-caret" aria-hidden="true" />
        </button>
      </div>

      {open && (
        <div className="ssel-pop">
          <div className="ssel-hint">
            {query
              ? <><b>{filtered.length}</b> ta topildi</>
              : <>✍️ {searchPlaceholder} <span>· jami {options.length} ta</span></>}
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
        </div>
      )}
    </div>
  );
}
