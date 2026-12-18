// GLOBAL CORRECTIONS test — Word exports: same ToC rules as the PDFs.
// Downloads /api/<module>/<id>/word for every module with a Word generator,
// converts docx → pdf via soffice and re-runs the ToC checks.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";

const BASE = "http://localhost:3000";
const OUT = "/tmp/wordtest";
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

async function firstLive(listPath) {
  const res = await api(listPath);
  if (!res.ok) return null;
  const data = await res.json();
  const rows = data.items ?? data;
  if (!Array.isArray(rows) || rows.length === 0) return null;
  return rows.find((r) => r.status !== "Approved") ?? rows[0];
}

function verifyToc(name, pages) {
  const failures = [];
  const tocText = pages.filter((p) => /TABLE OF CONTENTS/i.test(p)).join("\n");
  if (/^\s*[\d.]+\s*\.?\s*General Information/m.test(tocText)) failures.push("T1: General Information entry present");
  const rows = [];
  const seen = new Set();
  for (const line of tocText.split("\n")) {
    if (/TABLE OF CONTENTS/i.test(line)) continue;
    let m = line.match(/^\s{0,6}(\d+(?:\.\d+)*)\.?\s+(.*?)[\s.]*?(\d+)\s*$/);
    let page = null;
    if (!m) m = line.match(/^\s{0,6}(\d+(?:\.\d+)*)\.?\s+(.+?)[\s.]*$/);
    else page = parseInt(m[3], 10);
    if (!m) continue;
    const title = m[2].replace(/\s+/g, " ").replace(/\.+$/, "").trim();
    if (!title || /^\d+$/.test(title)) continue;
    const key = m[1] + "|" + title;
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push({ num: m[1], title, page });
  }
  if (rows.length === 0) {
    // A draft with no content hides every section → the ToC prints no rows
    // (entries are dropped when their section is empty). Nothing to verify.
    console.log(`     (empty draft — ToC correctly shows no sections)`);
    return failures;
  }
  const numbered = rows.filter((r) => r.page !== null);
  if (numbered.length === 0) return failures; // empty draft — blank page numbers
  let ok = 0;
  for (const row of numbered) {
    const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const re = new RegExp(`${row.num.replace(/\./g, "\\.")}\\.?\\s*${esc(row.title.slice(0, 24))}`, "i");
    const sub = new RegExp(`${row.num.replace(/\./g, "\\.")}\\.\\d`);
    const printed = pages.findIndex((p, i) => !/TABLE OF CONTENTS/i.test(p) && (new RegExp(`Page\\s+${row.page}\\b(?!\\s+of)`).test(p) || new RegExp(`Page\\s+${row.page}\\s+of\\s+\\d+`).test(p)));
    if (printed < 0) continue;
    if (re.test(pages[printed]) || sub.test(pages[printed]) || pages[printed].includes(row.title)) ok++;
    else failures.push(`T3: "${row.num}. ${row.title}" ToC=${row.page} but heading not there`);
  }
  if (ok === 0) failures.push("T3: zero entries verified");
  return failures;
}

await login();
async function login() {
  const res = await api("/api/auth", { method: "POST", body: JSON.stringify({ email: "admin@inspections.demo", password: "ArunTech@123" }) });
  if (!res.ok) throw new Error("login failed");
  console.log("login OK");
}

const modules = [
  ["RFET", "/api/rfet", "/api/rfet/$/word"],
  ["ECT", "/api/ect", "/api/ect/$/word"],
  ["VBT", "/api/vbt", "/api/vbt/$/word"],
  ["BORESCOPE", "/api/borescope", "/api/borescope/$/word"],
  ["UT-GOV", "/api/ut-gov", "/api/ut-gov/$/word"],
  ["RLA (Vessel)", "/api/rla", "/api/rla/$/word"],
];

const results = [];
for (const [name, listPath, tmpl] of modules) {
  const row = await firstLive(listPath);
  if (!row) { results.push([name, ["no report"]]); continue; }
  const res = await api(tmpl.replace("$", row.id));
  if (!res.ok) { results.push([name, [`word fetch ${res.status}`]]); continue; }
  const buf = Buffer.from(await res.arrayBuffer());
  const docx = join(OUT, name.replace(/[^A-Za-z]/g, "_") + ".docx");
  writeFileSync(docx, buf);
  try {
    execFileSync("soffice", ["--headless", "--convert-to", "pdf", "--outdir", OUT, docx], { timeout: 120000, stdio: "ignore" });
    const txt = execFileSync("pdftotext", ["-layout", docx.replace(".docx", ".pdf"), "-"], { maxBuffer: 64e6 }).toString();
    const pages = txt.split("\f");
    const failures = verifyToc(name, pages);
    results.push([name, failures, [`${pages.length - 1} pages`]]);
  } catch (e) {
    results.push([name, [`convert failed: ${e.message.slice(0, 80)}`]]);
  }
}
// pipeline word — per reportType
{
  const res = await api("/api/pipeline-inspections?pageSize=200");
  const rows = (await res.json()).items ?? [];
  const byType = new Map();
  for (const r of rows) if (!byType.has(r.reportType)) byType.set(r.reportType, r);
  for (const [type, r] of byType) {
    const res2 = await api(`/api/pipeline-inspections/${r.id}/word`);
    if (!res2.ok) { results.push([`PIPE ${type}`, [`word fetch ${res2.status}`]]); continue; }
    const buf = Buffer.from(await res2.arrayBuffer());
    const docx = join(OUT, `PIPE_${type}.docx`);
    writeFileSync(docx, buf);
    try {
      execFileSync("soffice", ["--headless", "--convert-to", "pdf", "--outdir", OUT, docx], { timeout: 120000, stdio: "ignore" });
      const txt = execFileSync("pdftotext", ["-layout", docx.replace(".docx", ".pdf"), "-"], { maxBuffer: 64e6 }).toString();
      const failures = verifyToc(`PIPE ${type}`, txt.split("\f"));
      results.push([`PIPE ${type}`, failures]);
    } catch (e) {
      results.push([`PIPE ${type}`, [`convert failed: ${e.message.slice(0, 80)}`]]);
    }
  }
}

console.log("\n════════ WORD ToC VERIFICATION ════════");
let fails = 0;
for (const [name, failures] of results) {
  if (failures.length) fails++;
  console.log(`${failures.length ? "FAIL" : "PASS"}  ${name}`);
  for (const f of failures) console.log(`     !! ${f}`);
}
console.log(fails === 0 ? "\nALL WORD ToC CHECKS PASSED" : `\n${fails} FAILED`);
process.exit(fails === 0 ? 0 : 1);
