"use client";

// ─── Shared rich-text formatting for report narrative fields ───
// ONE component reused by every inspection module (Piping / Vessel / Tank ×
// UT Thickness / Weld Scan / DPT / MPT). Structured fields (dates, numbers,
// dropdowns, IDs, measurements) intentionally stay plain.
//
// STORAGE MODEL (backward compatible, no schema change):
//   Rich values are stored in the SAME text columns as
//   "RT1:" + JSON { segs: [{ t, b, i, u, c, h }] } — an ordered list of
//   text runs with bold/italic/underline flags, text colour (c) and
//   highlight background (h). Plain-text values (all existing reports)
//   never carry the "RT1:" prefix and are handled exactly as before, so
//   nothing about old data changes.
//
// SAFETY: no HTML is ever stored or injected. The editor DOM is built ONLY
// from parsed runs, and serialization walks the DOM through a strict
// whitelist (b/i/u/span-with-style/br) extracting text + style flags only.
// Scripts, event handlers and unknown markup cannot survive a round trip.

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  Baseline,
  Bold,
  ChevronDown,
  Eraser,
  Highlighter,
  Italic,
  List,
  ListOrdered,
  Redo2,
  Underline,
  Undo2,
} from "lucide-react";

// ─── Storage helpers ──────────────────────────────────────────────────

export interface RichSeg {
  t: string;
  b?: boolean;
  i?: boolean;
  u?: boolean;
  c?: string;
  h?: string;
  // ── Paragraph-level metadata (ADDITIVE — only emitted by editors created
  //    for the Tank RLA certification body via `emitParagraphMeta`; every
  //    pre-existing editor/report stores only the run fields above and the
  //    PDF/Word renderers treat them exactly as before). ──
  /** Paragraph alignment: true = justified, false = explicitly left,
      "center" / "right" = those alignments. Absent = inherit the
      call-site default. */
  j?: boolean | "center" | "right";
  /** Paragraph list marker: "ul" = bulleted, "ol" = numbered (decimal). */
  lb?: "ul" | "ol";
}

/** Document-level spacing metadata for a rich value — line spacing and
    paragraph spacing (multipliers/line counts). Stored in the SAME JSON
    envelope as the segments ({ segs, meta }) and only present when the
    editor that wrote the value supports the spacing controls. */
export interface RichMeta {
  /** Line spacing multiplier (1 = normal). */
  lh?: number;
  /** Paragraph spacing in line-heights added AFTER each paragraph. */
  sp?: number;
}

const RT_PREFIX = "RT1:";
const MAX_SEG_TEXT = 20000;
const MAX_SEGS = 4000;

function normSegs(raw: unknown): RichSeg[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_SEGS) return null;
  const segs: RichSeg[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") return null;
    const o = r as Record<string, unknown>;
    const t = typeof o.t === "string" ? o.t.slice(0, MAX_SEG_TEXT) : "";
    if (!t) continue;
    const seg: RichSeg = { t };
    if (o.b === true) seg.b = true;
    if (o.i === true) seg.i = true;
    if (o.u === true) seg.u = true;
    if (typeof o.c === "string" && /^#[0-9a-fA-F]{3,8}$/.test(o.c)) seg.c = o.c;
    if (typeof o.h === "string" && /^#[0-9a-fA-F]{3,8}$/.test(o.h)) seg.h = o.h;
    // Paragraph metadata (additive fields — accepted so a stored value
    // round-trips through the editor without losing its alignment/lists).
    if (o.j === true) seg.j = true;
    else if (o.j === false) seg.j = false;
    else if (o.j === "center" || o.j === "right") seg.j = o.j;
    if (o.lb === "ul" || o.lb === "ol") seg.lb = o.lb;
    segs.push(seg);
  }
  return segs.length ? segs : null;
}

/** Parse a stored value into runs — null when the value is plain text. */
export function parseRich(value: string | null | undefined): RichSeg[] | null {
  if (!value || !value.startsWith(RT_PREFIX)) return null;
  try {
    const parsed = JSON.parse(value.slice(RT_PREFIX.length)) as { segs?: unknown };
    return normSegs(parsed?.segs);
  } catch {
    return null;
  }
}

/** Parse the document-level spacing metadata of a stored rich value. */
export function parseRichMeta(value: string | null | undefined): RichMeta {
  if (!value || !value.startsWith(RT_PREFIX)) return {};
  try {
    const parsed = JSON.parse(value.slice(RT_PREFIX.length)) as { meta?: Record<string, unknown> };
    const m = (parsed?.meta ?? {}) as Record<string, unknown>;
    const meta: RichMeta = {};
    if (typeof m.lh === "number" && Number.isFinite(m.lh) && m.lh >= 1 && m.lh <= 2) meta.lh = m.lh;
    if (typeof m.sp === "number" && Number.isFinite(m.sp) && m.sp >= 0 && m.sp <= 2) meta.sp = m.sp;
    return meta;
  } catch {
    return {};
  }
}

/** True when any segment of a parsed value carries paragraph metadata —
    the editor then rebuilds the DOM with real paragraphs/lists instead of
    the flat <br> rendering. */
function segsHaveParagraphMeta(segs: RichSeg[]): boolean {
  return segs.some((s) => s.j !== undefined || s.lb !== undefined);
}

/** Serialize runs into the stored "RT1:" representation. `meta` (spacing)
    is appended only when non-empty — plain values stay byte-identical. */
export function serializeRich(segs: RichSeg[], meta?: RichMeta): string {
  const payload: { segs: RichSeg[]; meta?: RichMeta } = { segs };
  const hasMeta = meta && (meta.lh !== undefined || meta.sp !== undefined);
  if (hasMeta) payload.meta = meta;
  return `${RT_PREFIX}${JSON.stringify(payload)}`;
}

/** Plain text of a stored value (rich → concatenated runs; plain → as-is). */
export function richPlainOf(value: string | null | undefined): string {
  const segs = parseRich(value);
  if (segs) return segs.map((s) => s.t).join("");
  return value ?? "";
}

// ─── Palettes ─────────────────────────────────────────────────────────

export interface PaletteItem {
  name: string;
  value: string;
}

export const TEXT_COLOURS: PaletteItem[] = [
  { name: "Black", value: "#000000" },
  { name: "Dark Grey", value: "#374151" },
  { name: "Grey", value: "#6B7280" },
  { name: "Red", value: "#DC2626" },
  { name: "Dark Red", value: "#991B1B" },
  { name: "Green", value: "#16A34A" },
  { name: "Dark Green", value: "#166534" },
  { name: "Blue", value: "#2563EB" },
  { name: "Dark Blue", value: "#1E40AF" },
  { name: "Orange", value: "#EA580C" },
  { name: "Yellow", value: "#EAB308" },
  { name: "Purple", value: "#9333EA" },
  { name: "Brown", value: "#92400E" },
];

export const HIGHLIGHT_COLOURS: PaletteItem[] = [
  { name: "Yellow", value: "#FEF08A" },
  { name: "Green", value: "#BBF7D0" },
  { name: "Red", value: "#FECACA" },
  { name: "Blue", value: "#BFDBFE" },
  { name: "Orange", value: "#FED7AA" },
  { name: "Pink", value: "#FBCFE8" },
  { name: "Purple", value: "#DDD6FE" },
  { name: "Grey", value: "#E5E5E5" },
];

const TRANSPARENT_BG = new Set(["transparent", "rgba(0, 0, 0, 0)"]);

// ─── DOM ↔ runs (strict whitelist) ────────────────────────────────────

interface WalkStyle {
  b?: boolean;
  i?: boolean;
  u?: boolean;
  c?: string;
  h?: string;
}

/**
 * Normalize any CSS colour (named / #hex / rgb() / rgba()) to "#rrggbb"
 * so the stored representation — and the PDF renderer — always see hex.
 * Unrecognized colours are dropped (the run simply stays unstyled).
 */
function toHex(colour: string): string | null {
  const c = colour.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(c)) return c;
  const m3 = c.match(/^#([0-9a-f]{3})$/);
  if (m3) return `#${m3[1][0]}${m3[1][0]}${m3[1][1]}${m3[1][1]}${m3[1][2]}${m3[1][2]}`;
  const rgb = c.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*[\d.]+)?\)$/);
  if (rgb) {
    const [, r, g, b] = rgb;
    return `#${Number(r).toString(16).padStart(2, "0")}${Number(g).toString(16).padStart(2, "0")}${Number(b).toString(16).padStart(2, "0")}`;
  }
  return null;
}

function styleDelta(el: HTMLElement, cur: WalkStyle): WalkStyle {
  const next: WalkStyle = { ...cur };
  const tag = el.tagName.toLowerCase();
  if (tag === "b" || tag === "strong") next.b = true;
  if (tag === "i" || tag === "em") next.i = true;
  if (tag === "u") next.u = true;
  if (tag === "span" || tag === "font") {
    const st = el.style;
    if (st.color) {
      const hex = toHex(st.color);
      if (hex) next.c = hex;
    }
    if (st.backgroundColor) {
      const hex = toHex(st.backgroundColor);
      if (hex) next.h = hex;
    }
    if (st.fontWeight === "bold" || st.fontWeight === "700" || st.fontWeight === "800" || st.fontWeight === "900") next.b = true;
    if (st.fontStyle === "italic") next.i = true;
    // execCommand writes text-decoration-line (longhand); the shorthand is
    // only set when our own editor HTML round-trips — check both.
    const deco = `${st.textDecoration || ""} ${st.textDecorationLine || ""}`;
    if (deco.includes("underline")) next.u = true;
    const fc = el.getAttribute("color");
    if (fc) {
      const hex = toHex(fc);
      if (hex) next.c = hex;
    }
  }
  return next;
}

function domToSegsFrom(node: Node, style: WalkStyle, out: RichSeg[], isRoot: boolean, depth: number): void {
  if (depth > 40 || out.length > MAX_SEGS) return;
  if (node.nodeType === Node.TEXT_NODE) {
    const raw = (node.textContent ?? "").replace(/\u00a0/g, " ");
    if (raw) out.push({ t: raw, ...style });
    return;
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return;
  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();
  if (tag === "br") {
    out.push({ t: "\n", ...style });
    return;
  }
  // Block boundaries → a line break before each block except the first.
  if (!isRoot && (tag === "div" || tag === "p")) out.push({ t: "\n", ...style });
  const childStyle = tag === "script" || tag === "style" ? style : styleDelta(el, style);
  if (tag === "script" || tag === "style") return; // never read hidden markup
  for (const child of Array.from(el.childNodes)) {
    domToSegsFrom(child, childStyle, out, false, depth + 1);
  }
}

/** Serialize the editor DOM into runs (strict whitelist — sanitized). */
export function domToRichSegs(root: HTMLElement): RichSeg[] {
  const out: RichSeg[] = [];
  for (const child of Array.from(root.childNodes)) {
    domToSegsFrom(child, {}, out, true, 0);
  }
  // Merge adjacent runs with identical formatting; drop leading/trailing
  // blank line runs produced by block boundaries.
  const merged: RichSeg[] = [];
  const sameStyle = (a: RichSeg, b: RichSeg) =>
    !!a.b === !!b.b && !!a.i === !!b.i && !!a.u === !!b.u && a.c === b.c && a.h === b.h;
  for (const seg of out) {
    const prev = merged[merged.length - 1];
    if (prev && sameStyle(prev, seg)) prev.t += seg.t;
    else merged.push({ ...seg });
  }
  return merged.filter((s) => s.t.length > 0);
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

// ─── Paragraph-aware serialization (emitParagraphMeta editors) ─────────
// The Tank RLA certification editor needs per-paragraph alignment and
// list markers stored with the text. This walk mirrors domToRichSegs but
// (a) treats every top-level block (div / p / li) as ONE paragraph, (b)
// attaches the block's text-align to the paragraph's first run as `j` and
// (c) marks list items with `lb`. Paragraph boundaries are separate "\n"
// runs that never merge with styled runs, so the metadata can never leak
// onto the previous paragraph.

interface ParaMeta {
  j?: boolean | "center" | "right";
  lb?: "ul" | "ol";
}

function paraMetaOf(block: HTMLElement): ParaMeta {
  const meta: ParaMeta = {};
  // List item? → ul / ol by the parent list element.
  const li = block.closest("li");
  if (li && li.parentElement) {
    meta.lb = li.parentElement.tagName.toLowerCase() === "ol" ? "ol" : "ul";
  }
  // Alignment — explicit styles only ("start"/"auto" inherit the section
  // default and stay unmarked so unstyled paragraphs round-trip cleanly).
  const target = (li as HTMLElement | null) ?? block;
  const ta = (target.style?.textAlign || "").toLowerCase();
  if (ta === "justify") meta.j = true;
  else if (ta === "center") meta.j = "center";
  else if (ta === "right") meta.j = "right";
  else if (ta === "left") meta.j = false;
  return meta;
}

/** Serialize the editor DOM into runs WITH paragraph metadata attached to
    each paragraph's first run. Mirrors domToRichSegs' whitelist walk. */
export function domToRichSegsWithMeta(root: HTMLElement): RichSeg[] {
  const blocks: HTMLElement[] = [];
  for (const child of Array.from(root.children)) {
    const tag = child.tagName.toLowerCase();
    if (tag === "ul" || tag === "ol") {
      for (const li of Array.from(child.children)) {
        if (li.tagName.toLowerCase() === "li") blocks.push(li as HTMLElement);
      }
    } else if (tag === "div" || tag === "p") {
      blocks.push(child as HTMLElement);
    } else {
      blocks.push(child as HTMLElement);
    }
  }
  if (!blocks.length) return domToRichSegs(root);

  const out: RichSeg[] = [];
  const sameStyle = (a: RichSeg, b: RichSeg) =>
    !!a.b === !!b.b && !!a.i === !!b.i && !!a.u === !!b.u && a.c === b.c && a.h === b.h;
  blocks.forEach((block, bi) => {
    if (bi > 0) out.push({ t: "\n" });
    const meta = paraMetaOf(block);
    const inner: RichSeg[] = [];
    domToSegsFrom(block, {}, inner, true, 0);
    const merged: RichSeg[] = [];
    for (const seg of inner) {
      const prev = merged[merged.length - 1];
      if (prev && sameStyle(prev, seg)) prev.t += seg.t;
      else merged.push({ ...seg });
    }
    const first = merged.findIndex((s) => s.t !== "\n");
    merged.forEach((seg, si) => {
      const s = { ...seg };
      if (si === first) {
        if (meta.j !== undefined) s.j = meta.j;
        if (meta.lb) s.lb = meta.lb;
      }
      if (s.t.length > 0) out.push(s);
    });
  });
  return out.filter((s) => s.t.length > 0);
}

/** Build safe inner HTML for the editor from parsed runs WITH paragraph
    metadata — real block elements (divs with text-align, ul/ol lists) so
    reopening a formatted value shows the true paragraph structure. */
export function segsToEditorHtmlWithMeta(segs: RichSeg[]): string {
  // Split into paragraphs at "\n" runs; resolve each paragraph's j/lb from
  // its first run (the same rule the PDF renderer applies).
  const paras: Array<{ segs: RichSeg[]; j?: boolean | "center" | "right"; lb?: "ul" | "ol" }> = [];
  let cur: { segs: RichSeg[]; j?: boolean | "center" | "right"; lb?: "ul" | "ol" } | null = null;
  for (const seg of segs) {
    const parts = seg.t.split("\n");
    parts.forEach((part, pi) => {
      if (pi > 0) cur = null;
      if (part === "" && pi > 0) return; // paragraph boundary — next part starts a new paragraph
      if (!cur) {
        cur = { segs: [], j: seg.j, lb: seg.lb };
        paras.push(cur);
      } else {
        if (cur.j === undefined && seg.j !== undefined) cur.j = seg.j;
        if (!cur.lb && seg.lb) cur.lb = seg.lb;
      }
      if (part) cur.segs.push({ ...seg, t: part });
    });
  }
  const runHtml = (s: RichSeg): string => {
    const styles: string[] = [];
    if (s.b) styles.push("font-weight: 700");
    if (s.i) styles.push("font-style: italic");
    if (s.u) styles.push("text-decoration: underline");
    if (s.c) styles.push(`color: ${s.c}`);
    if (s.h) styles.push(`background-color: ${s.h}`);
    const body = escapeHtml(s.t);
    return styles.length ? `<span style="${styles.join("; ")}">${body}</span>` : body;
  };
  const paraHtml = (p: { segs: RichSeg[]; j?: boolean | "center" | "right"; lb?: "ul" | "ol" }): string => {
    const body = p.segs.map(runHtml).join("") || "<br>";
    const align = p.j === true ? "justify" : p.j === false ? "left" : p.j === "center" ? "center" : p.j === "right" ? "right" : "";
    const style = align ? ` style="text-align: ${align}"` : "";
    if (p.lb) {
      // List items are wrapped by the caller into ul/ol groups.
      return `<li${style}>${body}</li>`;
    }
    return `<div${style}>${body}</div>`;
  };
  // Group consecutive list paragraphs into proper <ul>/<ol> containers.
  let html = "";
  let listTag: "ul" | "ol" | null = null;
  for (const p of paras) {
    if (p.lb) {
      const tag = p.lb === "ol" ? "ol" : "ul";
      if (listTag !== tag) {
        if (listTag) html += `</${listTag}>`;
        html += `<${tag}>`;
        listTag = tag;
      }
      html += paraHtml(p);
    } else {
      if (listTag) {
        html += `</${listTag}>`;
        listTag = null;
      }
      html += paraHtml(p);
    }
  }
  if (listTag) html += `</${listTag}>`;
  return html || "<br>";
}

/** Build safe inner HTML for the editor from parsed runs. */
export function segsToEditorHtml(segs: RichSeg[]): string {
  let html = "";
  for (const seg of segs) {
    const styles: string[] = [];
    if (seg.b) styles.push("font-weight: 700");
    if (seg.i) styles.push("font-style: italic");
    if (seg.u) styles.push("text-decoration: underline");
    if (seg.c) styles.push(`color: ${seg.c}`);
    if (seg.h) styles.push(`background-color: ${seg.h}`);
    const body = escapeHtml(seg.t).replace(/\n/g, "<br>");
    html += styles.length ? `<span style="${styles.join("; ")}">${body}</span>` : body;
  }
  return html;
}

// ─── Floating formatting toolbar ──────────────────────────────────────

type PaletteKind = "text" | "highlight" | null;

function ToolbarButton({
  onMouseDown,
  title,
  active,
  children,
  accent,
}: {
  onMouseDown: (e: React.MouseEvent) => void;
  title: string;
  active?: boolean;
  children: React.ReactNode;
  accent?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onMouseDown={onMouseDown}
      className={`relative flex h-7 min-w-7 items-center justify-center rounded px-1.5 text-zinc-700 hover:bg-zinc-100 ${
        active ? "bg-zinc-100" : ""
      }`}
    >
      {children}
      {accent ? (
        <span
          aria-hidden
          className="absolute bottom-0.5 left-1/2 h-[3px] w-4 -translate-x-1/2 rounded-full"
          style={{ backgroundColor: accent }}
        />
      ) : null}
    </button>
  );
}

// ─── RichTextArea ─────────────────────────────────────────────────────

export interface RichTextAreaProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  rows?: number;
  className?: string;
  id?: string;
  /** Optional classes for the EDITABLE AREA itself (the contentEditable
      div). When set it replaces the default transparent background — used
      e.g. to give a field a pale-yellow editing background so users can
      see the box is editable. Form-only affordance: nothing of this
      styling reaches the stored value or the final documents. */
  editorClassName?: string;
  /** Narrative report fields default to justified text (client layout);
      the alignment buttons can still override per paragraph. */
  defaultJustify?: boolean;
  /** Show the align left / center / right buttons in the toolbar. */
  showAlignButtons?: boolean;
  // ── ADDITIVE document-editor capabilities (Tank RLA certification body) ──
  // Every prop below defaults to false/off, so every existing usage of
  // RichTextArea renders and stores values EXACTLY as before.
  /** Always-visible toolbar above the editor (document-editor style) with
      the full formatting set — the floating selection toolbar is disabled
      while this is on. */
  fixedToolbar?: boolean;
  /** Show the align-RIGHT button (fixed toolbar). */
  showAlignRight?: boolean;
  /** Show bulleted / numbered list buttons (fixed toolbar). */
  showListButtons?: boolean;
  /** Show line-spacing and paragraph-spacing controls (fixed toolbar). */
  showSpacingControls?: boolean;
  /** Show the "Add Paragraph" button (fixed toolbar). */
  showAddParagraph?: boolean;
  /** Store per-paragraph alignment (j) and list markers (lb) plus the
      document-level spacing meta in the serialized value. */
  emitParagraphMeta?: boolean;
}

export function RichTextArea({
  value,
  onChange,
  placeholder,
  rows = 3,
  className,
  id,
  editorClassName,
  defaultJustify = false,
  showAlignButtons = false,
  fixedToolbar = false,
  showAlignRight = false,
  showListButtons = false,
  showSpacingControls = false,
  showAddParagraph = false,
  emitParagraphMeta = false,
}: RichTextAreaProps) {
  const editorRef = useRef<HTMLDivElement | null>(null);
  const lastEmitted = useRef<string>("");
  const [toolbarPos, setToolbarPos] = useState<{ x: number; y: number } | null>(null);
  const [palette, setPalette] = useState<PaletteKind>(null);
  const [lastTextColour, setLastTextColour] = useState<string>("#DC2626");
  const [lastHighlight, setLastHighlight] = useState<string>("#FEF08A");
  // ── Document spacing (fixedToolbar editors only) — initialised from the
  //    stored meta and re-emitted with every change so spacing round-trips. ──
  const initialMeta = useMemo(() => (emitParagraphMeta ? parseRichMeta(value) : {}), []);
  const [lineSpacing, setLineSpacing] = useState<number>(initialMeta.lh ?? 1);
  const [paraSpacing, setParaSpacing] = useState<number>(initialMeta.sp ?? 0);
  const spacingRef = useRef<{ lh: number; sp: number }>({ lh: initialMeta.lh ?? 1, sp: initialMeta.sp ?? 0 });
  const scopeId = useMemo(() => `rtsp${Math.random().toString(36).slice(2, 10)}`, []);
  // Derived from the prop — no effect-state mirroring (keeps renders calm);
  // typing flows through onChange → parent state → prop, so this tracks.
  const isEmpty = richPlainOf(value ?? "").trim() === "";

  // External value → editor DOM. Only rewrite when the incoming value is
  // not what this editor last emitted (keeps the caret stable while typing).
  useEffect(() => {
    const el = editorRef.current;
    if (!el) return;
    const incoming = value ?? "";
    if (incoming !== lastEmitted.current) {
      const segs = parseRich(incoming);
      if (segs && emitParagraphMeta && segsHaveParagraphMeta(segs)) {
        el.innerHTML = segsToEditorHtmlWithMeta(segs);
      } else {
        el.innerHTML = segs ? segsToEditorHtml(segs) : escapeHtml(incoming).replace(/\n/g, "<br>");
      }
      lastEmitted.current = incoming;
      // Spacing may have changed externally (recovery snapshot, another tab).
      if (emitParagraphMeta) {
        const m = parseRichMeta(incoming);
        setLineSpacing(m.lh ?? 1);
        setParaSpacing(m.sp ?? 0);
        spacingRef.current = { lh: m.lh ?? 1, sp: m.sp ?? 0 };
      }
    }
  }, [value, emitParagraphMeta]);


  const emitChange = useCallback(() => {
    const el = editorRef.current;
    if (!el) return;
    const segs = emitParagraphMeta ? domToRichSegsWithMeta(el) : domToRichSegs(el);
    const out = segs.length
      ? serializeRich(segs, emitParagraphMeta ? spacingRef.current : undefined)
      : "";
    lastEmitted.current = out;
    onChange(out);
  }, [onChange, emitParagraphMeta]);

  /** Re-emit the current DOM with NEW spacing meta (spacing controls). */
  const emitWithSpacing = useCallback(
    (lh: number, sp: number) => {
      spacingRef.current = { lh, sp };
      const el = editorRef.current;
      if (!el) return;
      const segs = emitParagraphMeta ? domToRichSegsWithMeta(el) : domToRichSegs(el);
      const out = segs.length ? serializeRich(segs, { lh, sp }) : "";
      lastEmitted.current = out;
      onChange(out);
    },
    [onChange, emitParagraphMeta],
  );

  const exec = useCallback(
    (cmd: string, val?: string) => {
      const el = editorRef.current;
      if (!el) return;
      el.focus();
      document.execCommand("styleWithCSS", false, "true");
      document.execCommand(cmd, false, val);
      emitChange();
    },
    [emitChange],
  );

  // Floating toolbar positioning — mouse AND keyboard selections both
  // fire document selectionchange. Only editable rich-text areas trigger
  // it (the selection must be inside this contentEditable and collapsed-
  // free); dropdowns / buttons / plain inputs never match.
  // Fixed-toolbar editors (document-editor style) keep the toolbar always
  // visible instead and never show the floating one.
  useEffect(() => {
    if (fixedToolbar) return;
    const onSelChange = () => {
      const el = editorRef.current;
      if (!el) return setToolbarPos(null);
      const sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed || !el.contains(sel.anchorNode) || !el.contains(sel.focusNode)) {
        setToolbarPos(null);
        setPalette(null);
        return;
      }
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      if (!rect || (!rect.width && !rect.height)) return setToolbarPos(null);
      const top = rect.top - 44;
      setToolbarPos({
        x: Math.max(8, Math.min(rect.left + rect.width / 2 - 130, window.innerWidth - 272)),
        y: top > 8 ? top : rect.bottom + 8,
      });
    };
    document.addEventListener("selectionchange", onSelChange);
    return () => document.removeEventListener("selectionchange", onSelChange);
  }, [fixedToolbar]);

  // ── Fixed-toolbar handlers (additive; only rendered when enabled) ──
  const applyList = (kind: "ul" | "ol") => {
    exec(kind === "ul" ? "insertUnorderedList" : "insertOrderedList");
  };
  const addParagraph = () => {
    exec("insertParagraph");
  };
  const changeLineSpacing = (lh: number) => {
    setLineSpacing(lh);
    setPalette(null);
    emitWithSpacing(lh, paraSpacing);
  };
  const changeParaSpacing = (sp: number) => {
    setParaSpacing(sp);
    setPalette(null);
    emitWithSpacing(lineSpacing, sp);
  };

  const applyTextColour = (colour: string) => {
    setLastTextColour(colour);
    setPalette(null);
    exec("foreColor", colour);
  };

  const applyHighlight = (colour: string | null) => {
    if (colour) setLastHighlight(colour);
    setPalette(null);
    exec("hiliteColor", colour ?? "transparent");
  };

  const clearFormatting = () => {
    exec("removeFormat");
    // removeFormat clears bold/italic/underline/colour; strip any residual
    // highlight spans explicitly.
    exec("hiliteColor", "transparent");
    setPalette(null);
  };

  const openPalette = (kind: Exclude<PaletteKind, null>) => {
    setPalette((p) => (p === kind ? null : kind));
  };

  const paletteItems = palette === "text" ? TEXT_COLOURS : HIGHLIGHT_COLOURS;

  return (
    <div className={`relative ${className ?? ""}`}>
      {/* Scoped paragraph-spacing CSS + always-visible document toolbar —
          rendered ONLY for fixedToolbar editors (Tank RLA certification);
          every other usage of RichTextArea is byte-identical to before. */}
      {fixedToolbar && showSpacingControls ? (
        <style>{`.${scopeId} > div { margin-bottom: ${paraSpacing}em; } .${scopeId} li { margin-bottom: ${paraSpacing}em; }`}</style>
      ) : null}
      {fixedToolbar ? (
        <div
          className="mb-1 flex flex-wrap items-center gap-0.5 rounded-lg border border-zinc-200 bg-white p-1 shadow-sm"
          onMouseDown={(e) => {
            // Keep the editor selection alive while clicking toolbar buttons.
            if ((e.target as HTMLElement).closest('[data-rt-palette="1"]')) return;
            e.preventDefault();
          }}
        >
          <ToolbarButton title="Bold (Ctrl+B)" onMouseDown={() => exec("bold")}>
            <Bold className="h-3.5 w-3.5" strokeWidth={3} />
          </ToolbarButton>
          <ToolbarButton title="Italic (Ctrl+I)" onMouseDown={() => exec("italic")}>
            <Italic className="h-3.5 w-3.5" />
          </ToolbarButton>
          <ToolbarButton title="Underline (Ctrl+U)" onMouseDown={() => exec("underline")}>
            <Underline className="h-3.5 w-3.5" />
          </ToolbarButton>
          <span className="mx-0.5 h-5 w-px bg-zinc-200" />
          <ToolbarButton title="Align left" onMouseDown={() => exec("justifyLeft")}>
            <AlignLeft className="h-3.5 w-3.5" />
          </ToolbarButton>
          <ToolbarButton title="Align centre" onMouseDown={() => exec("justifyCenter")}>
            <AlignCenter className="h-3.5 w-3.5" />
          </ToolbarButton>
          {showAlignRight ? (
            <ToolbarButton title="Align right" onMouseDown={() => exec("justifyRight")}>
              <AlignRight className="h-3.5 w-3.5" />
            </ToolbarButton>
          ) : null}
          <ToolbarButton title="Justify" onMouseDown={() => exec("justifyFull")}>
            <AlignJustify className="h-3.5 w-3.5" />
          </ToolbarButton>
          <span className="mx-0.5 h-5 w-px bg-zinc-200" />
          <div className="relative">
            <ToolbarButton title="Text colour" onMouseDown={() => openPalette("text")} accent={lastTextColour}>
              <span className="flex items-center">
                <Baseline className="h-3.5 w-3.5" style={{ color: lastTextColour }} />
                <ChevronDown className="h-3 w-3 text-zinc-500" />
              </span>
            </ToolbarButton>
          </div>
          <div className="relative">
            <ToolbarButton title="Highlight colour" onMouseDown={() => openPalette("highlight")} accent={lastHighlight}>
              <span className="flex items-center">
                <Highlighter className="h-3.5 w-3.5" style={{ color: "#CA8A04" }} />
                <ChevronDown className="h-3 w-3 text-zinc-500" />
              </span>
            </ToolbarButton>
          </div>
          <ToolbarButton title="Clear formatting" onMouseDown={clearFormatting}>
            <Eraser className="h-3.5 w-3.5" />
          </ToolbarButton>
          {showListButtons ? (
            <>
              <span className="mx-0.5 h-5 w-px bg-zinc-200" />
              <ToolbarButton title="Bulleted list" onMouseDown={() => applyList("ul")}>
                <List className="h-3.5 w-3.5" />
              </ToolbarButton>
              <ToolbarButton title="Numbered list" onMouseDown={() => applyList("ol")}>
                <ListOrdered className="h-3.5 w-3.5" />
              </ToolbarButton>
            </>
          ) : null}
          {showAddParagraph ? (
            <ToolbarButton title="Add paragraph" onMouseDown={addParagraph}>
              <span className="px-0.5 text-[10px] font-semibold">¶+</span>
            </ToolbarButton>
          ) : null}
          {showSpacingControls ? (
            <>
              <span className="mx-0.5 h-5 w-px bg-zinc-200" />
              <label className="flex items-center gap-1 px-1 text-[10px] text-zinc-600" title="Line spacing">
                Line
                <select
                  className="h-6 rounded border border-zinc-300 bg-white px-0.5 text-[10px]"
                  value={String(lineSpacing)}
                  onChange={(e) => changeLineSpacing(Number(e.target.value))}
                >
                  <option value="1">1.0</option>
                  <option value="1.15">1.15</option>
                  <option value="1.5">1.5</option>
                  <option value="2">2.0</option>
                </select>
              </label>
              <label className="flex items-center gap-1 px-1 text-[10px] text-zinc-600" title="Paragraph spacing">
                Para
                <select
                  className="h-6 rounded border border-zinc-300 bg-white px-0.5 text-[10px]"
                  value={String(paraSpacing)}
                  onChange={(e) => changeParaSpacing(Number(e.target.value))}
                >
                  <option value="0">0</option>
                  <option value="0.5">0.5</option>
                  <option value="1">1</option>
                  <option value="1.5">1.5</option>
                  <option value="2">2</option>
                </select>
              </label>
            </>
          ) : null}
          <span className="mx-0.5 h-5 w-px bg-zinc-200" />
          <ToolbarButton title="Undo (Ctrl+Z)" onMouseDown={() => exec("undo")}>
            <Undo2 className="h-3.5 w-3.5" />
          </ToolbarButton>
          <ToolbarButton title="Redo (Ctrl+Y)" onMouseDown={() => exec("redo")}>
            <Redo2 className="h-3.5 w-3.5" />
          </ToolbarButton>

          {palette ? (
            <div data-rt-palette="1" className="absolute left-6 top-10 z-50 w-[248px] rounded-lg border border-zinc-200 bg-white p-2 shadow-xl">
              <div className="mb-1.5 flex flex-wrap gap-1.5">
                {paletteItems.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    title={item.name}
                    aria-label={`${palette === "text" ? "Text colour" : "Highlight"} ${item.name}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      if (palette === "text") applyTextColour(item.value);
                      else applyHighlight(item.value);
                    }}
                    className="h-6 w-6 rounded border border-zinc-300 transition hover:scale-110"
                    style={{ backgroundColor: item.value }}
                  />
                ))}
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-zinc-100 pt-1.5">
                <label className="flex cursor-pointer items-center gap-1.5 text-xs text-zinc-600 hover:text-zinc-900">
                  <input
                    type="color"
                    className="h-5 w-5 cursor-pointer rounded border border-zinc-300 bg-white p-0"
                    onChange={(e) =>
                      palette === "text" ? applyTextColour(e.target.value) : applyHighlight(e.target.value)
                    }
                  />
                  Custom…
                </label>
                {palette === "highlight" ? (
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applyHighlight(null);
                    }}
                    className="text-xs text-zinc-600 underline hover:text-zinc-900"
                  >
                    Remove highlight
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
      <div
        id={id}
        ref={editorRef}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={placeholder}
        data-richtext="true"
        onInput={emitChange}
        onBlur={() => window.setTimeout(() => setPalette(null), 120)}
        className={`w-full whitespace-pre-wrap break-words rounded-md border border-input ${editorClassName ?? "bg-transparent"} px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50 ${
          fixedToolbar && showSpacingControls ? scopeId : ""
        }`}
        style={{
          minHeight: `${rows * 1.5}rem`,
          textAlign: defaultJustify ? "justify" : undefined,
          lineHeight: fixedToolbar && showSpacingControls && lineSpacing !== 1 ? lineSpacing : undefined,
        }}
      />
      {isEmpty && placeholder ? (
        <div className="pointer-events-none absolute left-3 top-2 select-none text-sm text-muted-foreground">
          {placeholder}
        </div>
      ) : null}

      {toolbarPos ? (
        <div
          className="fixed z-50 flex items-center gap-0.5 rounded-lg border border-zinc-200 bg-white p-1 shadow-lg"
          style={{ left: toolbarPos.x, top: toolbarPos.y }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <ToolbarButton title="Bold (Ctrl+B)" onMouseDown={() => exec("bold")}>
            <Bold className="h-3.5 w-3.5" strokeWidth={3} />
          </ToolbarButton>
          <ToolbarButton title="Italic (Ctrl+I)" onMouseDown={() => exec("italic")}>
            <Italic className="h-3.5 w-3.5" />
          </ToolbarButton>
          <ToolbarButton title="Underline (Ctrl+U)" onMouseDown={() => exec("underline")}>
            <Underline className="h-3.5 w-3.5" />
          </ToolbarButton>
          {showAlignButtons ? (
            <>
              <span className="mx-0.5 h-5 w-px bg-zinc-200" />
              <ToolbarButton title="Align left" onMouseDown={() => exec("justifyLeft")}>
                <AlignLeft className="h-3.5 w-3.5" />
              </ToolbarButton>
              <ToolbarButton title="Align center" onMouseDown={() => exec("justifyCenter")}>
                <AlignCenter className="h-3.5 w-3.5" />
              </ToolbarButton>
              <ToolbarButton title="Justify" onMouseDown={() => exec("justifyFull")}>
                <AlignRight className="h-3.5 w-3.5" />
              </ToolbarButton>
            </>
          ) : null}
          <span className="mx-0.5 h-5 w-px bg-zinc-200" />
          <div className="relative">
            <ToolbarButton title="Text colour" onMouseDown={() => openPalette("text")} accent={lastTextColour}>
              <span className="flex items-center">
                <Baseline className="h-3.5 w-3.5" style={{ color: lastTextColour }} />
                <ChevronDown className="h-3 w-3 text-zinc-500" />
              </span>
            </ToolbarButton>
          </div>
          <div className="relative">
            <ToolbarButton title="Highlight colour" onMouseDown={() => openPalette("highlight")} accent={lastHighlight}>
              <span className="flex items-center">
                <Highlighter className="h-3.5 w-3.5" style={{ color: "#CA8A04" }} />
                <ChevronDown className="h-3 w-3 text-zinc-500" />
              </span>
            </ToolbarButton>
          </div>
          <ToolbarButton title="Clear formatting" onMouseDown={clearFormatting}>
            <Eraser className="h-3.5 w-3.5" />
          </ToolbarButton>
          <span className="mx-0.5 h-5 w-px bg-zinc-200" />
          <ToolbarButton title="Undo (Ctrl+Z)" onMouseDown={() => exec("undo")}>
            <Undo2 className="h-3.5 w-3.5" />
          </ToolbarButton>
          <ToolbarButton title="Redo (Ctrl+Y)" onMouseDown={() => exec("redo")}>
            <Redo2 className="h-3.5 w-3.5" />
          </ToolbarButton>

          {palette ? (
            <div className="absolute left-0 top-9 z-50 w-[248px] rounded-lg border border-zinc-200 bg-white p-2 shadow-xl">
              <div className="mb-1.5 flex flex-wrap gap-1.5">
                {paletteItems.map((item) => (
                  <button
                    key={item.value}
                    type="button"
                    title={item.name}
                    aria-label={`${palette === "text" ? "Text colour" : "Highlight"} ${item.name}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      if (palette === "text") applyTextColour(item.value);
                      else applyHighlight(item.value);
                    }}
                    className="h-6 w-6 rounded border border-zinc-300 transition hover:scale-110"
                    style={{ backgroundColor: item.value }}
                  />
                ))}
              </div>
              <div className="mt-1.5 flex items-center justify-between gap-2 border-t border-zinc-100 pt-1.5">
                <label className="flex cursor-pointer items-center gap-1.5 text-xs text-zinc-600 hover:text-zinc-900">
                  <input
                    type="color"
                    className="h-5 w-5 cursor-pointer rounded border border-zinc-300 bg-white p-0"
                    onChange={(e) =>
                      palette === "text" ? applyTextColour(e.target.value) : applyHighlight(e.target.value)
                    }
                  />
                  Custom…
                </label>
                {palette === "highlight" ? (
                  <button
                    type="button"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      applyHighlight(null);
                    }}
                    className="text-xs text-zinc-600 underline hover:text-zinc-900"
                  >
                    Remove highlight
                  </button>
                ) : null}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

// ─── RichTextDisplay (preview / read-only rendering) ──────────────────

export function RichTextDisplay({
  value,
  className,
  defaultJustify = false,
}: {
  value: string;
  className?: string;
  /** Mirror the editor's justified narrative layout (preview parity). */
  defaultJustify?: boolean;
}) {
  const segs = useMemo(() => parseRich(value), [value]);
  if (!segs) {
    // Plain text — render exactly like the previous plain rendering.
    return <span className={`whitespace-pre-wrap ${className ?? ""}`} style={defaultJustify ? { textAlign: "justify" } : undefined}>{value}</span>;
  }
  return (
    <span
      className={`whitespace-pre-wrap ${className ?? ""}`}
      style={defaultJustify ? { textAlign: "justify" } : undefined}
    >
      {segs.map((seg, idx) => {
        const style: React.CSSProperties = {};
        if (seg.b) style.fontWeight = 700;
        if (seg.i) style.fontStyle = "italic";
        if (seg.u) style.textDecoration = "underline";
        if (seg.c) style.color = seg.c;
        if (seg.h) style.backgroundColor = seg.h;
        return (
          <span key={idx} style={style}>
            {seg.t}
          </span>
        );
      })}
    </span>
  );
}
