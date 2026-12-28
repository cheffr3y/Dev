"use client";

import { createPortal } from "react-dom";
import { useEffect, useId, useMemo, useRef, useState } from "react";

// One selectable row. `label` is the primary text; `meta` is muted secondary
// text shown to the right (e.g. "yields 12 each", "$2.50 / lb"); `keywords`
// adds extra searchable text that isn't displayed (e.g. a prod code).
export type ComboOption = {
  id: string;
  label: string;
  meta?: string;
  keywords?: string;
};

const LIMIT = 8;

// Generic typeahead combobox. Renders a search field + dropdown and writes the
// chosen option's id into a hidden input so a surrounding server-action <form>
// submits it like a normal field. `onSelect` lets a parent react to the choice
// (e.g. lock a unit to the recipe's family, or enable the submit button).
//
// This is the shared engine behind every "search recipes / ingredients" picker
// in the app — RecipePicker wraps it for recipes; item pickers use it directly.
export function ComboPicker({
  options,
  name,
  placeholder = "Search…",
  disabled = false,
  defaultId = "",
  valueId,
  onSelect,
  selectOnTab = false,
  ariaLabel,
  gridColumn,
  browse = false,
}: {
  options: ComboOption[];
  name: string;
  placeholder?: string;
  disabled?: boolean;
  defaultId?: string;
  valueId?: string;
  onSelect?: (option: ComboOption | null) => void;
  selectOnTab?: boolean;
  ariaLabel?: string;
  gridColumn?: string;
  /** For filters: opening lists every option, and typing only searches. The choice changes when an option is picked. */
  browse?: boolean;
}) {
  const listId = useId();
  const root = useRef<HTMLDivElement>(null);
  const [position,setPosition]=useState({left:0,top:0,width:240,maxHeight:256});
  const initial = options.find((o) => o.id === defaultId) ?? null;
  const [query, setQuery] = useState(initial?.label ?? "");
  const [selectedId, setSelectedId] = useState(initial?.id ?? "");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [typed, setTyped] = useState(false);
  const [observedId, setObservedId] = useState(valueId);
  if (valueId !== undefined && valueId !== observedId) {
    setObservedId(valueId);
    // A typed search already cleared the internal selection. Preserve its text.
    if (selectedId !== valueId) { setSelectedId(valueId); setQuery(options.find(option => option.id === valueId)?.label ?? ""); setOpen(false); }
  }
  useEffect(()=>{
    if(!open||!gridColumn)return;
    const place=()=>{
      const rect=root.current?.getBoundingClientRect();if(!rect)return;
      const width=Math.min(Math.max(240,rect.width),window.innerWidth-16);
      const below=window.innerHeight-rect.bottom-8,above=rect.top-8;
      const height=Math.min(256,Math.max(below,above));
      setPosition({left:Math.max(8,Math.min(rect.left,window.innerWidth-width-8)),top:below>=Math.min(180,height)?rect.bottom+4:Math.max(8,rect.top-height-4),width,maxHeight:height});
    };
    place();window.addEventListener("scroll",place,true);window.addEventListener("resize",place);


  return ()=>{window.removeEventListener("scroll",place,true);window.removeEventListener("resize",place);};
  },[open,gridColumn]);
  useEffect(() => { if (browse && open) document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" }); }, [browse, open, active, listId]);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const results = useMemo(() => {
    const tokens = (browse && !typed ? "" : query).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
    const matches = tokens.length
      ? options.filter(
          (o) => tokens.every(token => `${o.label} ${o.keywords ?? ""}`.toLowerCase().includes(token)),
        )
      : options;
    return browse ? matches : matches.slice(0, LIMIT);
  }, [query, options, browse, typed]);

  const select = (o: ComboOption) => {
    setSelectedId(o.id);
    setQuery(o.label);
    setTyped(false);
    setOpen(false);
    onSelect?.(o);
    // The next thing typed is a new search, not more of the chosen name.
    if (browse) requestAnimationFrame(() => { const field = root.current?.querySelector<HTMLInputElement>("[role=combobox]"); if (field && field === document.activeElement) field.select(); });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Tab" && !e.shiftKey && selectOnTab && open && !selectedId && results[active]) { select(results[active]); return; }
    if (gridColumn && e.altKey && ["ArrowUp","ArrowDown"].includes(e.key)) return;
    if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      setOpen(true);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => Math.min(a + 1, results.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => Math.max(a - 1, 0));
    } else if (e.key === "Enter" && open && results[active]) {
      e.preventDefault();
      select(results[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  };

    const menu = open && results.length > 0 ? (
        <ul id={listId} role="listbox"
          className={`${gridColumn?"fixed z-50":"absolute z-20 mt-1 w-full"} max-h-64 overflow-y-auto rounded-md border border-hairline bg-canvas py-1 shadow-lg`}
          style={gridColumn?position:undefined}
          onMouseDown={() => {
            if (blurTimer.current) clearTimeout(blurTimer.current);
          }}
        >
          {results.map((o, i) => (
            <li key={o.id} data-option-id={o.id} id={`${listId}-${i}`} role="option" aria-selected={i === active}>
              <button
                type="button" tabIndex={-1}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  select(o);
                }}
                className={
                  "flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left text-sm transition-colors " +
                  (i === active ? "bg-stone" : "hover:bg-cream")
                }
              >
                <span className="font-medium text-ink">{o.label}</span>
                {o.meta && <span className="shrink-0 text-xs text-zinc-500">{o.meta}</span>}
              </button>
            </li>
          ))}
        </ul>
  ) : null;
  return (
    <div ref={root} className="relative">
      <input type="hidden" name={name} value={selectedId} />
      <div
        className={
          "flex items-center gap-2 min-h-11 rounded-lg border border-field-line bg-canvas print:min-h-0 print:rounded-sm print:border-zinc-300 px-3 focus-within:border-form-focus focus-within:ring-1 focus-within:ring-form-focus " +
          (disabled ? "opacity-50" : "")
        }
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" className="h-4 w-4 shrink-0 text-zinc-400">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" strokeLinecap="round" />
        </svg>
        <input
          data-grid-cell={gridColumn ? true : undefined} data-grid-column={gridColumn}
          role="combobox" aria-label={ariaLabel ?? placeholder} aria-expanded={open} aria-controls={listId} aria-autocomplete="list" aria-activedescendant={open && results[active] ? `${listId}-${active}` : undefined}
          value={query}
          disabled={disabled}
          onChange={(e) => {
            setQuery(e.target.value);
            setTyped(true);
            if (!browse) {
              if (selectedId) onSelect?.(null);
              setSelectedId("");
            }
            setActive(0);
            setOpen(true);
          }}
          onFocus={(e) => {
            e.currentTarget.select();
            if (browse) setActive(Math.max(0, options.findIndex((o) => o.id === selectedId)));
            setOpen(true);
          }}
          onClick={browse ? () => setOpen(true) : undefined}
          onBlur={() => {
            blurTimer.current = setTimeout(() => {
              setOpen(false);
              if (browse) { setTyped(false); setQuery(options.find((o) => o.id === selectedId)?.label ?? ""); }
            }, 120);
          }}
          onKeyDown={onKeyDown}
          placeholder={placeholder}
          className="w-full bg-transparent py-2 text-sm text-ink placeholder:text-zinc-500 focus:outline-none disabled:cursor-not-allowed"
          autoComplete="off"
        />
      </div>

      {gridColumn && menu ? createPortal(menu,document.body) : menu}
    </div>
  );
}
