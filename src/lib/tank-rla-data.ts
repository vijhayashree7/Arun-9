// ─── Tank RLA — NEW report sections data model (tankRlaData JSON blob) ───
//
// The Tank RLA report (reportType "TANK_RLA" on PipelineInspection) gained
// five client-specified sections that live in ONE dedicated JSON blob column
// (`PipelineInspection.tankRlaData`), following the exact same storage
// pattern as the other dedicated blobs (rleSiteObservation, rlaShellCalc …):
//
//   1. API 653 Suitability for Continued Service Certification
//      ("To whom so ever it may concern" + Date of Certification +
//       information label/value lines + free rich-text certification body)
//   2. Inspection Status and Inspector Signature
//      (status statement + Particulars/Details table + signature & stamp)
//   5. Tank Technical Data  (renamed/typed field set + shell thickness rows)
//   6. Tank Nozzle Data     (5-column nozzle table)
//   7. Tank Drawing         (multi-upload — files live in the existing
//                             EngineeringDrawing / DrawingInspectionLink
//                             tables; this blob carries no file data)
//
// Sections 3 (Result and Conclusion) and 4 (Observation and Summary) keep
// their EXISTING storage (the rleSiteObservation blob) and are untouched.
//
// The normalizer is defensive: every field is string-capped, image paths are
// only accepted when they point inside storage/tank-rla/, scales are
// clamped, and unknown shapes fall back to defaults — a malformed blob can
// never crash the editor, the PDF or lose the rest of the report.

// Sentinel stored in a dropdown field when the user picks "Custom …".
export const TANK_RLA_DATA_CUSTOM = "__custom__";

export interface TankRlaCertField {
  id: string;
  label: string;
  value: string;
  /** true for the eight DEFAULT fields — their labels are fixed (the value
      stays editable); false for user-added fields (label editable). */
  locked?: boolean;
}

export interface TankRlaStatusRow {
  id: string;
  particulars: string;
  details: string;
  /** true for the four DEFAULT rows — Particulars fixed, Details editable;
      false for user-added rows (both sides editable). */
  locked?: boolean;
}

export interface TankRlaTechShell {
  id: string;
  /** "Shell 1", "Shell 2", … — sequential; renumbered on remove. */
  label: string;
  /** Shell course thickness, mm (raw numeric string). */
  thickness: string;
}

export interface TankRlaNozzleRow {
  id: string;
  /** Free alphanumeric identifier — N1, N2, N3, N6A, N6B … (typed, never
      auto-numbered). */
  nozzleNo: string;
  /** Dropdown option or TANK_RLA_DATA_CUSTOM. */
  description: string;
  descriptionCustom: string;
  /** Nominal size label ("2″", "1 1/2″" …) or TANK_RLA_DATA_CUSTOM. */
  size: string;
  sizeCustom: string;
  /** Schedule label ("Sch. 40", "STD" …) or TANK_RLA_DATA_CUSTOM. */
  schedule: string;
  scheduleCustom: string;
  /** Nozzle thickness, mm — measured/specified value, typed by the user;
      never auto-filled from the size or schedule. */
  thickness: string;
}

export interface TankRlaSignatureBlock {
  inspectorName: string;
  designation: string;
  certificateNumber: string;
  /** storage/tank-rla/ image path of the uploaded signature image. */
  signaturePath: string | null;
  /** storage/tank-rla/ image path of the uploaded inspector stamp. */
  stampPath: string | null;
  /** Proportional display scale (1 = fit the base box; 0.3–1.6 clamped). */
  sigScale: number;
  stampScale: number;
}

export interface TankRlaCertification {
  /** Editable Date of Certification (ISO yyyy-mm-dd from the date input). */
  dateOfCertification: string;
  /** The information lines — eight locked-label defaults + user fields. */
  infoFields: TankRlaCertField[];
  /** Certification content — RT1 rich text (bold/italic/underline, colours,
      highlighting, alignment, lists, spacing) preserved into the PDF. */
  body: string;
}

export interface TankRlaInspectionStatus {
  /** Editable statement printed above the status table. */
  statement: string;
  /** Four locked-default rows + unlimited user rows. */
  rows: TankRlaStatusRow[];
}

export interface TankRlaTechData {
  tankNumber: string;
  tankDescription: string;
  tankCapacity: string;
  fluidHandled: string;
  /** Material of Construction — free text. */
  moc: string;
  /** Corrosion Allowance — "1 mm" (default) or TANK_RLA_DATA_CUSTOM. */
  corrosionAllowance: string;
  /** Manual CA text when corrosionAllowance is Custom (mm). */
  corrosionAllowanceCustom: string;
  /** Joint Efficiency — "1.0" (default) or TANK_RLA_DATA_CUSTOM. */
  jointEfficiency: string;
  /** Manual JE text when jointEfficiency is Custom (validated ≤ 1). */
  jointEfficiencyCustom: string;
  designPressure: string;
  designPressureUnit: string;
  operatingPressure: string;
  operatingPressureUnit: string;
  designTemperature: string;
  operatingTemperature: string;
  /** Tank Dimension — two separate editable values; displayed together in a
      "Tank Dimension" group (Outer Diameter directly above Height) with a
      shared unit selector (default m). */
  tankOuterDiameter: string;
  tankHeight: string;
  /** Unit for the Tank Dimension group — "m" (default) / "ft" / "mm". */
  dimensionUnit: string;
  /** Shell courses — Shell 1/2/3 by default, unlimited via Add Shell. */
  shellThicknesses: TankRlaTechShell[];
  roofThickness: string;
  bottomPlateThickness: string;
  specificGravity: string;
  /** Maximum Liquid Level, mm or m (free numeric text). */
  designLiquidLevel: string;
  maxLiquidLevel: string;
  /** Dropdown option or TANK_RLA_DATA_CUSTOM. */
  tankType: string;
  tankTypeCustom: string;
  roofType: string;
  roofTypeCustom: string;
  foundationType: string;
  foundationTypeCustom: string;
  /** Asset Position — dropdown option or TANK_RLA_DATA_CUSTOM. */
  assetPosition: string;
  assetPositionCustom: string;
  /** Applicable Design Standard + its edition — dropdown or Custom. */
  applicableDesignStandard: string;
  applicableDesignStandardCustom: string;
  designStandardEdition: string;
  designStandardEditionCustom: string;
  /** Design Code — dropdown option or TANK_RLA_DATA_CUSTOM. */
  designCode: string;
  designCodeCustom: string;
}

// ── UT Thickness Measurement (RLA Calculation – Shell) ──

/** One measurement row inside a shell's UT thickness table — the operator
    enters the scanning distance/position and one reading per location. */
export interface TankRlaUtReadingRow {
  id: string;
  /** Scanning distance / position (free text, e.g. "0.5 m", "North"). */
  distance: string;
  /** UT thickness reading (mm) per scanning location — same length as the
      shell's locations array; blank = not measured. */
  readings: string[];
}

export interface TankRlaRemovedUtRow {
  id: string;
  distance: string;
  readings: string[];
}

export interface TankRlaRemovedUtLocation {
  id: string;
  label: string;
  /** The location's reading column at removal time — restored with the
      location so no entered data is lost. One entry per measurement row. */
  readings: string[];
}

/** One shell subsection of the RLA Calculation – Shell section. Shell count
    always mirrors tech.shellThicknesses (add/remove in either place updates
    both, renumbered sequentially). */
export interface TankRlaUtShell {
  id: string;
  /** "Shell 1", "Shell 2", … — regenerated from position on every change. */
  label: string;
  /** Nominal thickness (mm) for THIS shell's UT table — manually edited,
      independent of the Tank Technical Data shell thickness. */
  nominalThickness: string;
  /** Scanning location labels — Loc-1 … Loc-8 initially, dynamic. */
  locations: string[];
  /** Measurement rows (distance + one reading per location). */
  rows: TankRlaUtReadingRow[];
  /** Removed locations / rows kept for the Restore control. */
  removedLocations: TankRlaRemovedUtLocation[];
  removedRows: TankRlaRemovedUtRow[];
  /** UT Summary — Individual Shell Height (m), manually entered. */
  individualHeightM: string;
  // ── Minimum Required Thickness Calculation (manual inputs) ──
  /** Allowable Stress Sd (N/mm²) — manual per shell. */
  allowableStressSd: string;
  // ── Corrosion Rate & RLA Calculation (previous-inspection inputs) ──
  /** Initial (previous inspection) thickness (mm) — manual; when blank the
      corrosion rate / remaining life stay unavailable (never invented). */
  initialThicknessMm: string;
  /** Time between the two measurements (years) — manual. */
  timeBetweenYrs: string;
  // ── Safe Filling Height Calculation (manual inputs) ──
  /** Bottom Elevation of the shell course above the tank bottom (m). */
  bottomElevationM: string;
  /** Allowable Stress S (N/mm²) used by the Safe Filling Height formula. */
  allowableStressS: string;
}

// ── RLA Calculation Proof / RLA Calculation – Nozzle subheadings ──

/** One user-added subheading block under a fixed proof heading: an editable
    subheading line plus a large rich-text content area (normal paragraphs
    and point-form content). Unlimited blocks. */
export interface TankRlaProofSection {
  id: string;
  heading: string;
  /** RT1 rich text (paragraphs, bullets, numbering, bold …). */
  body: string;
}

// ── UT Thickness Measurement – Nozzle ──

/** The four clock-position UT readings of one nozzle. */
export interface TankRlaNozzleUtReading {
  at12: string;
  at3: string;
  at6: string;
  at9: string;
}

/** One nozzle row of the UT Thickness Measurement – Nozzle section. The
    identification fields can be prefetched from the Tank Nozzle Data table
    (sourceNozzleId) and stay manually editable afterwards. Minimum
    thickness and % wall loss are ALWAYS calculated from the readings. */
export interface TankRlaNozzleUt {
  id: string;
  /** Linked Tank Nozzle Data row id ("" when typed without a source). */
  sourceNozzleId: string;
  nozzleNo: string;
  description: string;
  /** Nozzle size label (e.g. "2″"). */
  size: string;
  /** Pipe schedule label (e.g. "Sch. 40"). */
  schedule: string;
  /** Nominal thickness (mm). */
  nominalThicknessMm: string;
  readings: TankRlaNozzleUtReading;
}

export interface TankRlaData {
  certification: TankRlaCertification;
  status: TankRlaInspectionStatus;
  signature: TankRlaSignatureBlock;
  tech: TankRlaTechData;
  nozzles: TankRlaNozzleRow[];
  /** RLA Calculation – Shell subsections, in shell order (Shell 1 … N). */
  utShells: TankRlaUtShell[];
  /** DrawingInspectionLink ids in the DISPLAY order of the Tank Drawing
      section (uploads append; reorder/remove update this list). The PDF
      renders the linked drawings in exactly this order. */
  drawingOrder: string[];
  // ── Client-requested sections (Shell 1-N calc tables + proof + nozzle UT) ──
  /** "RLA Calculation Proof" subheading blocks — unlimited, each with an
      editable heading and a large rich-text content area. */
  rlaProofSections: TankRlaProofSection[];
  /** "RLA Calculation – Nozzle" subheading blocks — same shape/behaviour. */
  nozzleProofSections: TankRlaProofSection[];
  /** "UT Thickness Measurement – Nozzle" rows — unlimited, per-nozzle
      clock-position readings with calculated minimum + wall loss. */
  nozzleUt: TankRlaNozzleUt[];
  /** "Bottom Plate / Lining / Shell to Bottom Region" — large rich-text
      content area. */
  bottomPlateRegion: string;
  /** The Tank UT Thickness (TANK_UTM) report whose shell measurement
      tables the "UT Thickness Measurement Proof" section displays. */
  utmProofSourceId: string;
}

// ── Option catalogues (client-specified) ──

export const TANK_RLA_CERT_DEFAULT_FIELDS: ReadonlyArray<{ label: string }> = [
  { label: "Asset Number" },
  { label: "Asset Division" },
  { label: "Asset Description" },
  { label: "Asset Serial Number" },
  { label: "Tank Client Number" },
  { label: "Tank Drawing Number" },
  { label: "Service" },
  { label: "Location" },
  { label: "Owner" },
];

export const TANK_RLA_STATUS_DEFAULT_ROWS: ReadonlyArray<{ particulars: string }> = [
  { particulars: "Present Inspection Status" },
  { particulars: "Next Inspection Interval" },
  { particulars: "One Year Follow-up UT Inspection" },
  { particulars: "Remaining Life of Tank (Minimum)" },
];

/** Locked labels that were renamed at some point — saved blobs carrying the
    old label are migrated to the new one (values preserved). */
const TANK_RLA_STATUS_LABEL_MIGRATIONS: ReadonlyArray<{ from: string; to: string }> = [
  { from: "remaining life of tank", to: "Remaining Life of Tank (Minimum)" },
];

/** Default nozzle identifiers offered in the dropdown — Custom allows any
    typed identifier (N6A, N6B …). */
export const TANK_RLA_NOZZLE_NUMBERS: readonly string[] = ["N1", "N2", "N3", "N4"];

export const TANK_RLA_NOZZLE_DESCRIPTIONS: readonly string[] = [
  "Inlet",
  "Outlet",
  "Drain",
  "Vent",
  "Overflow",
  "Manhole",
  "Sampling Connection",
  "Pressure Transmitter",
  "Level Transmitter",
  "Recirculation",
  "Spare",
  "Backwash Connection",
];

/** Nominal nozzle sizes in INCHES ONLY — labels carry the ″ symbol that is
    shown verbatim in the editor and the PDF. Fractional and whole-inch
    standard NPS sizes. */
export const TANK_RLA_NOZZLE_SIZES: readonly string[] = [
  "½″", "¾″", "1″", "1¼″", "1½″", "2″", "2½″", "3″", "3½″", "4″", "5″", "6″",
  "8″", "10″", "12″", "14″", "16″", "18″", "20″", "24″", "30″", "36″",
];

export const TANK_RLA_NOZZLE_SCHEDULES: readonly string[] = [
  // Standard schedules incl. stainless 5S / 10S variants (client spec).
  // Existing saved rows keep their stored text — the dropdown simply stops
  // offering options that are no longer listed.
  "Sch. 5", "Sch. 5S", "Sch. 10", "Sch. 10S", "Sch. 20", "Sch. 30",
  "Sch. 40", "Sch. 40S", "Sch. 60", "Sch. 80", "Sch. 80S",
  "Sch. 100", "Sch. 120", "Sch. 140", "Sch. 160", "STD", "XS", "XXS",
];

export const TANK_RLA_PRESSURE_UNITS: readonly string[] = ["bar", "kg/cm²", "MPa", "kPa"];

/** Corrosion Allowance dropdown — "1 mm" is the DEFAULT value. */
export const TANK_RLA_CA_DEFAULT = "1 mm";

/** Joint Efficiency dropdown — "1.0" is the DEFAULT value. */
export const TANK_RLA_JE_DEFAULT = "1.0";

// ── Tank Technical Data dropdown catalogues (each paired with a Custom …
//    option handled in the editor via TANK_RLA_DATA_CUSTOM) ──

export const TANK_RLA_TANK_TYPE_OPTIONS: readonly string[] = [
  "Vertical Cylindrical",
  "Horizontal Cylindrical",
  "Spherical",
  "Rectangular",
];

export const TANK_RLA_ROOF_TYPE_OPTIONS: readonly string[] = [
  "Fixed Cone Roof",
  "Fixed Dome Roof",
  "Umbrella Roof",
  "External Floating Roof",
  "Internal Floating Roof",
  "Open Top",
];

export const TANK_RLA_FOUNDATION_TYPE_OPTIONS: readonly string[] = [
  "Civil (Earth)",
  "RCC Ring Wall",
  "RCC Pad",
  "Pile Foundation",
];

export const TANK_RLA_ASSET_POSITION_OPTIONS: readonly string[] = [
  "Vertical",
  "Horizontal",
  "Inclined",
];

export const TANK_RLA_DESIGN_CODE_OPTIONS: readonly string[] = [
  "API 650",
  "API 653",
  "API 620",
  "IS 803",
  "BS 2654",
];

export const TANK_RLA_APPLICABLE_STANDARD_OPTIONS: readonly string[] = [
  "API 650, 8.3.1 and 8.3.2 & Annex U",
  "ASME Sec-V, Art. 4",
  "API 653",
];

export const TANK_RLA_EDITION_OPTIONS: readonly string[] = ["2018", "2021", "2024"];

/** Tank Dimension unit — metres is the DEFAULT. */
export const TANK_RLA_DIMENSION_UNIT_OPTIONS: readonly string[] = ["m", "ft", "mm"];
export const TANK_RLA_DIMENSION_UNIT_DEFAULT = "m";

// ── Row / block helpers ──

function rid(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

export function defaultTankRlaCertFields(): TankRlaCertField[] {
  return TANK_RLA_CERT_DEFAULT_FIELDS.map((f) => ({
    id: rid("cf"),
    label: f.label,
    value: "",
    locked: true,
  }));
}

export function defaultTankRlaStatusRows(): TankRlaStatusRow[] {
  return TANK_RLA_STATUS_DEFAULT_ROWS.map((r) => ({
    id: rid("sr"),
    particulars: r.particulars,
    details: "",
    locked: true,
  }));
}

export function defaultTankRlaTechShells(): TankRlaTechShell[] {
  return [1, 2, 3].map((n) => ({ id: rid("sh"), label: `Shell ${n}`, thickness: "" }));
}

export function newTankRlaTechShell(existing: TankRlaTechShell[]): TankRlaTechShell {
  // Sequential numbering continues past removals — the new shell is always
  // Shell (highest existing number + 1), never colliding with a removed one.
  let max = 0;
  for (const s of existing) {
    const m = /^Shell\s*(\d+)$/i.exec(String(s.label ?? "").trim());
    if (m) max = Math.max(max, Number(m[1]));
  }
  return { id: rid("sh"), label: `Shell ${max + 1}`, thickness: "" };
}

export function newTankRlaNozzleRow(): TankRlaNozzleRow {
  return {
    id: rid("nz"),
    nozzleNo: "",
    description: "",
    descriptionCustom: "",
    size: "",
    sizeCustom: "",
    schedule: "",
    scheduleCustom: "",
    thickness: "",
  };
}

// ── UT shell factories ──

/** Regenerate shell labels sequentially from position — after any add or
    remove the shells are always "Shell 1" … "Shell N". */
export function renumberUtShells(shells: TankRlaUtShell[]): TankRlaUtShell[] {
  return shells.map((s, i) => ({ ...s, label: `Shell ${i + 1}` }));
}

export function defaultTankRlaUtShells(count: number): TankRlaUtShell[] {
  return Array.from({ length: count }, () => ({
    id: rid("ut"),
    label: "",
    nominalThickness: "",
    locations: defaultUtLocations(),
    rows: [defaultUtReadingRow(TANK_RLA_UT_LOCATIONS)],
    removedLocations: [],
    removedRows: [],
    individualHeightM: "",
    allowableStressSd: "",
    initialThicknessMm: "",
    timeBetweenYrs: "",
    bottomElevationM: "",
    allowableStressS: "",
  }));
}

export function newTankRlaUtShell(locationCount: number): TankRlaUtShell {
  return {
    id: rid("ut"),
    label: "",
    nominalThickness: "",
    locations: defaultUtLocations(),
    rows: [defaultUtReadingRow(TANK_RLA_UT_LOCATIONS)],
    removedLocations: [],
    removedRows: [],
    individualHeightM: "",
    allowableStressSd: "",
    initialThicknessMm: "",
    timeBetweenYrs: "",
    bottomElevationM: "",
    allowableStressS: "",
  };
}

export function newTankRlaProofSection(): TankRlaProofSection {
  return { id: rid("ps"), heading: "", body: "" };
}

export function newTankRlaNozzleUt(): TankRlaNozzleUt {
  return {
    id: rid("nzut"),
    sourceNozzleId: "",
    nozzleNo: "",
    description: "",
    size: "",
    schedule: "",
    nominalThicknessMm: "",
    readings: { at12: "", at3: "", at6: "", at9: "" },
  };
}

export const TANK_RLA_UT_LOCATIONS = 8;

export function defaultUtLocations(): string[] {
  return Array.from({ length: TANK_RLA_UT_LOCATIONS }, (_, i) => `Loc-${i + 1}`);
}

export function defaultUtReadingRow(locationCount: number): TankRlaUtReadingRow {
  return { id: rid("utr"), distance: "", readings: Array.from({ length: locationCount }, () => "") };
}

export function newTankRlaUtReadingRow(locationCount: number): TankRlaUtReadingRow {
  return defaultUtReadingRow(locationCount);
}

export function newTankRlaStatusRow(): TankRlaStatusRow {
  return { id: rid("sr"), particulars: "", details: "", locked: false };
}

export function newTankRlaCertField(): TankRlaCertField {
  return { id: rid("cf"), label: "", value: "", locked: false };
}

export function defaultTankRlaSignature(): TankRlaSignatureBlock {
  return {
    inspectorName: "",
    designation: "",
    certificateNumber: "",
    signaturePath: null,
    stampPath: null,
    sigScale: 1,
    stampScale: 1,
  };
}

export function defaultTankRlaData(): TankRlaData {
  return {
    certification: {
      dateOfCertification: "",
      infoFields: defaultTankRlaCertFields(),
      body: "",
    },
    status: {
      statement: "",
      rows: defaultTankRlaStatusRows(),
    },
    signature: defaultTankRlaSignature(),
    tech: {
      tankNumber: "",
      tankDescription: "",
      tankCapacity: "",
      fluidHandled: "",
      moc: "",
      corrosionAllowance: TANK_RLA_CA_DEFAULT,
      corrosionAllowanceCustom: "",
      jointEfficiency: TANK_RLA_JE_DEFAULT,
      jointEfficiencyCustom: "",
      designPressure: "",
      designPressureUnit: "bar",
      operatingPressure: "",
      operatingPressureUnit: "bar",
      designTemperature: "",
      operatingTemperature: "",
      tankOuterDiameter: "",
      tankHeight: "",
      dimensionUnit: TANK_RLA_DIMENSION_UNIT_DEFAULT,
      shellThicknesses: defaultTankRlaTechShells(),
      roofThickness: "",
      bottomPlateThickness: "",
      specificGravity: "",
      designLiquidLevel: "",
      maxLiquidLevel: "",
      tankType: "",
      tankTypeCustom: "",
      roofType: "",
      roofTypeCustom: "",
      foundationType: "",
      foundationTypeCustom: "",
      assetPosition: "",
      assetPositionCustom: "",
      applicableDesignStandard: "",
      applicableDesignStandardCustom: "",
      designStandardEdition: "",
      designStandardEditionCustom: "",
      designCode: "",
      designCodeCustom: "",
    },
    nozzles: [],
    utShells: defaultTankRlaUtShells(3),
    drawingOrder: [],
    rlaProofSections: [],
    nozzleProofSections: [],
    nozzleUt: [],
    bottomPlateRegion: "",
    utmProofSourceId: "",
  };
}

// ── Normalizer ──

/** Accept only stored tank-rla image paths (absolute or storage-relative). */
function safeImagePath(v: unknown): string | null {
  const s = String(v ?? "");
  if (s.length < 512 && (s.includes("/storage/tank-rla/") || s.startsWith("storage/tank-rla/"))) return s;
  return null;
}

function str(v: unknown, cap: number): string {
  return String(v ?? "").slice(0, cap);
}

function clampScale(v: unknown): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return 1;
  return Math.min(1.6, Math.max(0.3, Math.round(n * 100) / 100));
}

function normCertFields(v: unknown): TankRlaCertField[] {
  if (!Array.isArray(v)) return defaultTankRlaCertFields();
  const rows = v.slice(0, 60).map((r) => {
    const o = (r ?? {}) as Record<string, unknown>;
    const locked = o.locked === true;
    return {
      id: str(o.id, 60) || rid("cf"),
      label: locked ? str(o.label, 160) : str(o.label, 160),
      value: str(o.value, 400),
      locked,
    };
  });
  // The default fields can never be lost: rebuild the locked rows in the
  // canonical default order (values of still-present rows are preserved by
  // label) and re-append any default label that is missing entirely.
  const userRows = rows.filter((r) => !r.locked);
  const lockedByLabel = new Map<string, TankRlaCertField>();
  for (const r of rows) {
    if (r.locked && !lockedByLabel.has(r.label.toLowerCase())) lockedByLabel.set(r.label.toLowerCase(), r);
  }
  const rebuilt: TankRlaCertField[] = TANK_RLA_CERT_DEFAULT_FIELDS.map((d) => {
    const existing = lockedByLabel.get(d.label.toLowerCase());
    return existing ?? { id: rid("cf"), label: d.label, value: "", locked: true };
  });
  return [...rebuilt, ...userRows];
}

function normStatusRows(v: unknown): TankRlaStatusRow[] {
  if (!Array.isArray(v)) return defaultTankRlaStatusRows();
  const rows = v.slice(0, 80).map((r) => {
    const o = (r ?? {}) as Record<string, unknown>;
    const locked = o.locked === true;
    let particulars = str(o.particulars, 200);
    // Migrate renamed default rows (values preserved).
    if (locked) {
      const m = TANK_RLA_STATUS_LABEL_MIGRATIONS.find((x) => x.from === particulars.toLowerCase());
      if (m) particulars = m.to;
    }
    return {
      id: str(o.id, 60) || rid("sr"),
      particulars,
      details: str(o.details, 600),
      locked,
    };
  });
  const userRows = rows.filter((r) => !r.locked);
  const lockedByLabel = new Map<string, TankRlaStatusRow>();
  for (const r of rows) {
    if (r.locked && !lockedByLabel.has(r.particulars.toLowerCase())) lockedByLabel.set(r.particulars.toLowerCase(), r);
  }
  const rebuilt: TankRlaStatusRow[] = TANK_RLA_STATUS_DEFAULT_ROWS.map((d) => {
    const existing = lockedByLabel.get(d.particulars.toLowerCase());
    return existing ?? { id: rid("sr"), particulars: d.particulars, details: "", locked: true };
  });
  return [...rebuilt, ...userRows];
}

function normShells(v: unknown): TankRlaTechShell[] {
  if (!Array.isArray(v)) return defaultTankRlaTechShells();
  const rows = v.slice(0, 40).map((r, i) => {
    const o = (r ?? {}) as Record<string, unknown>;
    return {
      id: str(o.id, 60) || rid("sh"),
      // Sequential numbering is maintained from position after any change.
      label: `Shell ${i + 1}`,
      thickness: str(o.thickness, 40),
    };
  });
  return rows.length ? rows : defaultTankRlaTechShells();
}

function normUtShells(v: unknown, shellCount: number): TankRlaUtShell[] {
  const one = (r: unknown): TankRlaUtShell => {
    const o = (r ?? {}) as Record<string, unknown>;
    const locations = Array.isArray(o.locations)
      ? o.locations.slice(0, 60).map((x) => str(x, 60)).filter(Boolean)
      : defaultUtLocations();
    const locCount = locations.length || defaultUtLocations().length;
    const rows = Array.isArray(o.rows)
      ? o.rows.slice(0, 200).map((rr) => {
          const ro = (rr ?? {}) as Record<string, unknown>;
          const readings = Array.isArray(ro.readings)
            ? ro.readings.slice(0, 60).map((x) => str(x, 40))
            : [];
          // Keep the readings grid in step with the location count.
          while (readings.length < locCount) readings.push("");
          return {
            id: str(ro.id, 60) || rid("utr"),
            distance: str(ro.distance, 200),
            readings: readings.slice(0, locCount),
          };
        })
      : [defaultUtReadingRow(locCount)];
    const removedLocations = Array.isArray(o.removedLocations)
      ? o.removedLocations.slice(0, 60).map((x) => {
          const ro = (x ?? {}) as Record<string, unknown>;
          return {
            id: str(ro.id, 60) || rid("rloc"),
            label: str(ro.label, 60),
            readings: Array.isArray(ro.readings)
              ? ro.readings.slice(0, 200).map((y) => str(y, 40))
              : [],
          };
        }).filter((x) => x.label)
      : [];
    const removedRows = Array.isArray(o.removedRows)
      ? o.removedRows.slice(0, 200).map((x) => {
          const ro = (x ?? {}) as Record<string, unknown>;
          const readings = Array.isArray(ro.readings)
            ? ro.readings.slice(0, 60).map((y) => str(y, 40))
            : [];
          return {
            id: str(ro.id, 60) || rid("utr"),
            distance: str(ro.distance, 200),
            readings,
          };
        })
      : [];
    return {
      id: str(o.id, 60) || rid("ut"),
      label: str(o.label, 60),
      nominalThickness: str(o.nominalThickness, 40),
      locations: locations.length ? locations : defaultUtLocations(),
      rows: rows.length ? rows : [defaultUtReadingRow(locCount)],
      removedLocations,
      removedRows,
      individualHeightM: str(o.individualHeightM, 40),
      allowableStressSd: str(o.allowableStressSd, 40),
      initialThicknessMm: str(o.initialThicknessMm, 40),
      timeBetweenYrs: str(o.timeBetweenYrs, 40),
      bottomElevationM: str(o.bottomElevationM, 40),
      allowableStressS: str(o.allowableStressS, 40),
    };
  };
  const list = Array.isArray(v) ? v.slice(0, 40).map(one) : [];
  // The UT shell list always mirrors the Tank Technical Data shell list.
  const result: TankRlaUtShell[] = [];
  for (let i = 0; i < shellCount; i++) {
    result.push(list[i] ?? { ...newTankRlaUtShell(TANK_RLA_UT_LOCATIONS), id: rid("ut") });
  }
  return renumberUtShells(result);
}

function normNozzleRows(v: unknown): TankRlaNozzleRow[] {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 80).map((r) => {
    const o = (r ?? {}) as Record<string, unknown>;
    return {
      id: str(o.id, 60) || rid("nz"),
      nozzleNo: str(o.nozzleNo, 40),
      description: str(o.description, 160),
      descriptionCustom: str(o.descriptionCustom, 160),
      size: str(o.size, 40),
      sizeCustom: str(o.sizeCustom, 40),
      schedule: str(o.schedule, 80),
      scheduleCustom: str(o.scheduleCustom, 80),
      thickness: str(o.thickness, 40),
    };
  });
}

/** Joint-efficiency validity — a numerical efficiency in (0, 1].
    Returns null when blank (nothing entered yet). */
export function tankRlaJointEfficiencyError(v: string): string | null {
  const s = String(v ?? "").trim();
  if (s === "") return null;
  if (!/^\d*\.?\d+$/.test(s)) return "Enter a numerical value (e.g. 0.85 or 1.0)";
  const n = Number(s);
  if (!(n > 0) || n > 1) return "Joint Efficiency must be greater than 0 and at most 1.0";
  return null;
}

/** Normalize a saved tankRlaData JSON string (or object) into the typed
    shape — malformed input falls back to defaults section by section. */
export function normalizeTankRlaData(input: unknown): TankRlaData {
  let o: Record<string, unknown> = {};
  if (typeof input === "string") {
    if (input.trim() === "") return defaultTankRlaData();
    try {
      o = (JSON.parse(input) ?? {}) as Record<string, unknown>;
    } catch {
      return defaultTankRlaData();
    }
  } else if (input && typeof input === "object") {
    o = input as Record<string, unknown>;
  }
  const base = defaultTankRlaData();

  const cert = (o.certification ?? {}) as Record<string, unknown>;
  base.certification = {
    dateOfCertification: str(cert.dateOfCertification, 40),
    infoFields: normCertFields(cert.infoFields),
    body: str(cert.body, 200000),
  };

  const status = (o.status ?? {}) as Record<string, unknown>;
  base.status = {
    statement: str(status.statement, 4000),
    rows: normStatusRows(status.rows),
  };

  const sig = (o.signature ?? {}) as Record<string, unknown>;
  base.signature = {
    inspectorName: str(sig.inspectorName, 120),
    designation: str(sig.designation, 120),
    certificateNumber: str(sig.certificateNumber, 120),
    signaturePath: safeImagePath(sig.signaturePath),
    stampPath: safeImagePath(sig.stampPath),
    sigScale: clampScale(sig.sigScale),
    stampScale: clampScale(sig.stampScale),
  };

  const tech = (o.tech ?? {}) as Record<string, unknown>;
  const t = base.tech;
  t.tankNumber = str(tech.tankNumber, 200);
  t.tankDescription = str(tech.tankDescription, 400);
  t.tankCapacity = str(tech.tankCapacity, 120);
  t.fluidHandled = str(tech.fluidHandled, 200);
  t.moc = str(tech.moc, 200);
  t.corrosionAllowance = str(tech.corrosionAllowance, 80) || TANK_RLA_CA_DEFAULT;
  t.corrosionAllowanceCustom = str(tech.corrosionAllowanceCustom, 80);
  t.jointEfficiency = str(tech.jointEfficiency, 80) || TANK_RLA_JE_DEFAULT;
  t.jointEfficiencyCustom = str(tech.jointEfficiencyCustom, 80);
  t.designPressure = str(tech.designPressure, 80);
  t.designPressureUnit = str(tech.designPressureUnit, 40) || "bar";
  t.operatingPressure = str(tech.operatingPressure, 80);
  t.operatingPressureUnit = str(tech.operatingPressureUnit, 40) || "bar";
  t.designTemperature = str(tech.designTemperature, 80);
  t.operatingTemperature = str(tech.operatingTemperature, 80);
  t.tankOuterDiameter = str(tech.tankOuterDiameter, 120);
  t.tankHeight = str(tech.tankHeight, 120);
  t.dimensionUnit = str(tech.dimensionUnit, 10) || TANK_RLA_DIMENSION_UNIT_DEFAULT;
  t.shellThicknesses = normShells(tech.shellThicknesses);
  t.roofThickness = str(tech.roofThickness, 80);
  t.bottomPlateThickness = str(tech.bottomPlateThickness, 80);
  t.specificGravity = str(tech.specificGravity, 80);
  t.designLiquidLevel = str(tech.designLiquidLevel, 80);
  t.maxLiquidLevel = str(tech.maxLiquidLevel, 80);
  t.tankType = str(tech.tankType, 200);
  t.tankTypeCustom = str(tech.tankTypeCustom, 200);
  t.roofType = str(tech.roofType, 200);
  t.roofTypeCustom = str(tech.roofTypeCustom, 200);
  t.foundationType = str(tech.foundationType, 200);
  t.foundationTypeCustom = str(tech.foundationTypeCustom, 200);
  // Legacy blobs stored Asset Position / Design Code as plain free text —
  // move an unmatched non-empty value into its Custom slot.
  const migrateDropdown = (value: unknown, custom: unknown, options: readonly string[]): [string, string] => {
    const v = str(value, 200);
    const c = str(custom, 200);
    if (!v || v === TANK_RLA_DATA_CUSTOM) return [v, c];
    if (options.includes(v)) return [v, c];
    return [TANK_RLA_DATA_CUSTOM, c || v];
  };
  [t.assetPosition, t.assetPositionCustom] = migrateDropdown(tech.assetPosition, tech.assetPositionCustom, TANK_RLA_ASSET_POSITION_OPTIONS);
  [t.tankType, t.tankTypeCustom] = migrateDropdown(tech.tankType, tech.tankTypeCustom, TANK_RLA_TANK_TYPE_OPTIONS);
  [t.roofType, t.roofTypeCustom] = migrateDropdown(tech.roofType, tech.roofTypeCustom, TANK_RLA_ROOF_TYPE_OPTIONS);
  [t.foundationType, t.foundationTypeCustom] = migrateDropdown(tech.foundationType, tech.foundationTypeCustom, TANK_RLA_FOUNDATION_TYPE_OPTIONS);
  [t.applicableDesignStandard, t.applicableDesignStandardCustom] = migrateDropdown(tech.applicableDesignStandard, tech.applicableDesignStandardCustom, TANK_RLA_APPLICABLE_STANDARD_OPTIONS);
  [t.designStandardEdition, t.designStandardEditionCustom] = migrateDropdown(tech.designStandardEdition, tech.designStandardEditionCustom, TANK_RLA_EDITION_OPTIONS);
  [t.designCode, t.designCodeCustom] = migrateDropdown(tech.designCode, tech.designCodeCustom, TANK_RLA_DESIGN_CODE_OPTIONS);

  base.nozzles = normNozzleRows(o.nozzles);
  base.utShells = normUtShells(o.utShells, base.tech.shellThicknesses.length);
  base.drawingOrder = Array.isArray(o.drawingOrder)
    ? o.drawingOrder.slice(0, 60).map((x) => str(x, 60)).filter(Boolean)
    : [];

  const normProofSections = (v: unknown): TankRlaProofSection[] => {
    if (!Array.isArray(v)) return [];
    return v.slice(0, 200).map((r) => {
      const ro = (r ?? {}) as Record<string, unknown>;
      return {
        id: str(ro.id, 60) || rid("ps"),
        heading: str(ro.heading, 300),
        body: str(ro.body, 200000),
      };
    });
  };
  base.rlaProofSections = normProofSections(o.rlaProofSections);
  base.nozzleProofSections = normProofSections(o.nozzleProofSections);

  base.nozzleUt = Array.isArray(o.nozzleUt)
    ? o.nozzleUt.slice(0, 200).map((r) => {
        const ro = (r ?? {}) as Record<string, unknown>;
        const rd = (ro.readings ?? {}) as Record<string, unknown>;
        return {
          id: str(ro.id, 60) || rid("nzut"),
          sourceNozzleId: str(ro.sourceNozzleId, 60),
          nozzleNo: str(ro.nozzleNo, 40),
          description: str(ro.description, 160),
          size: str(ro.size, 40),
          schedule: str(ro.schedule, 80),
          nominalThicknessMm: str(ro.nominalThicknessMm, 40),
          readings: {
            at12: str(rd.at12, 40),
            at3: str(rd.at3, 40),
            at6: str(rd.at6, 40),
            at9: str(rd.at9, 40),
          },
        };
      })
    : [];
  base.bottomPlateRegion = str(o.bottomPlateRegion, 200000);
  base.utmProofSourceId = str(o.utmProofSourceId, 60);
  return base;
}

/** Resolve the Corrosion Allowance display value ("1 mm" default or the
    custom text with its unit). */
export function tankRlaCADisplay(tech: Pick<TankRlaTechData, "corrosionAllowance" | "corrosionAllowanceCustom">): string {
  if (tech.corrosionAllowance === TANK_RLA_DATA_CUSTOM) {
    const c = String(tech.corrosionAllowanceCustom ?? "").trim();
    if (!c) return "—";
    return /mm/i.test(c) ? c : `${c} mm`;
  }
  return tech.corrosionAllowance || TANK_RLA_CA_DEFAULT;
}

/** Resolve the Joint Efficiency display value ("1.0" default or custom). */
export function tankRlaJEDisplay(tech: Pick<TankRlaTechData, "jointEfficiency" | "jointEfficiencyCustom">): string {
  if (tech.jointEfficiency === TANK_RLA_DATA_CUSTOM) {
    const c = String(tech.jointEfficiencyCustom ?? "").trim();
    return c || "—";
  }
  return tech.jointEfficiency || TANK_RLA_JE_DEFAULT;
}

/** Nozzle display helpers — Custom resolves to its typed free text. */
export function tankRlaNozzleDisplay(value: string, custom: string): string {
  if (value === TANK_RLA_DATA_CUSTOM) return String(custom ?? "").trim() || "—";
  return String(value ?? "").trim() || "—";
}

// ── UT Thickness Measurement calculations (shared editor / PDF / Word) ──

/** Parse a numeric field — returns null for blank or non-numeric input. */
export function utNumeric(v: unknown): number | null {
  const s = String(v ?? "").trim().replace(",", ".");
  if (s === "" || !/^\d*\.?\d+$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Minimum of the valid readings entered in ONE scanning location across
    all measurement rows. Blanks / invalid entries are ignored. */
export function utLocationMinT(shell: Pick<TankRlaUtShell, "rows">, locIdx: number): number | null {
  let min: number | null = null;
  for (const row of shell.rows) {
    const n = utNumeric(row.readings?.[locIdx]);
    if (n !== null && (min === null || n < min)) min = n;
  }
  return min;
}

/** Overall minimum measured thickness of a shell UT table (all locations,
    all rows) — the "Observed Min. Thickness" for the UT Summary. */
export function utShellOverallMin(shell: Pick<TankRlaUtShell, "rows">): number | null {
  let min: number | null = null;
  for (const row of shell.rows) {
    for (const r of row.readings ?? []) {
      const n = utNumeric(r);
      if (n !== null && (min === null || n < min)) min = n;
    }
  }
  return min;
}

/** Percentage wall loss = ((nominal − minimum) / nominal) × 100.
    Negative results (measured thicker than nominal) are kept as-is.
    Returns null when the nominal is missing/invalid or ≤ 0 (division by
    zero is never computed) or the minimum is missing. */
export function utWallLossPct(nominal: string | number | null | undefined, minT: number | null): number | null {
  const nom = typeof nominal === "number" ? nominal : utNumeric(nominal);
  if (nom === null || nom <= 0 || minT === null) return null;
  return ((nom - minT) / nom) * 100;
}

/** Sensible rounded display for calculated values — up to 2 decimals,
    trailing zeros stripped (5.00 → "5", 5.25 → "5.25"). */
export function utFormatNum(n: number | null, dp = 2): string {
  if (n === null || !Number.isFinite(n)) return "—";
  const rounded = Math.round(n * 10 ** dp) / 10 ** dp;
  if (Object.is(rounded, -0)) return "0";
  return String(rounded);
}

export interface TankRlaUtSummaryRow {
  shellLabel: string;
  /** Fetched from tech.tankOuterDiameter. */
  shellDiaM: string;
  /** Fetched from tech.tankHeight. */
  totalShellHeightM: string;
  /** Manually entered individual shell height (m). */
  individualHeightM: string;
  /** Cumulative — bottom of this shell above the bottom base plate (m). */
  bottomLevelM: string;
  /** bottomLevel + individualHeight (m). */
  heightFromBottomM: string;
  /** Fetched from tech.shellThicknesses. */
  nominalThicknessMm: string;
  /** Minimum measured thickness from the shell UT table (mm). */
  observedMinT: string;
  /** Wall loss from the shell UT table (%). */
  wallLossPct: string;
}

/** Build the UT Summary rows — every value that is already available
    elsewhere is fetched automatically; nothing is asked twice. */
export function utSummaryRows(data: Pick<TankRlaData, "tech" | "utShells">): TankRlaUtSummaryRow[] {
  const { tech, utShells } = data;
  const dia = String(tech.tankOuterDiameter ?? "").trim();
  const totalH = String(tech.tankHeight ?? "").trim();
  // Cumulative bottom levels — Shell 1 sits on the bottom base plate.
  let cum = 0;
  let sawHeight = false;
  return utShells.map((shell, i) => {
    const indRaw = String(shell.individualHeightM ?? "").trim();
    const ind = utNumeric(indRaw);
    let bottomLevel: number | null = null;
    let heightFromBottom: number | null = null;
    if (ind !== null) {
      sawHeight = true;
      bottomLevel = cum;
      heightFromBottom = cum + ind;
      cum += ind;
    } else if (sawHeight) {
      // A later shell with no height: keep the running sum visible.
      bottomLevel = cum;
    } else if (i === 0) {
      bottomLevel = 0;
    }
    const techNom = tech.shellThicknesses[i]?.thickness?.trim() || "";
    const minT = utShellOverallMin(shell);
    const loss = utWallLossPct(shell.nominalThickness, minT);
    return {
      shellLabel: `Shell ${i + 1}`,
      shellDiaM: dia,
      totalShellHeightM: totalH,
      individualHeightM: indRaw,
      bottomLevelM: utFormatNum(bottomLevel),
      heightFromBottomM: utFormatNum(heightFromBottom),
      nominalThicknessMm: techNom,
      observedMinT: minT === null ? "—" : utFormatNum(minT),
      wallLossPct: loss === null ? "—" : `${utFormatNum(loss)}%`,
    };
  });
}

/** Validation warning when the individual shell heights do not add up to
    the Tank Height from Tank Technical Data. Never silently corrects. */
export function utHeightMismatchWarning(data: Pick<TankRlaData, "tech" | "utShells">): string | null {
  const total = utNumeric(data.tech.tankHeight);
  if (total === null) return null;
  let sum = 0;
  let any = false;
  for (const shell of data.utShells) {
    const ind = utNumeric(shell.individualHeightM);
    if (ind !== null) {
      any = true;
      sum += ind;
    }
  }
  if (!any) return null;
  const roundedSum = Math.round(sum * 100) / 100;
  if (Math.abs(roundedSum - total) > 0.01) {
    return `The individual shell heights total ${utFormatNum(roundedSum)} m, which does not match the Tank Height of ${utFormatNum(total)} m entered in Tank Technical Data. Please verify the values.`;
  }
  return null;
}

// ── Shell 1-N calculation tables (Minimum Required Thickness · Corrosion
//    Rate & RLA · Safe Filling Height) — shared by the editor, the PDF and
//    the Word generator. Every fetched/calculated value is a number→string
//    conversion of stored data; manual inputs are echoed verbatim. When a
//    required input is missing the dependent result is "—" (never invented).

/** Corrosion Allowance as a number (mm) — parses the stored "1 mm" default
    or the Custom free text ("0.5", "0.5 mm"). Returns null when blank. */
export function tankRlaCANumber(
  tech: Pick<TankRlaTechData, "corrosionAllowance" | "corrosionAllowanceCustom">,
): number | null {
  const raw = tech.corrosionAllowance === TANK_RLA_DATA_CUSTOM
    ? tech.corrosionAllowanceCustom
    : tech.corrosionAllowance;
  const m = /-?\d+(?:\.\d+)?/.exec(String(raw ?? "").trim().replace(",", "."));
  return m ? Number(m[0]) : null;
}

export interface TankRlaMinThicknessRow {
  shellLabel: string;
  /** Diameter D (m) — fetched from tech.tankOuterDiameter. */
  diameterM: string;
  /** Height H (m) — shell height from bottom (cumulative UT Summary value). */
  heightFromBottomM: string;
  /** Specific Gravity G — fetched from tech.specificGravity. */
  specificGravity: string;
  /** Allowable Stress Sd (N/mm²) — manually entered. */
  allowableStressSd: string;
  /** Corrosion Allowance CA (mm) — fetched from Tank Technical Data. */
  corrosionAllowanceMm: string;
  /** td = 4.9·D·(H − 0.3)·G / Sd + CA (mm) — calculated. */
  tdMm: string;
  /** tmin = max(td, 2.5 mm) — calculated. */
  tminMm: string;
  /** Design / Nominal thickness (mm) — fetched from tech.shellThicknesses. */
  nominalThicknessMm: string;
}

/** Minimum Required Thickness rows — one per shell, in shell order. */
export function tankRlaMinThicknessRows(data: Pick<TankRlaData, "tech" | "utShells">): TankRlaMinThicknessRow[] {
  const summary = utSummaryRows(data);
  const ca = tankRlaCANumber(data.tech);
  return data.utShells.map((shell, i) => {
    const s = summary[i];
    const D = utNumeric(data.tech.tankOuterDiameter);
    const H = utNumeric(s?.heightFromBottomM);
    const G = utNumeric(data.tech.specificGravity);
    const Sd = utNumeric(shell.allowableStressSd);
    let td: number | null = null;
    if (D !== null && H !== null && G !== null && Sd !== null && Sd > 0 && H - 0.3 > 0 && ca !== null) {
      td = (4.9 * D * (H - 0.3) * G) / Sd + ca;
    }
    const tmin = td !== null ? Math.max(td, 2.5) : null;
    return {
      shellLabel: `Shell ${i + 1}`,
      diameterM: D === null ? "—" : utFormatNum(D),
      heightFromBottomM: s?.heightFromBottomM ?? "—",
      specificGravity: G === null ? "—" : utFormatNum(G),
      allowableStressSd: String(shell.allowableStressSd ?? "").trim() || "—",
      corrosionAllowanceMm: ca === null ? "—" : utFormatNum(ca),
      tdMm: utFormatNum(td),
      tminMm: utFormatNum(tmin),
      nominalThicknessMm: String(data.tech.shellThicknesses[i]?.thickness ?? "").trim() || "—",
    };
  });
}

export interface TankRlaCorrosionRow {
  shellLabel: string;
  diameterM: string;
  heightFromBottomM: string;
  /** Initial (previous inspection) thickness (mm) — manual. */
  initialThicknessMm: string;
  /** Actual thickness (mm) — the shell's observed minimum from its UT table. */
  actualThicknessMm: string;
  /** Minimum required thickness (mm) — from the Minimum Required table. */
  minRequiredMm: string;
  /** Time between the two measurements (years) — manual. */
  timeBetweenYrs: string;
  /** Corrosion Rate LT = (t_initial − t_actual) / Δt (mm/year) — calculated. */
  corrosionRateMmYr: string;
  /** Remaining Life = (t_actual − tmin) / Corrosion Rate (years) — calculated. */
  remainingLifeYrs: string;
}

/** Corrosion Rate & RLA rows — one per shell. Previous-inspection inputs
    that are missing keep the rate / life unavailable ("—"). */
export function tankRlaCorrosionRows(data: Pick<TankRlaData, "tech" | "utShells">): TankRlaCorrosionRow[] {
  const minRows = tankRlaMinThicknessRows(data);
  return data.utShells.map((shell, i) => {
    const s = utSummaryRows(data)[i];
    const minRow = minRows[i];
    const tInitial = utNumeric(shell.initialThicknessMm);
    const tActual = utShellOverallMin(shell);
    const dt = utNumeric(shell.timeBetweenYrs);
    const tmin = utNumeric(minRow?.tminMm);
    let rate: number | null = null;
    if (tInitial !== null && tActual !== null && dt !== null && dt > 0) {
      rate = (tInitial - tActual) / dt;
    }
    let life: number | null = null;
    if (rate !== null && tActual !== null && tmin !== null && rate > 0) {
      life = (tActual - tmin) / rate;
    }
    return {
      shellLabel: `Shell ${i + 1}`,
      diameterM: minRow?.diameterM ?? "—",
      heightFromBottomM: s?.heightFromBottomM ?? "—",
      initialThicknessMm: String(shell.initialThicknessMm ?? "").trim() || "—",
      actualThicknessMm: tActual === null ? "—" : utFormatNum(tActual),
      minRequiredMm: minRow?.tminMm ?? "—",
      timeBetweenYrs: String(shell.timeBetweenYrs ?? "").trim() || "—",
      corrosionRateMmYr: utFormatNum(rate),
      remainingLifeYrs: utFormatNum(life),
    };
  });
}

export interface TankRlaSafeFillingRow {
  shellLabel: string;
  diameterM: string;
  /** Nominal thickness (mm) — fetched from tech.shellThicknesses. */
  nominalThicknessMm: string;
  /** Minimum thickness (mm) — the shell's observed minimum from its UT table. */
  minThicknessMm: string;
  /** Bottom Elevation (m) — manually entered. */
  bottomElevationM: string;
  /** Allowable Stress S (N/mm²) — manually entered. */
  allowableStressS: string;
  /** Specific Gravity G — fetched from Tank Technical Data. */
  specificGravity: string;
  /** Joint Efficiency E — fetched from Tank Technical Data. */
  jointEfficiency: string;
  /** Course Height = (S·E·t) / (4.9·D·G) + 0.3 (m, t = nominal in mm) — calculated. */
  courseHeightM: string;
  /** Allowable Liquid Level = Course Height + Bottom Elevation (m) — calculated. */
  allowableLiquidLevelM: string;
  /** Design Liquid Level (m) — fetched from Tank Technical Data. */
  designLiquidLevelM: string;
  /** "Safe" when the design level sits at/below the allowable level. */
  result: string;
}

/** Safe Filling Height rows — one per shell, in shell order. */
export function tankRlaSafeFillingRows(data: Pick<TankRlaData, "tech" | "utShells">): TankRlaSafeFillingRow[] {
  const je = Number(tankRlaJEDisplay(data.tech));
  const designLevel = utNumeric(data.tech.designLiquidLevel);
  return data.utShells.map((shell, i) => {
    const s = utSummaryRows(data)[i];
    const D = utNumeric(data.tech.tankOuterDiameter);
    const G = utNumeric(data.tech.specificGravity);
    const S = utNumeric(shell.allowableStressS);
    const E = Number.isFinite(je) && je > 0 ? je : null;
    const tNom = utNumeric(data.tech.shellThicknesses[i]?.thickness);
    let courseHeight: number | null = null;
    if (D !== null && G !== null && S !== null && E !== null && tNom !== null && D > 0 && G > 0) {
      courseHeight = (S * E * tNom) / (4.9 * D * G) + 0.3;
    }
    const bottomElev = utNumeric(shell.bottomElevationM);
    let allowableLevel: number | null = null;
    if (courseHeight !== null && bottomElev !== null) {
      allowableLevel = courseHeight + bottomElev;
    }
    let result = "—";
    if (allowableLevel !== null && designLevel !== null) {
      result = designLevel <= allowableLevel ? "Safe" : "Exceeds allowable level";
    }
    return {
      shellLabel: `Shell ${i + 1}`,
      diameterM: D === null ? "—" : utFormatNum(D),
      nominalThicknessMm: String(data.tech.shellThicknesses[i]?.thickness ?? "").trim() || "—",
      minThicknessMm: (() => {
        const m = utShellOverallMin(shell);
        return m === null ? "—" : utFormatNum(m);
      })(),
      bottomElevationM: String(shell.bottomElevationM ?? "").trim() || "—",
      allowableStressS: String(shell.allowableStressS ?? "").trim() || "—",
      specificGravity: G === null ? "—" : utFormatNum(G),
      jointEfficiency: E === null ? "—" : utFormatNum(E),
      courseHeightM: utFormatNum(courseHeight),
      allowableLiquidLevelM: utFormatNum(allowableLevel),
      designLiquidLevelM: designLevel === null ? "—" : utFormatNum(designLevel),
      result,
    };
  });
}

// ── UT Thickness Measurement – Nozzle calculations ──

/** Minimum of the entered clock-position readings of one nozzle (null when
    none were entered). */
export function tankRlaNozzleUtMin(row: Pick<TankRlaNozzleUt, "readings">): number | null {
  let min: number | null = null;
  for (const v of [row.readings?.at12, row.readings?.at3, row.readings?.at6, row.readings?.at9]) {
    const n = utNumeric(v);
    if (n !== null && (min === null || n < min)) min = n;
  }
  return min;
}

/** % wall loss from the nozzle's nominal thickness and its calculated
    minimum reading. Negative results kept as-is; never divides by zero. */
export function tankRlaNozzleUtWallLoss(row: Pick<TankRlaNozzleUt, "readings" | "nominalThicknessMm">): number | null {
  const nom = utNumeric(row.nominalThicknessMm);
  const min = tankRlaNozzleUtMin(row);
  if (nom === null || nom <= 0 || min === null) return null;
  return ((nom - min) / nom) * 100;
}

export function tankRlaReportTitle(): string {
  return "Tank – Remaining Life Assessment Report";
}
