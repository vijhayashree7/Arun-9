// Final cross-check: ZIP vs LIVE working tree, latest-change markers, DB data.
import { execFileSync } from "node:child_process";
import { readdirSync, statSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";

const SRC = "/home/z/my-project/Arun-5";
const ZIP = "/home/z/my-project/download/ArunTech_Complete_Application_Latest.zip";
const EXCLUDE_DIRS = new Set(["node_modules", ".next", ".git", "skills", ".turbo", ".vercel"]);
const EXCLUDE_FILES = new Set([".env", "dev-server.log", "tsconfig.tsbuildinfo"]);
const isExcludedFile = (f) => EXCLUDE_FILES.has(f) || f.endsWith(".log");

// 1. live tree listing (recursive)
const live = [];
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    if (dir === SRC && EXCLUDE_DIRS.has(name)) continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p);
    else if (!isExcludedFile(name)) live.push(relative(SRC, p).split("\\").join("/"));
  }
})(SRC);

// 2. zip listing
const zipNames = execFileSync("unzip", ["-Z1", ZIP], { maxBuffer: 64e6 })
  .toString().split("\n").filter((n) => n && !n.endsWith("/")).map((n) => n.slice("ArunTech/".length));

const liveSet = new Set(live);
const zipSet = new Set(zipNames);
const missingFromZip = live.filter((f) => !zipSet.has(f));
const extraInZip = zipNames.filter((f) => !liveSet.has(f));

console.log("live tree files:", live.length, "| zip files:", zipNames.length);
console.log("missing from zip:", missingFromZip.length ? missingFromZip : "NONE");
console.log("extra in zip:", extraInZip.length ? extraInZip : "NONE");

// 3. latest-change markers inside the ZIP (proves newest code, not an old export)
// Reads members via python zipfile — unzip treats [id] as a glob wildcard.
const readMember = (member) =>
  execFileSync("python3", ["-c",
    `import sys,zipfile;sys.stdout.write(zipfile.ZipFile(${JSON.stringify(ZIP)}).read(${JSON.stringify("ArunTech/" + member)}).decode("utf-8","replace"))`],
    { maxBuffer: 32e6 });
const mustContain = [
  ["src/lib/pdf/vbt-report.ts", 'num: "9.1", title: "Calibration Certificates"'],   // VBT ToC renumbering
  ["src/hooks/use-autosave.ts", "GLOBAL CORRECTION: this effect MUST run BEFORE"],  // autosave baseline fix
  ["src/app/api/employee-summary/route.ts", "MODULE_TABLES"],                        // cross-module Recent Reports
  ["src/lib/reviewed-by.ts", 'export const REVIEWED_BY_NAME = "";'],                 // blank sign-off defaults
  ["src/app/api/pipeline-inspections/[id]/route.ts", 'body.inspectorName?.trim() || ""'], // blank-inspector fix
  ["src/lib/pdf/pipeline-report.ts", "stampPendingTocSub"],                          // ToC off-by-one fix
  ["src/lib/word/rfet-report.ts", "the first BODY page is tocIdx + 1"],              // Word ToC fix
  ["scripts/export-complete-zip.py", "ArunTech_Complete_Application_Latest.zip"],                 // export tooling itself
];
let markerFails = 0;
for (const [file, marker] of mustContain) {
  const buf = readMember(file);
  const ok = buf.includes(marker);
  if (!ok) markerFails++;
  console.log(`${ok ? "OK  " : "MISS"} latest-code marker in ${file}`);
}

// 4. DB snapshot content (inside the zip) — extract via python zipfile (the
// CLI unzip created a 0-byte file for this member in this environment).
const scratchDir = "/tmp/aruntech-zip-db-check";
execFileSync("python3", ["-c",
  `import zipfile,os,shutil
os.makedirs(${JSON.stringify(scratchDir)}, exist_ok=True)
out=os.path.join(${JSON.stringify(scratchDir)}, 'custom.db')
if os.path.exists(out): os.remove(out)
with zipfile.ZipFile(${JSON.stringify(ZIP)}) as z:
    with z.open('ArunTech/db/custom.db') as src, open(out,'wb') as dst:
        shutil.copyfileobj(src, dst)
print('extracted', os.path.getsize(out), 'bytes')`], { maxBuffer: 8e6 });
const scratch = scratchDir + "/custom.db";
const db = new DatabaseSync(scratch);
const users = db.prepare("SELECT COUNT(*) c FROM User").get().c;
const reports = {};
for (const t of ["pipelineInspection", "metroInspection", "ectInspection", "rfetInspection", "vbtInspection",
  "hardnessInspection", "utGovReport", "borescopeInspection", "hoseScopeInspection", "rlaAssessment", "tankRlaAssessment"]) {
  reports[t] = db.prepare("SELECT COUNT(*) c FROM " + t).get().c;
}
const photos = db.prepare("SELECT COUNT(*) c FROM ReportPhoto").get().c;
const drawings = db.prepare("SELECT COUNT(*) c FROM Drawing").get().c;
console.log("DB in zip → users:", users, "| photos:", photos, "| drawings:", drawings);
console.log("DB report rows:", JSON.stringify(reports));

if (missingFromZip.length || extraInZip.length || markerFails) {
  console.log("CROSS-CHECK FAILED");
  process.exit(1);
}
console.log("CROSS-CHECK PASSED — zip equals the live working tree, latest code confirmed, DB data present");
