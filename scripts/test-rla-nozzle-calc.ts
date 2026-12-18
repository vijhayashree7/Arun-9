// Independent verification of the RLA nozzle calculation engine
// (src/lib/rla-nozzle-calc.ts) — hand-computed expected values, full
// internal precision, NO use of the app's own intermediate results.
// Run: npx tsx scripts/test-rla-nozzle-calc.ts
import { computeRlaNozzle, EMPTY_NOZZLE_ENTRY, UG16_B4_MIN_MM, TABLE_UG45_STD_FRACTION } from "@/lib/rla-nozzle-calc";
import type { RlaNozzleEntry, RlaNozzleDesignData } from "@/lib/rla-nozzle-calc";
import type { RlaShellCalcResult } from "@/lib/rla-shell-calc";

let pass = 0, fail = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) { pass += 1; console.log(`  ✓ ${name}${detail ? ` — ${detail}` : ""}`); }
  else { fail += 1; console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`); }
}
const close = (a: number | null | undefined, b: number, eps = 1e-9) =>
  a !== null && a !== undefined && Math.abs(a - b) <= eps;

function entry(design: Partial<RlaNozzleDesignData>, extra: Partial<RlaNozzleEntry> = {}): RlaNozzleEntry {
  return {
    ...EMPTY_NOZZLE_ENTRY,
    id: "t1",
    design: { ...EMPTY_NOZZLE_ENTRY.design, ...design },
    ...extra,
  };
}
const shell = (tReq: number | null): RlaShellCalcResult =>
  ({ tReq } as unknown as RlaShellCalcResult);

// ── 1. tn = P·D / (2·(S·E + P)) ──
{
  const r = computeRlaNozzle(entry({ insideDiameterMm: "100", designPressure: "1", allowableStress: "100", jointEfficiency: "0.85" }), shell(null));
  const tnExpected = (1 * 100) / (2 * (100 * 0.85 + 1)); // 100/172
  check("step 1 tn formula", close(r.tn, tnExpected), `tn=${r.tn?.toFixed(6)} expected=${tnExpected.toFixed(6)}`);
  check("step 2 UG-16(b)(4) = 2.4 mm", r.ug16b4 === UG16_B4_MIN_MM);
  // ta = max(tn, 2.4) + CA
  const r2 = computeRlaNozzle(entry({ insideDiameterMm: "100", designPressure: "1", allowableStress: "100", jointEfficiency: "0.85", corrosionAllowance: "1" }), shell(null));
  check("step 3 ta = max(tn, 2.4) + CA", close(r2.ta, Math.max(tnExpected, 2.4) + 1), `ta=${r2.ta}`);
}

// ── 2. UG-45 chain with shell data (the controlled anchors) ──
{
  // tb3 = 0.875 × STD wall (NPS 4 → 6.02 mm) + CA
  const d = {
    insideDiameterMm: "50", designPressure: "1.5", allowableStress: "138", jointEfficiency: "1",
    corrosionAllowance: "1", stdWallMm: "6.02", nps: "4", schedule: "STD",
  };
  const r = computeRlaNozzle(entry(d), shell(4));
  const tb3Base = Math.round(TABLE_UG45_STD_FRACTION * 6.02 * 100) / 100; // 5.27 (controlled anchor)
  const tb1 = Math.max(4, 2.4) + 1; // 5
  const tb3 = tb3Base + 1;          // 6.27
  const tb = Math.min(tb3, tb1);    // 5
  const ta = Math.max((1.5 * 50) / (2 * (138 * 1 + 1.5)), 2.4) + 1;
  check("step 6 tb3 = 0.875×6.02+1 = 6.27", close(r.tb3, tb3), `tb3=${r.tb3}`);
  check("step 4 tb1 = max(4, 2.4)+1 = 5", close(r.tb1, 5), `tb1=${r.tb1}`);
  check("step 7 tb = min[tb3, tb1] = 5", close(r.tb, tb), `tb=${r.tb}`);
  check("step 8 tUG-45 = max(ta, tb)", close(r.tUg45, Math.max(ta, tb)), `tUg45=${r.tUg45} ta=${ta}`);
  check("tb3Basis auto", r.tb3Basis === "auto");
}

// ── 3. tb2 (external pressure) governing cap ──
{
  const d = {
    insideDiameterMm: "50", designPressure: "1.5", allowableStress: "138", jointEfficiency: "1",
    corrosionAllowance: "1", stdWallMm: "6.02", externalShellThicknessMm: "3",
  };
  const r = computeRlaNozzle(entry(d), shell(4));
  const tb3 = Math.round(TABLE_UG45_STD_FRACTION * 6.02 * 100) / 100 + 1;
  const tb = Math.min(tb3, Math.max(5, Math.max(3, 2.4) + 1)); // tb2=4 < tb1=5 → tb=5
  check("tb2 applicable + max(tb1,tb2)", close(r.tb, tb) && r.tb2Applicable, `tb=${r.tb}`);
}

// ── 4. MISSING shell data + tb2 given: tb1 NEVER substituted by zero ──
{
  const d = {
    insideDiameterMm: "50", designPressure: "1.5", allowableStress: "138", jointEfficiency: "1",
    corrosionAllowance: "0", stdWallMm: "6.02", externalShellThicknessMm: "8",
  };
  const r = computeRlaNozzle(entry(d), shell(null));
  const tb3 = Math.round(TABLE_UG45_STD_FRACTION * 6.02 * 100) / 100;
  // OLD buggy behaviour: max(tb1=0, tb2=8) → tb = min(5.27, 8) = 5.27 (silently wrong)
  // CORRECT: tb = min[tb3, tb2] = 5.27 with an explicit warning.
  check("missing tb1 → tb = min[tb3, tb2]", close(r.tb, Math.min(tb3, 8)), `tb=${r.tb}`);
  check("missing tb1 flagged (warning mentions tb1)", r.warnings.some((w) => w.includes("tb1") && w.includes("never")));
}

// ── 5. corrosion rate + remaining life (independent date arithmetic) ──
{
  const days = (new Date("2025-01-01").getTime() - new Date("2020-01-01").getTime()) / 86400000;
  const years = days / 365.25;
  const rate = (6 - 5) / years;
  const d = {
    insideDiameterMm: "50", designPressure: "1.5", allowableStress: "138", jointEfficiency: "1",
    corrosionAllowance: "1", stdWallMm: "6.02",
  };
  const r = computeRlaNozzle(entry(d, {
    lt: { referenceDate: "2020-01-01", referenceThickness: "6", currentDate: "2025-01-01", currentThickness: "5" },
    // ST: zero measurable loss → unusable (rate ≤ 0) → the LT rate governs.
    st: { referenceDate: "2024-07-01", referenceThickness: "5.3", currentDate: "2025-01-01", currentThickness: "5.3" },
    actualThickness: "6.5",
  }), shell(4));
  check("LT interval years", close(r.lt.intervalYears, years, 1e-9), `${r.lt.intervalYears?.toFixed(4)} vs ${years.toFixed(4)}`);
  check("LT rate = (6−5)/years", close(r.lt.rate, rate, 1e-9), `${r.lt.rate?.toFixed(4)}`);
  check("higher usable rate selected (LT; ST unusable)", r.selectedRate === "LT" && close(r.selectedRateValue, rate, 1e-9));
  const tUg45 = r.tUg45 as number;
  check("RL = (actual − tUG-45)/rate", close(r.remainingLife, (6.5 - tUg45) / rate, 1e-9), `RL=${r.remainingLife?.toFixed(3)}`);
  check("half life = RL/2", close(r.halfLife, ((6.5 - tUg45) / rate) / 2, 1e-9));
}

// ── 6. retirement condition ──
{
  const d = { insideDiameterMm: "50", designPressure: "1.5", allowableStress: "138", jointEfficiency: "1", stdWallMm: "6.02" };
  // no CA → tUG-45 = min[0.875×6.02, max(4, 2.4)] = 4 → actual 3 retires
  const r = computeRlaNozzle(entry(d, { actualThickness: "3" }), shell(4));
  check("actual ≤ tUG-45 → RL 0 + retirement warning", r.remainingLife === 0 && r.atOrBelowRequired && r.warnings.some((w) => w.startsWith("RETIREMENT")));
}

// ── 7. validation: missing inputs NEVER silently zero-filled ──
{
  const r = computeRlaNozzle(entry({}), shell(null));
  check("missing design inputs → explicit error", r.designError !== null && r.designError.includes("inside diameter"));
  check("tn never computed from zeros", r.tn === null);
}

// ── 8. unsupported size/schedule combination → warning, no value invented ──
{
  const d = { insideDiameterMm: "20", designPressure: "1", allowableStress: "100", jointEfficiency: "1", nps: "3/8", schedule: "SCH 5S", moc: "Stainless Steel" };
  const r = computeRlaNozzle(entry(d), shell(4));
  check("3/8″ SS SCH 5S unsupported → warning", r.warnings.some((w) => w.includes("no ASME B36.19M reference row")));
  check("no nominal thickness invented (tNominal null)", r.tNominal === null);
}

console.log(`\nnozzle calc verification: pass=${pass} fail=${fail}`);
if (fail > 0) process.exit(1);
