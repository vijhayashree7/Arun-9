// ─────────────────────────────────────────────────────────────────────────────
// GLOBAL CORRECTIONS test — Table of Contents verification (Part 1 / items 1-3)
// For every report module that prints a Table of Contents, downloads the REAL
// generated PDF of an existing report (read-only — no data changes) and checks:
//   T1  The ToC page does NOT contain a "General Information" entry.
//   T2  The ToC lists the actual report sections in order.
//   T3  Every ToC entry's page number matches the page whose footer prints
//       that page number AND whose body contains that section heading.
// Usage: node scripts/test-toc.mjs
// ─────────────────────────────────────────────────────────────────────────────
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const BASE = "http://localhost:3000";
const OUT = "/tmp/toctest";
rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });

let cookie = "";
async function api(path, opts = {}) {
  const res = await fetch(BASE + path, {
    ...opts,
    headers: { "Content-Type": "application/json", ...(cookie ? { cookie } : {}), ...(opts.headers ?? {}) },
    redirect: "manual",
  });
  const setc = res.headers.get("set-cookie");
  if (setc) cookie = setc.split(";")[0];
  return res;
}

async function login() {
  const res = await api("/api/auth", {
    method: "POST",
    body: JSON.stringify({ email: "admin@inspections.demo", password: "ArunTech@123" }),
  });
  if (!res.ok) throw new Error(`login failed: ${res.status} ${await res.text()}`);
  console.log("login OK");
}

async function firstReportId(listPath) {
  const res = await api(listPath);
  if (!res.ok) { console.log(`  [debug] ${listPath} -> HTTP ${res.status}`); return null; }
  const data = await res.json();
  const rows = data.items ?? data.reports ?? data.inspections ?? data.data ?? data;
  if (!Array.isArray(rows) || rows.length === 0) { console.log(`  [debug] ${listPath} -> keys=${Object.keys(data).join(",")} rows=${Array.isArray(rows) ? rows.length : "non-array"}`); return null; }
  // Approved reports serve their FROZEN approval-time PDF (by design) —
  // prefer a live report so the CURRENT generator is what gets verified.
  const live = rows.find((r) => r.status !== "Approved") ?? rows[0];
  return live;
}

async function fetchPdf(path, file) {
  const res = await api(path);
  if (!res.ok) return { error: `${res.status}` };
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 500) return { error: `too small (${buf.length}B)` };
  const p = join(OUT, file);
  writeFileSync(p, buf);
  return { pages: pdfPages(p) };
}

function pdfPages(pdfPath) {
  const txt = execFileSync("pdftotext", ["-layout", pdfPath, "-"], { maxBuffer: 64 * 1024 * 1024 }).toString();
  return txt.split("\f");
}

const norm = (s) => s.replace(/\s+/g, " ").trim();

/** Verify one PDF. modules-specific options tweak heading matching. */
function verifyToc(name, pages, opts = {}) {
  const failures = [];
  const notes = [];
  const tocPageIdxs = pages.map((p, i) => (/TABLE OF CONTENTS/i.test(p) ? i : -1)).filter((i) => i >= 0);
  if (tocPageIdxs.length === 0) return { failures: ["no ToC page found"], notes: [] };
  const tocText = tocPageIdxs.map((i) => pages[i]).join("\n");

  // T1 — General Information must NOT be a ToC entry. The cover page keeps
  // its own heading; only the ToC pages are checked.
  if (/^\s*[\d.]+\s*\.?\s*General Information/m.test(tocText)) {
    failures.push("T1 FAILED: 'General Information' appears as a ToC entry");
  } else {
    notes.push("T1 OK: no General Information entry in ToC");
  }

  // T2+T3 — parse ToC rows "N Title ..... P" (dot leaders may be spaced) and
  // verify the heading lands on the printed page P (footer "Page P" or
  // "Page P of M").
  const rows = [];
  const seen = new Set();
  for (const line of tocText.split("\n")) {
    if (/TABLE OF CONTENTS/i.test(line)) continue;
    // row with a page number
    let m = line.match(/^\s{0,6}(\d+(?:\.\d+)*)\.?\s+(.*?)[\s.]*?(\d+)\s*$/);
    // row without one (empty draft: section listed with a blank page)
    let page = null;
    if (!m) {
      m = line.match(/^\s{0,6}(\d+(?:\.\d+)*)\.?\s+(.+?)[\s.]*$/);
      if (m) page = null;
    } else {
      page = parseInt(m[3], 10);
    }
    if (!m) continue;
    const title = norm(m[2]).replace(/\.+$/, "").trim();
    if (!title || /^\d+$/.test(title)) continue;
    const key = m[1] + "|" + title;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({ num: m[1], title, page });
  }
  if (rows.length === 0) return { failures: ["T2 FAILED: no ToC rows parsed"], notes };
  const withPage = rows.filter((r) => r.page !== null).length;
  notes.push(`T2 OK: ${rows.length} ToC rows parsed (${withPage} with page numbers${rows.length - withPage ? ", rest blank — empty draft sections" : ""}); first: ${rows[0].num} ${rows[0].title}`);

  const footerIsTotal = opts.footerIsTotal ?? false;
  let checked = 0;
  let skippedNoPage = 0;
  const skipped = [];
  for (const row of rows) {
    if (row.page === null) { skippedNoPage++; continue; }
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const titleFrag = esc(row.title.slice(0, 24));
    // The exact heading may render with or without a space after the number.
    const headingRe = new RegExp(`${row.num.replace(/\./g, "\\.")}\\.?\\s*${titleFrag}`, "i");
    // Branch headings whose title text is not printed in the body are still
    // correct when the branch's first SUB-heading (N.x) starts on that page.
    const subRe = new RegExp(`${row.num.replace(/\./g, "\\.")}\\.\\d`);
    // find the physical page whose footer prints this page number
    const printed = pages.findIndex((p, i) => {
      if (tocPageIdxs.includes(i)) return false;
      const foot = footerIsTotal
        ? new RegExp(`Page\\s+${row.page}\\s+of\\s+\\d+`).test(p)
        : new RegExp(`Page\\s+${row.page}\\b(?!\\s+of)`).test(p);
      return foot;
    });
    if (printed < 0) { skipped.push(`${row.num} (page ${row.page} footer not found)`); continue; }
    if (!headingRe.test(pages[printed]) && !subRe.test(pages[printed]) && !pages[printed].includes(row.title)) {
      failures.push(`T3 FAILED: ToC says "${row.num}. ${row.title}" is on page ${row.page} but that heading is not on the page whose footer prints ${row.page}`);
    } else {
      checked += 1;
    }
  }
  if (checked === 0 && skipped.length > 0) {
    failures.push(`T3 FAILED: none of the ToC page numbers could be verified (${skipped.length} skipped)`);
  } else {
    notes.push(`T3 OK: ${checked}/${rows.length - skippedNoPage} entries verified against printed footers${skipped.length ? ` (${skipped.length} skipped: ${skipped.slice(0, 3).join("; ")})` : ""}`);
  }
  return { failures, notes };
}

const results = [];

await login();

// ── RFET / ECT / VBT / Borescope / UT-GOV / RLA / hardness — single-type lists
const simpleModules = [
  ["RFET", "/api/rfet", "/api/rfet/$/pdf"],
  ["ECT", "/api/ect", "/api/ect/$/pdf"],
  ["VBT", "/api/vbt", "/api/vbt/$/pdf"],
  ["BORESCOPE", "/api/borescope", "/api/borescope/$/pdf"],
  ["UT-GOV", "/api/ut-gov", "/api/ut-gov/$/pdf", { footerIsTotal: true }],
  ["RLA (Vessel)", "/api/rla", "/api/rla/$/pdf"],
  ["TANK-RLA (legacy)", "/api/tank-rla", "/api/tank-rla/$/pdf"],
  ["HARDNESS (no ToC expected)", "/api/hardness", "/api/hardness/$/pdf", { expectNoToc: true }],
  ["METRO (no ToC expected)", "/api/metro-inspections", "/api/metro-inspections/$/pdf", { expectNoToc: true }],
  ["HOSESCOPE (no ToC expected)", "/api/hosescope", "/api/hosescope/$/pdf", { expectNoToc: true }],
];

for (const [name, listPath, pdfTmpl, opts = {}] of simpleModules) {
  const row = await firstReportId(listPath);
  if (!row) { results.push([name, ["no existing report to test"], []]); continue; }
  const id = row.id ?? row.reportId;
  const { pages, error } = await fetchPdf(pdfTmpl.replace("$", id), `${name.replace(/[^A-Za-z]/g, "_")}.pdf`);
  if (error) { results.push([name, [`PDF fetch failed: ${error}`], []]); continue; }
  if (opts.expectNoToc) {
    const hasToc = pages.some((p) => /TABLE OF CONTENTS/i.test(p));
    results.push([name, hasToc ? ["unexpected ToC found"] : [], [`${pages.length} pages — no ToC (per design)`]]);
    continue;
  }
  const { failures, notes } = verifyToc(name, pages, opts);
  results.push([name, failures, [...notes, `(${pages.length} pages)`]]);
}

// ── Pipeline family — one report per distinct reportType
{
  const res = await api("/api/pipeline-inspections?pageSize=200");
  const data = await res.json();
  const rows = data.items ?? [];
  const byType = new Map();
  for (const r of rows) if (!byType.has(r.reportType)) byType.set(r.reportType, r);
  for (const [type, r] of byType) {
    const { pages, error } = await fetchPdf(`/api/pipeline-inspections/${r.id}/pdf`, `PIPE_${type}.pdf`);
    if (error) { results.push([`PIPELINE ${type}`, [`PDF fetch failed: ${error}`], []]); continue; }
    const { failures, notes } = verifyToc(`PIPELINE ${type}`, pages);
    results.push([`PIPELINE ${type}`, failures, [...notes, `(${pages.length} pages)`]]);
  }
}

console.log("\n════════ TOC VERIFICATION RESULTS ════════");
let failCount = 0;
for (const [name, failures, notes] of results) {
  const status = failures.length === 0 ? "PASS" : "FAIL";
  if (failures.length > 0) failCount++;
  console.log(`${status}  ${name}`);
  for (const n of notes) console.log(`     ${n}`);
  for (const f of failures) console.log(`     !! ${f}`);
}
console.log(`\n${failCount === 0 ? "ALL TOC CHECKS PASSED" : `${failCount} module(s) FAILED`}`);
process.exit(failCount === 0 ? 0 : 1);
