"use client";

// ─── Remote Field Electromagnetic Testing (RFET) — report editor ───
// Seventh main module (alongside Piping / Vessel / Tank / Metro / VBT).
// Independent view + API; the other modules are not touched. Same 3-step
// wizard and navigation pattern as VBT (Save & Next between steps, report
// created at the first save, everything editable afterwards).
//   Step 1 — Report Details (client / plant / report no / equipment block /
//            primary photograph)
//   Step 2 — Inspection Content (Results & Conclusions, Observations with
//            the nine fixed colour-coded rows, auto Inspection Summary,
//            Equipment-Tube details, Instrument Used, Purpose with fixed
//            wording, Tube Identification, horizontal Legend Key +
//            Tube-by-Tube Result Register, Calibration Standard, fixed
//            Reference Documents, Personnel with the locked first row)
//   Step 3 — Attachments (Tube Sheet Photographs, Tube Layout image,
//            Calibration Tube Results, three separate certificate sections)
//            + Sign-Off → Review Report
import { ClickableSteps } from "@/components/step-indicator";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Save,
  Loader2,
  Plus,
  Trash2,
  Undo2,
  X,
  Upload,
  PenTool,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  Lock,
  FileText,
} from "lucide-react";
import { toast } from "sonner";
import { useAutosave, readAutosaveBackup } from "@/hooks/use-autosave";
import { AutosaveStatus } from "@/components/autosave-status";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { AuthImage } from "@/components/auth-image";
import { useAppStore } from "@/lib/store";
import { SuggestInput } from "@/components/ui/suggest-input";
import { apiFetch } from "@/lib/api-client";
import { resolveClientLogo } from "@/lib/client-logo-mapping";
import {
  defaultRfetFormState,
  normalizeRfetFormState,
  newRfetRowId,
  rfetOptionsFor,
  rfetLegendColour,
  rfetRegisterColourKey,
  rfetInspectionSummary,
  rfetEffectiveObservations,
  rfetRenderPurposeText,
  RFET_LEGEND_KEY,
  RFET_OBSERVATION_STANDARDS,
  RFET_REFLECTOR_OPTIONS,
  RFET_REGISTER_RESULTS,
  type RfetFormState,
  type RfetObservationCustom,
  type RfetRegisterRow,
  type RfetPersonnelRow,
  type RfetReferenceDoc,
  blankRfetPersonnelRow,
  blankRfetReferenceDoc,
} from "@/lib/rfet-form";
import { RichTextArea } from "@/components/rich-text";
import { Textarea } from "@/components/ui/textarea";

interface RfetPhotoRow {
  id: string;
  fileName: string;
  category: string;
  caption: string;
  mimeType?: string;
}

// File accept string for the certificate upload inputs — PDF certificates
// (rasterized page-by-page in the PDF/Word exports) plus the image formats.
// MODULE scope — component-body consts declared between the renderStep
// function declarations are broken by the dev-mode transform (TDZ).
const CERT_ACCEPT = "application/pdf,image/png,image/jpeg,image/webp,image/gif";

interface RfetReportRecord {
  id: string;
  reportNumber: string;
  clientId: string;
  plantId: string | null;
  location: string | null;
  inspectionDate: string;
  status: string;
  revisionNumber: number;
  inspectorName: string;
  formState: string | null;
  approvedAt?: string | null;
  approvedByName?: string | null;
  client?: { id: string; name: string };
  plant?: { id: string; name: string; location: string | null } | null;
  photos?: RfetPhotoRow[];
}

// Same client shape the other forms use: each client embeds its plants —
// the source of the "Plant Location" dropdown (?scope=standard, the same
// client master as Piping / Vessel / Tank / VBT).
interface ClientOption {
  id: string;
  name: string;
  logoPath?: string | null;
  plants: Array<{ id: string; name: string; location: string | null }>;
}

// ─── Calendar date picker (same FieldDate behaviour as VBT) ───
const RFET_MONTHS = ["jan", "feb", "mar", "apr", "may", "jun",
  "jul", "aug", "sep", "oct", "nov", "dec"];

function parseRfetDate(value: string): Date | undefined {
  const v = (value ?? "").trim();
  if (!v) return undefined;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(v);
  if (m) return new Date(+m[1], +m[2] - 1, +m[3]);
  m = /^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4})$/.exec(v);
  if (m) return new Date(+m[3], +m[2] - 1, +m[1]);
  m = /^(\d{1,2})[.\/-]([A-Za-z]{3,})[.\/-](\d{4})$/.exec(v);
  if (m) {
    const mo = RFET_MONTHS.indexOf(m[2].slice(0, 3).toLowerCase());
    if (mo >= 0) return new Date(+m[3], mo, +m[1]);
  }
  const d = new Date(v);
  return isNaN(d.getTime()) ? undefined : d;
}

function toRfetIsoDate(d: Date): string {
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

// Numeric-only typing: digits + a single decimal point; negatives and units
// can never be typed into measurement fields.
function sanitizeRfetNumeric(value: string): string {
  const firstDot = value.indexOf(".");
  const whole = value.slice(0, firstDot < 0 ? value.length : firstDot + 1).replace(/[^0-9]/g, "");
  const rest = firstDot < 0 ? "" : value.slice(firstDot + 1).replace(/[^0-9]/g, "");
  return whole + (firstDot < 0 ? "" : "." + rest);
}

// Quantity typing: non-negative integers only.
function sanitizeRfetQty(value: string): string {
  return value.replace(/[^0-9]/g, "");
}

function RfetDateField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const parsed = parseRfetDate(value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          className="w-full justify-start text-left font-normal h-9 text-sm"
          onClick={() => setOpen(true)}
        >
          {parsed ? parsed.toLocaleDateString("en-GB") : <span className="text-zinc-400">Pick a date</span>}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          selected={parsed}
          defaultMonth={parsed}
          captionLayout="dropdown"
          onSelect={(d) => { onChange(d ? toRfetIsoDate(d) : ""); setOpen(false); }}
        />
        {value ? (
          <div className="flex justify-end border-t px-1 py-1">
            <Button type="button" size="sm" variant="ghost" className="h-7 text-xs text-red-600"
              onClick={() => { onChange(""); setOpen(false); }}>
              Clear
            </Button>
          </div>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}

// Fixed-unit numeric input: the unit renders as a non-editable suffix, so a
// unit can never be typed, deleted or doubled.
function RfetUnitInput({ value, onChange, unit, placeholder }: {
  value: string;
  onChange: (v: string) => void;
  unit: string;
  placeholder?: string;
}) {
  const showUnit = value.trim() === "" || /^\s*-?\d+(\.\d+)?\s*$/.test(value);
  return (
    <div className="relative">
      <Input
        type="text"
        inputMode="decimal"
        className={`text-sm ${showUnit ? (unit.length > 3 ? "pr-12" : "pr-9") : ""}`}
        value={value}
        onChange={(e) => onChange(sanitizeRfetNumeric(e.target.value))}
        placeholder={placeholder}
      />
      {showUnit && (
        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-medium text-muted-foreground">
          {unit}
        </span>
      )}
    </div>
  );
}

// ─── Select with a Custom entry — driven by the RFET option registry ───
// Only fields whose registry entry lists options render a dropdown; fields
// awaiting the client's option lists render as plain text inputs. When
// Custom is picked, a text input appears immediately and the TYPED VALUE is
// stored — never the word "Custom".
function RfetSelect({ fieldKey, value, onChange, placeholder, disabled = false, dimmed = false }: {
  fieldKey: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
  /** Disabled while the mutually exclusive sibling holds the selection. */
  disabled?: boolean;
  /** Visual blur while disabled (still readable, clearly not enterable). */
  dimmed?: boolean;
}) {
  const fld = rfetOptionsFor(fieldKey);
  const [customMode, setCustomMode] = useState(false);
  if (fld.options.length === 0) {
    // No predefined options → plain text input (typing IS the Custom entry —
    // the stored value is whatever the user typed, verbatim).
    return (
      <Input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        disabled={disabled}
        className={`text-sm ${dimmed ? "opacity-50 blur-[0.6px] pointer-events-none" : ""}`}
      />
    );
  }
  // NOTE: the empty entry always reads "Select" — example/instructional text
  // ("e.g. …") must never appear inside a dropdown option list, and "Select"
  // is the default value of every RFET dropdown.
  const known = fld.options.includes(value);
  const isCustom = customMode || (value.trim() !== "" && !known);
  return (
    <div className={`space-y-1.5 ${dimmed ? "opacity-50" : ""}`}>
      <select
        className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        value={isCustom ? "__custom__" : value}
        disabled={disabled}
        onChange={(e) => {
          const v = e.target.value;
          if (v === "__custom__") {
            if (!fld.custom) return; // Custom not allowed on this field
            setCustomMode(true);
            onChange(value);
          } else {
            setCustomMode(false);
            onChange(v);
          }
        }}
      >
        <option value="">Select</option>
        {fld.options.map((o) => (
          <option key={o} value={o}>{o}</option>
        ))}
        {fld.custom && <option value="__custom__">Custom / Other</option>}
      </select>
      {isCustom && fld.custom && (
        <Input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Type the exact value"
          className="h-8 text-sm"
        />
      )}
    </div>
  );
}

// Colour swatch with the exact percentage range printed INSIDE the cell
// (never a bare colour): black text on the white / green / yellow fills,
// white text on the blue / red / black fills. PNG is a plain magenta
// swatch (RGB 255,0,255) — no letter inside (client request).
function ColourChip({ colourKey }: { colourKey: string }) {
  const c = rfetLegendColour(colourKey);
  // "Plugged" prints INSIDE its black chip in WHITE — always clearly readable.
  // PNG prints NO text inside — a plain magenta swatch (client request).
  const inside = c?.key === "PNG" ? "" : c?.key === "PLUGGED" ? "Plugged" : c?.label ?? "";
  return (
    <span
      className="inline-flex h-6 w-full max-w-[88px] items-center justify-center rounded border border-zinc-500 text-[11px] font-semibold leading-none"
      style={{ backgroundColor: c?.hex ?? "#FFFFFF", color: c?.textDark === false ? "#FFFFFF" : "#000000" }}
      title={c?.label ?? colourKey}
    >
      {inside}
    </span>
  );
}

// Small colour indicator for the Inspection Summary "Color Coding" column —
// a small, neat filled swatch, centred in its cell. A hairline border keeps
// the WHITE indicator visible on the white row (blue / green / yellow / red /
// black print without any outline — no oversized circles, no decorative
// rings). PNG prints as a plain magenta dot — the old white circle + "X"
// pair is removed (client request).
function RfetColourDot({ colourKey }: { colourKey: string }) {
  const c = rfetLegendColour(colourKey);
  const hex = c?.hex ?? "#FFFFFF";
  const needsOutline = hex.toUpperCase() === "#FFFFFF";
  return (
    <span className="inline-flex items-center justify-center gap-1.5">
      <span
        className={`inline-block h-3.5 w-3.5 shrink-0 rounded-full ${needsOutline ? "border border-zinc-400" : ""}`}
        style={{ backgroundColor: hex }}
        title={c?.label ?? colourKey}
      />
    </span>
  );
}

export function RfetReportFormView() {
  const { user, setView, editingRfetReportId, setEditingRfetReportId, openRfetReport } = useAppStore();
  // Normal users get an auto-generated report number; admins may type one.
  const isAdminUser = user?.dashboardRole === "ADMIN";

  // ── header fields ──
  const [reportNumber, setReportNumber] = useState("");
  const [clientId, setClientId] = useState("");
  const [plantId, setPlantId] = useState("");
  const [location, setLocation] = useState("");
  const [inspectionDate, setInspectionDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [inspectorName, setInspectorName] = useState("");

  // ── form content ──
  const [form, setForm] = useState<RfetFormState>(defaultRfetFormState());
  // Per-section upload status: the number of in-flight certificate uploads.
  const [uploadingByCat, setUploadingByCat] = useState<Record<string, number>>({});
  const [photos, setPhotos] = useState<Record<string, RfetPhotoRow[]>>({
    PRIMARY: [],
    TUBESHEET: [],
    TUBE_LAYOUT: [],
    CALIBRATION_RESULT: [],
    INSTRUMENT: [],
    REFERENCE: [],
    PURPOSE_IMAGE: [],
    CERT_RFET_L3: [],
    CERT_RFET_L2: [],
    CERT_RFET_INSTRUMENT: [],
    SIGN_PREPARED: [],
    SIGN_REVIEWED: [],
    SIGN_APPROVED: [],
  });

  // ── wizard + saves ──
  const [step, setStep] = useState(1);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [clients, setClients] = useState<ClientOption[]>([]);
  const pendingUploads = useRef<Array<{ category: string; file: File }>>([]);

  const updateForm = useCallback((patch: Partial<RfetFormState>) => {
    setForm((f) => ({ ...f, ...patch }));
  }, []);

  // Auto-transfer (client request): the Step-1 equipment values drive the
  // "Equipment – Tube – Examination Details" section (section 4). Editing
  // Step 1 keeps both sections synchronised — one-way, Step 1 → section 4 —
  // so there is never a duplicate or conflicting pair of values. Only
  // non-empty Step-1 values transfer: clearing Step 1 never wipes stored
  // section-4 data. Runs on mount too, so reopening a saved report shows the
  // transferred values immediately.
  useEffect(() => {
    setForm((f) => {
      if (!f.equipmentName.trim() || f.equipment.equipmentDescription === f.equipmentName) return f;
      return { ...f, equipment: { ...f.equipment, equipmentDescription: f.equipmentName } };
    });
  }, [form.equipmentName]);
  useEffect(() => {
    setForm((f) => {
      if (!f.equipmentIdNo.trim() || f.equipment.equipmentTagNo === f.equipmentIdNo) return f;
      return { ...f, equipment: { ...f.equipment, equipmentTagNo: f.equipmentIdNo } };
    });
  }, [form.equipmentIdNo]);

  useEffect(() => {
    void (async () => {
      try {
        const res = await apiFetch<{ items: ClientOption[] }>("/api/clients?scope=standard");
        setClients(res.items ?? []);
        // NO automatic client selection: a new report starts with the
        // "Select Client" placeholder and an empty location list — the user
        // picks the client and only that client's locations load. Existing
        // client records and mappings are untouched.
      } catch { /* dropdown stays empty */ }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const plantsForClient = clients.find((c) => c.id === clientId)?.plants ?? [];

  function onClientChange(nextClientId: string) {
    const c = clients.find((cl) => cl.id === nextClientId);
    setClientId(nextClientId);
    const firstPlant = c?.plants[0];
    setPlantId(firstPlant?.id ?? "");
    setLocation(firstPlant?.location ?? "");
  }

  function onPlantChange(nextPlantId: string) {
    setPlantId(nextPlantId);
    const p = plantsForClient.find((pl) => pl.id === nextPlantId);
    setLocation(p?.location ?? "");
  }

  // ── load an existing report ──
  useEffect(() => {
    if (!editingRfetReportId) return;
    void (async () => {
      setLoading(true);
      setError("");
      try {
        const r = await apiFetch<RfetReportRecord>(`/api/rfet/${editingRfetReportId}`);
        setReportNumber(r.reportNumber);
        setClientId(r.clientId);
        setPlantId(r.plantId ?? "");
        setLocation(r.location ?? "");
        setInspectionDate((r.inspectionDate ?? "").slice(0, 10));
        setInspectorName(r.inspectorName ?? "");
        setApprovedAt(r.approvedAt ?? null);
        const loadedForm = normalizeRfetFormState(r.formState ? JSON.parse(r.formState) : {});
        setForm(loadedForm);
        setReportStatus(r.status ?? null);
        const serverSnap = JSON.stringify({ form: loadedForm, reportNumber: r.reportNumber, location: r.location ?? "", inspectionDate: (r.inspectionDate ?? "").slice(0, 10), inspectorName: r.inspectorName ?? "" });
        autosave.setBaseline(serverSnap);
        const backup = readAutosaveBackup(`aruntech:autosave:rfet:${r.id}`);
        if (backup && backup.ts > Date.parse((r as { updatedAt?: string }).updatedAt ?? "") && backup.snapshot !== serverSnap) {
          try {
            const parsed = JSON.parse(backup.snapshot) as { form?: unknown; reportNumber?: string; location?: string; inspectionDate?: string; inspectorName?: string };
            if (parsed.reportNumber !== undefined) setReportNumber(parsed.reportNumber);
            if (parsed.location !== undefined) setLocation(parsed.location);
            if (parsed.inspectionDate !== undefined) setInspectionDate(parsed.inspectionDate.slice(0, 10));
            if (parsed.inspectorName !== undefined) setInspectorName(parsed.inspectorName);
            setForm(normalizeRfetFormState((parsed.form ?? {}) as Parameters<typeof normalizeRfetFormState>[0]));
            toast.success(`Recovered unsaved changes from ${new Date(backup.ts).toLocaleTimeString()} — saved automatically.`);
          } catch { /* corrupted backup — ignore */ }
        }
        const pools: Record<string, RfetPhotoRow[]> = {
          PRIMARY: [], TUBESHEET: [], TUBE_LAYOUT: [], CALIBRATION_RESULT: [],
          INSTRUMENT: [], REFERENCE: [], PURPOSE_IMAGE: [], CERT_RFET_L3: [], CERT_RFET_L2: [], CERT_RFET_INSTRUMENT: [],
          SIGN_PREPARED: [], SIGN_REVIEWED: [], SIGN_APPROVED: [],
        };
        for (const p of r.photos ?? []) {
          if (p.category in pools) {
            pools[p.category].push({ id: p.id, fileName: p.fileName, category: p.category, caption: p.caption ?? "", mimeType: p.mimeType });
          }
        }
        setPhotos(pools);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load report");
      } finally {
        setLoading(false);
      }
    })();
  }, [editingRfetReportId]);

  // ── save the header: POST creates, PUT updates ──
  // opts.silent: the autosave path — no toasts, just a success id/boolean.
  async function saveHeader(opts?: { silent?: boolean }): Promise<string | null> {
    const quiet = opts?.silent === true;
    // Report number auto-generates when left blank — no client-side requirement.
    if (!reportNumber.trim()) { if (!quiet) toast.error("Report number is required — please enter a report number"); return null; }
    if (!clientId) { if (!quiet) toast.error("Client is required"); return null; }
    if (!plantId) { if (!quiet) toast.error("Plant Location is required"); return null; }
    setSaving(true);
    try {
      let id = editingRfetReportId;
      const payload = {
        reportNumber: reportNumber.trim(),
        clientId,
        plantId: plantId || null,
        location: location.trim(),
        inspectionDate,
        inspectorName: inspectorName.trim() || "",
        formState: form,
      };
      if (!id) {
        const created = await apiFetch<RfetReportRecord>("/api/rfet", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        id = created.id;
        // Show the (possibly auto-generated) report number in the read-only field.
        setReportNumber(created.reportNumber);
        setEditingRfetReportId(id);
        if (!quiet) toast.success("RFET report created");
      } else {
        await apiFetch(`/api/rfet/${id}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
      }
      if (pendingUploads.current.length > 0 && id) {
        const queued = pendingUploads.current;
        pendingUploads.current = [];
        for (const u of queued) await uploadOne(u.category, u.file, id);
      }
      return id;
    } catch (e) {
      if (!quiet) toast.error((e as Error).message ?? "Save failed");
      return null;
    } finally {
      setSaving(false);
    }
  }

  // ── application-wide autosave (client request): debounced silent saves
  // with a localStorage crash backup and an unobtrusive status pill. ──
  const [reportStatus, setReportStatus] = useState<string | null>(null);
  const AUTOSAVE_EDITABLE = ["Draft", "Returned for Revision", "Changes Pending Review"];
  const autosaveSnapshot = useMemo(
    () => JSON.stringify({ form, reportNumber, location, inspectionDate, inspectorName }),
    [form, reportNumber, location, inspectionDate, inspectorName],
  );
  const autosave = useAutosave({
    enabled:
      Boolean(editingRfetReportId) &&
      (!reportStatus || AUTOSAVE_EDITABLE.includes(reportStatus)) &&
      Boolean(reportNumber.trim()) && Boolean(clientId) && Boolean(plantId),
    snapshot: autosaveSnapshot,
    save: () => saveHeader({ silent: true }).then((savedId) => Boolean(savedId)),
    storageKey: editingRfetReportId ? `aruntech:autosave:rfet:${editingRfetReportId}` : null,
    debounceMs: 1200,
  });

  // ── per-table save: persist the current form without navigating ──
  const [savingTable, setSavingTable] = useState<string | null>(null);
  const [approvedAt, setApprovedAt] = useState<string | null>(null);
  async function saveTableNow(label: string) {
    setSavingTable(label);
    try {
      const id = editingRfetReportId ?? (await saveHeader());
      if (!id) return;
      await apiFetch(`/api/rfet/${id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportNumber: reportNumber.trim(),
          clientId,
          plantId: plantId || null,
          location: location.trim(),
          inspectionDate,
          inspectorName: inspectorName.trim() || "",
          formState: form,
        }),
      });
    } catch (e) {
      toast.error((e as Error).message ?? "Save failed");
    } finally {
      setSavingTable(null);
    }
  }

  // ── photo helpers (client-side validation mirrors the API rules) ──
  function validateUploadFile(file: File, category?: string): string | null {
    const isCertificate = Boolean(category?.startsWith("CERT_"));
    // Certificate sections accept PDF scans as well as images — the report
    // generators rasterize PDF certificates into real certificate pages.
    const mimeOk = isCertificate
      ? file.type.startsWith("image/") || file.type === "application/pdf"
      : file.type.startsWith("image/");
    if (!mimeOk) {
      return isCertificate
        ? `"${file.name}" is not a supported certificate file. Allowed: PDF, PNG, JPG, JPEG, WebP, GIF.`
        : `"${file.name}" is not an image file. Allowed: PNG, JPG, JPEG, WebP, GIF.`;
    }
    if (file.size > 10 * 1024 * 1024) return `"${file.name}" is too large (max 10 MB).`;
    return null;
  }

  async function uploadOne(category: string, file: File, reportId: string, replacePhotoId?: string): Promise<void> {
    const problem = validateUploadFile(file, category);
    if (problem) { toast.error(problem); return; }
    setUploadingByCat((s) => ({ ...s, [category]: (s[category] ?? 0) + 1 }));
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("caption", "");
      fd.append("category", category);
      if (replacePhotoId) fd.append("replacePhotoId", replacePhotoId);
      const token = typeof window !== "undefined" ? window.localStorage.getItem("ira_session_token") : null;
      const res = await fetch(`/api/rfet/${reportId}/photos`, {
        method: "POST",
        body: fd,
        credentials: "include",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error ?? "Upload failed");
      }
      const photo = await res.json();
      setPhotos((ps) => {
        const pool = ps[category] ?? [];
        return {
          ...ps,
          [category]: replacePhotoId
            ? pool.map((p) => p.id === replacePhotoId
                ? { id: photo.id, fileName: photo.fileName ?? file.name, category, caption: photo.caption ?? "", mimeType: photo.mimeType ?? file.type }
                : p)
            : [...pool, { id: photo.id, fileName: photo.fileName ?? file.name, category, caption: photo.caption ?? "", mimeType: photo.mimeType ?? file.type }],
        };
      });
      toast.success(replacePhotoId ? `Replaced with "${file.name}"` : `Uploaded "${file.name}"`);
    } catch (e) {
      toast.error(`${replacePhotoId ? "Replace" : "Upload"} failed for "${file.name}": ${(e as Error).message}`);
    } finally {
      setUploadingByCat((s) => ({ ...s, [category]: Math.max(0, (s[category] ?? 1) - 1) }));
    }
  }

  async function handleFiles(category: string, files: FileList | File[] | null) {
    if (!files || files.length === 0) return;
    if (!editingRfetReportId) {
      for (const f of Array.from(files)) pendingUploads.current.push({ category, file: f });
      toast.info("Files will be uploaded when the report is saved.");
      return;
    }
    for (const f of Array.from(files)) await uploadOne(category, f, editingRfetReportId);
  }

  async function removePhoto(category: string, photoId: string) {
    try {
      await apiFetch(`/api/rfet/${editingRfetReportId}/photos/${photoId}`, { method: "DELETE" });
      setPhotos((ps) => ({ ...ps, [category]: (ps[category] ?? []).filter((p) => p.id !== photoId) }));
      toast.success("Removed");
    } catch (e) {
      toast.error((e as Error).message ?? "Delete failed");
    }
  }

  async function uploadPrimary(file: File, reportId: string): Promise<boolean> {
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("caption", "");
      fd.append("category", "PRIMARY");
      const token = typeof window !== "undefined" ? window.localStorage.getItem("ira_session_token") : null;
      const res = await fetch(`/api/rfet/${reportId}/photos`, {
        method: "POST",
        body: fd,
        credentials: "include",
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body?.error ?? "Upload failed");
      }
      const photo = await res.json();
      setPhotos((ps) => ({
        ...ps,
        PRIMARY: [{ id: photo.id, fileName: photo.fileName, category: "PRIMARY", caption: photo.caption ?? "" }],
      }));
      toast.success(`Uploaded "${file.name}"`);
      return true;
    } catch (e) {
      toast.error(`Failed to upload "${file.name}": ${(e as Error).message}`);
      return false;
    }
  }

  // ── local preview for the first-page photograph — shows the selected
  // image INSTANTLY, even before the report row exists (the file itself is
  // uploaded the moment the report can be created or saved) ──
  const [localPrimaryPreview, setLocalPrimaryPreview] = useState<string | null>(null);
  useEffect(() => () => {
    if (localPrimaryPreview) URL.revokeObjectURL(localPrimaryPreview);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function handlePrimaryFile(file: File): Promise<boolean> {
    if (editingRfetReportId) {
      setLocalPrimaryPreview(null);
      return uploadPrimary(file, editingRfetReportId);
    }
    // New report: the API needs a report row before it accepts uploads.
    // If the required header fields are already filled, CREATE the report
    // right now and upload immediately — no manual Save click needed.
    if (reportNumber.trim() && clientId && plantId) {
      const id = await saveHeader();
      if (id) {
        setLocalPrimaryPreview(null);
        return uploadPrimary(file, id);
      }
      return false;
    }
    // Header not complete yet: keep the file queued for the first Save and
    // show a local preview so the image is never lost while typing.
    if (localPrimaryPreview) URL.revokeObjectURL(localPrimaryPreview);
    setLocalPrimaryPreview(URL.createObjectURL(file));
    pendingUploads.current.push({ category: "PRIMARY", file });
    toast.info("Image kept — fill Report Number, Client and Plant Location, then Save Draft to store it.");
    return true;
  }

  async function saveCaption(category: string, photoId: string, caption: string) {
    if (!editingRfetReportId || !photoId) return;
    try {
      await apiFetch(`/api/rfet/${editingRfetReportId}/photos/${photoId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ caption }),
      });
    } catch { /* caption stays local on API failure */ }
  }

  // ── observations ──
  function setQty(key: string, raw: string) {
    const v = sanitizeRfetQty(raw);
    setForm((f) => ({
      ...f,
      observationQuantities: { ...f.observationQuantities, [key]: v },
    }));
  }

  function addCustomObservation() {
    setForm((f) => ({
      ...f,
      observationCustoms: [
        ...f.observationCustoms,
        { id: newRfetRowId(), description: "", quantity: "", colourKey: "0-20" } as RfetObservationCustom,
      ],
    }));
  }

  function patchCustomObservation(id: string, patch: Partial<RfetObservationCustom>) {
    setForm((f) => ({
      ...f,
      observationCustoms: f.observationCustoms.map((c) => (c.id === id ? { ...c, ...patch } : c)),
    }));
  }

  function removeCustomObservation(id: string) {
    setForm((f) => ({ ...f, observationCustoms: f.observationCustoms.filter((c) => c.id !== id) }));
  }

  // ── tube-by-tube register ──
  function addRegisterRow() {
    setForm((f) => ({
      ...f,
      registerRows: [
        ...f.registerRows,
        { id: newRfetRowId(), rowColumnNo: "", tubeNo: "", result: "", observation: "" } as RfetRegisterRow,
      ],
    }));
  }

  function patchRegisterRow(id: string, patch: Partial<RfetRegisterRow>) {
    setForm((f) => ({
      ...f,
      registerRows: f.registerRows.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    }));
  }

  function removeRegisterRow(id: string) {
    setForm((f) => ({ ...f, registerRows: f.registerRows.filter((r) => r.id !== id) }));
  }

  // ── personnel — every row editable, every row removable ──
  function addPersonnelRow() {
    setForm((f) => ({ ...f, personnel: [...f.personnel, blankRfetPersonnelRow()] }));
  }

  // ── 13. Reference Documents — add / edit / delete / restore ──
  // Deletion is soft (the row keeps its text with deleted: true) so an
  // accidentally deleted standard can be recovered; serial numbers are
  // derived from the ACTIVE list position and therefore always renumber
  // automatically after add / delete / restore.
  function addReferenceDoc() {
    setForm((f) => ({ ...f, referenceDocs: [...f.referenceDocs, blankRfetReferenceDoc()] }));
  }

  function patchReferenceDoc(id: string, patch: Partial<RfetReferenceDoc>) {
    setForm((f) => ({
      ...f,
      referenceDocs: f.referenceDocs.map((d) => (d.id === id ? { ...d, ...patch } : d)),
    }));
  }

  function deleteReferenceDoc(id: string) {
    patchReferenceDoc(id, { deleted: true });
    toast.success("Reference deleted — use Restore to recover it");
  }

  function restoreReferenceDoc(id: string) {
    patchReferenceDoc(id, { deleted: false });
    toast.success("Reference restored");
  }

  function patchPersonnelRow(id: string, patch: Partial<RfetPersonnelRow>) {
    setForm((f) => ({
      ...f,
      personnel: f.personnel.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    }));
  }

  function removePersonnelRow(id: string) {
    setForm((f) => ({ ...f, personnel: f.personnel.filter((p) => p.id !== id) }));
  }

  // ── wizard navigation ──
  async function proceedToNext() {
    if (step === 1) {
      const id = await saveHeader();
      if (!id) return;
      setStep(2);
    } else if (step === 2) {
      const id = await saveHeader();
      if (!id) return;
      setStep(3);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center p-16 text-sm text-muted-foreground">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading RFET report…
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* ── application-wide autosave status (client request) ── */}
      <div className="fixed right-4 top-16 z-50">
        <AutosaveStatus status={autosave.status} lastSavedAt={autosave.lastSavedAt} onRetry={autosave.retry} />
      </div>
      <div className="sticky top-0 z-40 bg-background/95 backdrop-blur pb-2 border-b">
        <Button variant="ghost" size="sm" onClick={() => setView("pipeline-reports")}>
          <ArrowLeft className="mr-2 h-4 w-4" /> Back to list
        </Button>
        <div className="mt-2 flex items-center gap-2">
          <h1 className="text-2xl font-bold tracking-tight">
            {editingRfetReportId ? `Edit Report ${reportNumber || "RFET"}` : "New Remote Field Electromagnetic Testing Report"}
          </h1>
          <Badge variant="outline" className="border-indigo-500 text-indigo-700">
            Remote Field Electromagnetic Testing
          </Badge>
        </div>
      </div>

      {/* ─── Step indicator — the same markup as VBT / Vessel UT ─── */}
      <div className="flex items-center gap-2 rounded-md border bg-muted/30 p-3 flex-wrap">
        {/* Clickable step indicator (client request): the whole chip —
            circle AND label — jumps directly to that step. Entered data
            stays in state, so navigating never clears anything; validation
            still runs on the final submit. */}
        <ClickableSteps
          steps={[
            { num: 1, label: "Report Details" },
            { num: 2, label: "Inspection Findings" },
            { num: 3, label: "Findings & Photos" },
          ]}
          step={step}
          onSelect={setStep}
        />
        <span className="ml-auto text-xs text-muted-foreground">
          Step {step} of 3 — {step === 1 ? "Report Details" : step === 2 ? "Inspection Findings" : "Findings & Photos"}
        </span>
      </div>

      {step === 1 && renderStep1()}
      {step === 2 && renderStep2()}
      {step === 3 && renderStep3()}
    </div>
  );

  // ═══ STEP 1 — REPORT DETAILS ═══
  function renderStep1() {
    const selectedClient = clients.find((c) => c.id === clientId);
    return (
      <div className="space-y-4">
        {/* ─── LOGO BANNER — ArunTech logo LEFT, client logo RIGHT ─── */}
        <div className="flex items-center justify-between">
          <div className="flex items-center justify-center border border-zinc-300 overflow-hidden bg-white" style={{ width: "140px", height: "70px" }}>
            <AuthImage
              src="/api/settings/service-logo"
              alt="Aruntech Logo"
              className="max-w-[92%] max-h-[88%] w-auto h-auto object-contain"
            />
          </div>
          <div className="flex items-center justify-center border border-zinc-300 overflow-hidden bg-white" style={{ width: "140px", height: "70px" }}>
            {(() => {
              if (!selectedClient) {
                return <span className="text-[10px] text-zinc-500 text-center">Select a client<br />to preview logo</span>;
              }
              const mappedLogoFile = resolveClientLogo(selectedClient.name);
              if (mappedLogoFile) {
                return (
                  <AuthImage
                    src={`/api/client-logo/${mappedLogoFile}`}
                    alt={`${selectedClient.name} Logo`}
                    className="max-w-[92%] max-h-[88%] w-auto h-auto object-contain"
                  />
                );
              } else if (selectedClient.logoPath) {
                return (
                  <AuthImage
                    src={`/api/clients/${selectedClient.id}/logo`}
                    alt={`${selectedClient.name} Logo`}
                    className="max-w-[92%] max-h-[88%] w-auto h-auto object-contain"
                  />
                );
              }
              return (
                <span className="text-[10px] text-zinc-500 text-center">
                  {selectedClient.name.slice(0, 24)}<br />Client Logo
                </span>
              );
            })()}
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Report Header</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-2">
              <Label>Report Number *</Label>
              <Input
                value={reportNumber}
                onChange={(e) => setReportNumber(e.target.value.toUpperCase())}
                placeholder="e.g. RFET/001 — type your own report number"
              />
            </div>
            <div className="space-y-2">
              <Label>Client *</Label>
              <Select value={clientId} onValueChange={onClientChange}>
                <SelectTrigger><SelectValue placeholder="Select Client" /></SelectTrigger>
                <SelectContent>
                  {clients.map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Plant Location *</Label>
              <Select value={plantId} onValueChange={onPlantChange} disabled={!clientId}>
                <SelectTrigger><SelectValue placeholder="Select plant" /></SelectTrigger>
                <SelectContent>
                  {plantsForClient.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name} {p.location ? `· ${p.location}` : ""}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Inspection Date</Label>
              <Input type="date" value={inspectionDate} onChange={(e) => setInspectionDate(e.target.value)} className="text-sm" />
            </div>
            <div className="space-y-2">
              <Label>Inspector Name</Label>
              <Input value={inspectorName} onChange={(e) => setInspectorName(e.target.value)} placeholder="e.g. Akhil" className="text-sm" />
            </div>
            <div className="space-y-2">
              <Label>Applicable Standard</Label>
              {/* Preset standards from the client's handwritten requirements
                  plus "Custom / Other" — the typed value is stored verbatim
                  and printed in the report's Applicable Standard row. */}
              <RfetSelect
                fieldKey="applicableStandard"
                value={form.applicableStandard}
                onChange={(v) => updateForm({ applicableStandard: v })}
                placeholder="Select or type the standard"
              />
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Equipment Details</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-2 sm:col-span-2">
              <Label>Equipment Name / Description</Label>
              {/* Pale editable fields (client request): clean input, no
                  printed line under the typed text; the pale shade marks
                  the field as type-here in the editor and is never carried
                  into the PDF or the Word document. */}
              <SuggestInput
                field="equipmentDescription"
                value={form.equipmentName}
                onChange={(v) => updateForm({ equipmentName: v })}
                placeholder="e.g. SURFACE CONDENSER"
                className="border-amber-300 bg-[#FCF7E3] text-sm"
              />
            </div>
            <div className="space-y-2">
              <Label>Equipment Identification No.</Label>
              <SuggestInput
                field="identificationNo"
                value={form.equipmentIdNo}
                onChange={(v) => updateForm({ equipmentIdNo: v })}
                placeholder="e.g. C-101"
                className="border-amber-300 bg-[#FCF7E3] text-sm"
              />
            </div>
            <div className="space-y-2">
              <Label>Unit Name</Label>
              <SuggestInput field="unitName" value={form.unit} onChange={(v) => updateForm({ unit: v })} placeholder="e.g. VPT" className="text-sm" />
            </div>
          </CardContent>
        </Card>

        {/* ─── PRIMARY INSPECTION PHOTOGRAPH — same Step-1 slot as VBT ─── */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Primary Inspection Photograph</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <RfetPrimaryPhotoUploader
              reportId={editingRfetReportId ?? null}
              photo={(photos.PRIMARY ?? [])[0] ?? null}
              localPreview={localPrimaryPreview}
              onUpload={handlePrimaryFile}
              onRemove={async () => {
                const p = (photos.PRIMARY ?? [])[0];
                if (p) await removePhoto("PRIMARY", p.id);
              }}
              onCaption={(v) => {
                setPhotos((ps) => ({
                  ...ps,
                  PRIMARY: (ps.PRIMARY ?? []).map((x) => ({ ...x, caption: v })),
                }));
              }}
              onCaptionBlur={() => {
                const p = (photos.PRIMARY ?? [])[0];
                if (p) void saveCaption("PRIMARY", p.id, p.caption);
              }}
            />
          </CardContent>
        </Card>

        <div className="flex flex-wrap items-center gap-2 sticky bottom-0 z-40 bg-background/95 backdrop-blur border-t pt-2 mt-2">
          <Button variant="ghost" onClick={() => void saveHeader()} disabled={saving}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            Save Draft
          </Button>
          <Button onClick={() => void proceedToNext()} disabled={saving}>
            Proceed to Next <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
          {error && <span className="text-sm text-red-600">{error}</span>}
        </div>
      </div>
    );
  }

  // ═══ STEP 2 — INSPECTION CONTENT ═══
  function renderStep2() {
    // Tube-by-Tube Result Register → Observations interconnection (ported
    // from ECT, 2026-12-16): the register is the primary data entry —
    // whenever it holds entered tube records, the nine standard Observation
    // quantities are CALCULATED from it (never typed), and the Inspection
    // Summary percentages derive from those calculated values. Derived at
    // render time, so add / edit / delete of any tube record updates totals,
    // categories and percentages immediately.
    const obsAuto = rfetEffectiveObservations(form);
    const shownQty = obsAuto.auto ? obsAuto.quantities : form.observationQuantities;
    const summary = rfetInspectionSummary({ ...form, observationQuantities: shownQty });
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <Button variant="ghost" onClick={() => setStep(1)} disabled={saving}>
            <ArrowLeft className="mr-2 h-4 w-4" /> Previous
          </Button>
        </div>

        {/* ─── 1. RESULT AND CONCLUSION — one large editable text area ─── */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">1. Result and Conclusion</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {/* ONE heading, ONE large multiline editor — no subheadings, no
                fixed paragraphs, no predefined remarks. Everything the user
                types is saved verbatim (multiple paragraphs and line breaks
                included) and printed unchanged in the PDF and Word export. */}
            <textarea
              className="min-h-[260px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm leading-relaxed shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              value={form.resultConclusion}
              onChange={(e) => updateForm({ resultConclusion: e.target.value })}
              placeholder="Type the result and conclusion here — multiple paragraphs and line breaks are supported."
            />
          </CardContent>
        </Card>

        {/* ─── 9. TUBE INSPECTION — horizontal Legend Key + Result Register ─── */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">9. Tube Inspection</CardTitle>
          </CardHeader>
          <CardContent className="space-y-5">
            {/* 9.1 Legend Key — HORIZONTAL: one row of colour cells with the
                exact percentage range printed INSIDE each cell, ONCE (black
                text on white/green/yellow, white on blue/red/black; PNG is a
                magenta swatch with the X marker INSIDE it). No duplicate
                labels below the rectangles and no separate Probe Not Going
                caption under the legend (client request). */}
            <div className="space-y-2">
              <Label className="text-sm font-semibold">9.1 Legend Key</Label>
              <div className="grid grid-cols-4 gap-2 rounded-md border p-3 sm:grid-cols-7">
                {RFET_LEGEND_KEY.map((c) => {
                  // PNG: only the X marker prints INSIDE its magenta swatch
                  // (RGB 255,0,255) — the words "Probe Not Going" no longer
                  // appear in the legend. "Plugged" stays inside its black
                  // swatch in white text.
                  const inside = c.key === "PNG" ? "X" : c.key === "PLUGGED" ? "Plugged" : c.label;
                  const dark = c.textDark === false;
                  return (
                    <div key={c.key} className="flex flex-col items-center gap-1 text-center">
                      <span
                        className="flex h-8 w-full items-center justify-center rounded border border-zinc-500 text-[11px] font-semibold leading-none"
                        style={{ backgroundColor: c.hex, color: dark ? "#FFFFFF" : "#000000" }}
                      >
                        {inside}
                      </span>
                    </div>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">
                The Legend Key is fixed and prints horizontally above the Result Register on the same PDF page.
              </p>
            </div>

            {/* 9.2 Tube-by-Tube Result Register — row colour follows Result */}
            <div className="space-y-2">
              <Label className="text-sm font-semibold">9.2 Tube-by-Tube Result Register</Label>
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="bg-[#f1f4f9]">
                      <th className="w-14 border-b px-2 py-2 text-center font-semibold">Sl.No.</th>
                      <th className="w-36 border-b px-2 py-2 text-center font-semibold">Row No. / Column No.</th>
                      <th className="w-28 border-b px-2 py-2 text-center font-semibold">Tube No.</th>
                      <th className="w-44 border-b px-2 py-2 text-center font-semibold">Result</th>
                      <th className="border-b px-2 py-2 text-left font-semibold">Observation</th>
                      <th className="w-10 border-b px-2 py-2" />
                    </tr>
                  </thead>
                  <tbody>
                    {form.registerRows.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-3 py-3 text-center text-muted-foreground">
                          No tube records yet — add one row per tube.
                        </td>
                      </tr>
                    ) : (
                      form.registerRows.map((r, i) => {
                        const c = rfetLegendColour(rfetRegisterColourKey(r.result));
                        const dark = c?.textDark === false;
                        return (
                          <tr key={r.id} style={{ backgroundColor: c?.hex ?? "#FFFFFF", color: dark ? "#FFFFFF" : "#000000" }}>
                            <td className="border-b px-2 py-1 text-center tabular-nums">{i + 1}</td>
                            <td className="border-b px-2 py-1">
                              <Input className="h-8 bg-white/90 text-sm text-zinc-900"
                                value={r.rowColumnNo}
                                onChange={(e) => patchRegisterRow(r.id, { rowColumnNo: e.target.value })}
                                placeholder="e.g. R1 / C3" />
                            </td>
                            <td className="border-b px-2 py-1">
                              {/* NUMBERS ONLY — alphabetic and unwanted characters
                                  are stripped as they are typed, so the stored and
                                  printed value is always a clean number. */}
                              <Input
                                className="h-8 bg-white/90 text-sm text-zinc-900"
                                inputMode="numeric"
                                value={r.tubeNo}
                                onChange={(e) => patchRegisterRow(r.id, { tubeNo: e.target.value.replace(/[^0-9]/g, "") })}
                                placeholder="e.g. 12"
                                title="Numbers only"
                              />
                            </td>
                            <td className="border-b px-2 py-1">
                              <select
                                className="h-8 w-full rounded-md border border-input bg-white/90 px-1 text-xs text-zinc-900"
                                value={r.result}
                                onChange={(e) => patchRegisterRow(r.id, { result: e.target.value })}
                              >
                                <option value="">Select result</option>
                                {RFET_REGISTER_RESULTS.map((o) => (
                                  <option key={o} value={o}>{o}</option>
                                ))}
                              </select>
                            </td>
                            <td className="border-b px-2 py-1">
                              <Input className="h-8 bg-white/90 text-sm text-zinc-900"
                                value={r.observation}
                                onChange={(e) => patchRegisterRow(r.id, { observation: e.target.value })}
                                placeholder="Observation" />
                            </td>
                            <td className="border-b px-2 py-1 text-center">
                              <button
                                onClick={() => removeRegisterRow(r.id)}
                                className="rounded-full bg-red-600 p-1 text-white hover:bg-red-700"
                                title="Remove tube record"
                              >
                                <X className="h-3 w-3" />
                              </button>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" size="sm" variant="outline" onClick={addRegisterRow}>
                  <Plus className="mr-1.5 h-3.5 w-3.5" /> Add Tube Record
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                The row colour follows the selected result category — exactly the Legend Key colour mapping.
              </p>
            </div>
          </CardContent>
        </Card>

        {/* ─── 2. OBSERVATIONS — the nine fixed colour-coded rows ─── */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">2. Observations</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {obsAuto.auto ? (
              /* Register drives the table — clear indication that the values are calculated */
              <div className="flex items-start gap-2 rounded-md border border-emerald-300 bg-emerald-50 p-2.5 text-xs text-emerald-900">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Automatically calculated from the Tube-by-Tube Result Register (9.2) — {obsAuto.counts.completed} of{" "}
                  {obsAuto.counts.entered} tube record{obsAuto.counts.entered === 1 ? "" : "s"} inspected. The
                  quantity fields below are read-only: add, edit or delete tube records in section 9.2 and every
                  total, percentage and summary value updates instantly.
                  {" Total No. of Tubes is automatically calculated as the count of tube records entered in the register (9.2); No. of Tubes Inspected is the count of records with a selected Result — the two are never confused."}
                </span>
              </div>
            ) : (
              /* Required warning: Observations opened/edited before the register has data */
              <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900">
                <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Please complete the Tube-by-Tube Result Register first. Observation quantities and percentages
                  will be calculated automatically from the inspection records.
                  {" "}Total No. of Tubes is always the count of tube records entered in section 9.2 (read-only);
                  until the register holds completed tube records, the detail quantities below stay manually
                  editable for legacy reports.
                </span>
              </div>
            )}
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-[#f1f4f9]">
                    <th className="w-16 border-b px-3 py-2 text-center font-semibold">Sl.No.</th>
                    <th className="border-b px-3 py-2 text-left font-semibold">Description</th>
                    <th className="w-28 border-b px-3 py-2 text-center font-semibold">Color</th>
                    <th className="w-36 border-b px-3 py-2 text-center font-semibold">Quantity</th>
                  </tr>
                </thead>
                <tbody>
                  {RFET_OBSERVATION_STANDARDS.map((s, i) => {
                    const c = rfetLegendColour(s.colourKey);
                    const dark = c?.textDark === false;
                    return (
                      <tr key={s.key} style={{ backgroundColor: c?.hex ?? "#FFFFFF", color: dark ? "#FFFFFF" : "#000000" }}>
                        <td className="border-b px-3 py-1.5 text-center">{i + 1}</td>
                        <td className="border-b px-3 py-1.5">{s.description}</td>
                        {/* Colour chip per row — REMOVED for the two count rows
                            (Total No. of Tubes / No. of Tubes Inspected — client
                            request); every other fixed row keeps its chip and
                            the custom rows keep their colour selector. */}
                        <td className="border-b px-3 py-1.5 text-center">
                          {s.key !== "TOTAL" && s.key !== "INSPECTED" ? <ColourChip colourKey={s.colourKey} /> : null}
                        </td>
                        <td className="border-b px-3 py-1.5">
                          {s.key === "TOTAL" ? (
                            /* Total No. of Tubes is ALWAYS auto-calculated
                               from the Tube-by-Tube Result Register (9.2) —
                               read-only, never manually enterable (ported from
                               ECT, client request 2026-12-16). Shows the count
                               of entered tube records, or a legacy stored value
                               when the register is empty. Distinct from "No. of
                               Tubes Inspected" (completed records with a Result). */
                            <Input
                              type="text"
                              readOnly
                              className="h-8 bg-zinc-100 font-semibold text-sm text-zinc-900"
                              value={obsAuto.quantities.TOTAL ?? ""}
                              title="Automatically calculated from the Tube-by-Tube Result Register (9.2) — add, edit or delete tube records to change this value"
                            />
                          ) : obsAuto.auto ? (
                            /* Auto-calculated from the register — read-only, never
                               manually overridable (same cell layout as ECT). */
                            <Input
                              type="text"
                              readOnly
                              className="h-8 bg-zinc-100 font-semibold text-sm text-zinc-900"
                              value={shownQty[s.key] ?? ""}
                              title="Calculated from the Tube-by-Tube Result Register (9.2) — edit the tube records to change this value"
                            />
                          ) : (
                            <Input
                              type="text"
                              inputMode="numeric"
                              className="h-8 bg-white/90 text-sm text-zinc-900"
                              value={form.observationQuantities[s.key] ?? ""}
                              onChange={(e) => setQty(s.key, e.target.value)}
                              placeholder={s.colourKey === "PLUGGED" ? "-" : "0"}
                              title={s.colourKey === "PLUGGED" ? "Leave empty to print \u201c-\u201d in the report" : undefined}
                            />
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {/* Custom observations — appended AFTER the nine fixed rows;
                      the fixed rows are never replaced. */}
                  {form.observationCustoms.map((c, i) => {
                    const cc = rfetLegendColour(c.colourKey);
                    const dark = cc?.textDark === false;
                    return (
                      <tr key={c.id} style={{ backgroundColor: cc?.hex ?? "#FFFFFF", color: dark ? "#FFFFFF" : "#000000" }}>
                        <td className="border-b px-3 py-1.5 text-center">{RFET_OBSERVATION_STANDARDS.length + i + 1}</td>
                        <td className="border-b px-3 py-1.5">
                          <Input
                            className="h-8 bg-white/90 text-sm text-zinc-900"
                            value={c.description}
                            onChange={(e) => patchCustomObservation(c.id, { description: e.target.value })}
                            placeholder="Custom observation description"
                          />
                        </td>
                        <td className="border-b px-3 py-1.5 text-center">
                          <select
                            className="h-8 w-full rounded-md border border-input bg-white/90 px-1 text-xs text-zinc-900"
                            value={c.colourKey}
                            onChange={(e) => patchCustomObservation(c.id, { colourKey: e.target.value })}
                          >
                            {RFET_LEGEND_KEY.map((k) => (
                              <option key={k.key} value={k.key}>{k.label}</option>
                            ))}
                          </select>
                        </td>
                        <td className="border-b px-3 py-1.5">
                          <div className="flex items-center gap-1">
                            <Input
                              type="text"
                              inputMode="numeric"
                              className="h-8 bg-white/90 text-sm text-zinc-900"
                              value={c.quantity}
                              onChange={(e) => patchCustomObservation(c.id, { quantity: sanitizeRfetQty(e.target.value) })}
                              placeholder="0"
                            />
                            <button
                              onClick={() => removeCustomObservation(c.id)}
                              className="rounded-full bg-red-600 p-1 text-white hover:bg-red-700 shrink-0"
                              title="Remove custom observation"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Button type="button" size="sm" variant="outline" onClick={addCustomObservation}>
              <Plus className="mr-1.5 h-3.5 w-3.5" /> Add Custom Observation
            </Button>
          </CardContent>
        </Card>

        {/* ─── 3. INSPECTION SUMMARY — auto-calculated, read-only ─── */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">3. Inspection Summary (auto-calculated from Observations)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">
              Percentages are calculated automatically from the saved observation quantities (relative to Total No. of
              Tubes). This table is read-only — edit the quantities in the Observations table above.
            </p>
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-[#f1f4f9]">
                    <th className="border-b px-3 py-2 text-left font-semibold">Description</th>
                    <th className="w-24 border-b px-3 py-2 text-center font-semibold">Color Coding</th>
                    <th className="w-28 border-b px-3 py-2 text-center font-semibold">No. of Tubes</th>
                    <th className="w-32 border-b px-3 py-2 text-center font-semibold">Percentage (%)</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.map((r, i) => {
                    const isCountRow = r.description === "Total No. of Tubes" || r.description === "Inspected Tubes";
                    return (
                      // Color Coding column: EMPTY for Total/Inspected, a small
                      // neat colour indicator for the wall-loss, PNG and Plugged
                      // rows (the range is already in Description — no duplicate
                      // text). PNG is a plain magenta dot — no "X" beside it
                      // (client request).
                      <tr key={i} className="bg-white">
                        <td className="border-b px-3 py-1.5 font-semibold text-zinc-900">{r.description}</td>
                        <td className="border-b px-3 py-1.5 text-center">
                          {isCountRow ? null : (
                            <RfetColourDot colourKey={r.colourKey} />
                          )}
                        </td>
                        {/* "-" = the observation field is EMPTY (nothing entered); an entered 0 shows as a real "0" */}
                        <td className="border-b px-3 py-1.5 text-center font-semibold tabular-nums text-zinc-900">{r.quantity !== "-" ? r.quantity : ""}</td>
                        <td className="border-b px-3 py-1.5 text-center font-semibold tabular-nums text-zinc-900">{r.percentage}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        {/* ─── 4. EQUIPMENT – TUBE – EXAMINATION DETAILS ─── */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">4. Equipment – Tube – Examination Details</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-2">
              <Label>Equipment Tag.No.</Label>
              <Input
                value={form.equipment.equipmentTagNo}
                onChange={(e) => updateForm({ equipment: { ...form.equipment, equipmentTagNo: e.target.value } })}
                className="text-sm"
              />
            </div>
            <div className="space-y-2 lg:col-span-2">
              <Label>Equipment Description</Label>
              <Input
                value={form.equipment.equipmentDescription}
                onChange={(e) => updateForm({ equipment: { ...form.equipment, equipmentDescription: e.target.value } })}
                className="text-sm"
              />
            </div>
            <div className="space-y-2">
              <Label>Tube Material</Label>
              <RfetSelect
                fieldKey="tubeMaterial"
                value={form.equipment.tubeMaterial}
                onChange={(v) => updateForm({ equipment: { ...form.equipment, tubeMaterial: v } })}
                placeholder="Select or type"
              />
            </div>
            <div className="space-y-2">
              <Label>Tube Outside Diameter</Label>
              <RfetUnitInput
                unit="mm"
                value={form.equipment.tubeOutsideDiameter}
                onChange={(v) => updateForm({ equipment: { ...form.equipment, tubeOutsideDiameter: v } })}
                placeholder="e.g. 19.05"
              />
            </div>
            <div className="space-y-2">
              <Label>Tube Wall Thickness</Label>
              <RfetUnitInput
                unit="mm"
                value={form.equipment.tubeWallThickness}
                onChange={(v) => updateForm({ equipment: { ...form.equipment, tubeWallThickness: v } })}
                placeholder="e.g. 1.24"
              />
            </div>
            <div className="space-y-2">
              <Label>Tube Length</Label>
              <RfetUnitInput
                unit="mm"
                value={form.equipment.tubeLength}
                onChange={(v) => updateForm({ equipment: { ...form.equipment, tubeLength: v } })}
                placeholder="e.g. 6000"
              />
            </div>
            <div className="space-y-2">
              <Label>Total No. of Tubes</Label>
              {/* Auto-linked to the Observations "Total No. of Tubes" row
                  (client request) — read-only, no duplicate entry. Shows the
                  LIVE register count while filling (obsAuto recomputes at
                  render time on every tube record change); a legacy stored
                  value only shows while no register data exists. The same
                  value prints in the PDF and Word report. */}
              <Input
                type="text"
                inputMode="numeric"
                className="border-sky-300 bg-[#EAF3FB] text-sm"
                value={obsAuto.quantities.TOTAL || form.equipment.totalNoOfTubes || ""}
                readOnly
                title="Automatically linked to the Observations table — Total No. of Tubes"
              />
            </div>
          </CardContent>
        </Card>

        {/* ─── 5. INSTRUMENT USED (+ instrument image inside the table) ─── */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">5. Instrument Used</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div className="space-y-2">
                <Label>Instrument Make &amp; Model</Label>
                <RfetSelect
                  fieldKey="instrumentMakeModel"
                  value={form.instrument.instrumentMakeModel}
                  onChange={(v) => updateForm({ instrument: { ...form.instrument, instrumentMakeModel: v } })}
                  placeholder="Select or type"
                />
              </div>
              <div className="space-y-2">
                <Label>Software Details</Label>
                <RfetSelect
                  fieldKey="softwareDetails"
                  value={form.instrument.softwareDetails}
                  onChange={(v) => updateForm({ instrument: { ...form.instrument, softwareDetails: v } })}
                  placeholder="Select or type"
                />
              </div>
              <div className="space-y-2">
                <Label>Instrument Sl.No.</Label>
                {/* Free text (client request) — no predefined dropdown, any
                    value can be typed. */}
                <Input
                  value={form.instrument.instrumentSlNo}
                  onChange={(e) => updateForm({ instrument: { ...form.instrument, instrumentSlNo: e.target.value } })}
                  placeholder="e.g. 1035762"
                  className="text-sm"
                />
              </div>
              <div className="space-y-2">
                <Label>Probe Used</Label>
                {/* Free text (client request) — no predefined dropdown. */}
                <Input
                  value={form.instrument.probeUsed}
                  onChange={(e) => updateForm({ instrument: { ...form.instrument, probeUsed: e.target.value } })}
                  placeholder="e.g. ID probe – Differential with Bobbin"
                  className="text-sm"
                />
              </div>
              <div className="space-y-2">
                <Label>Probe Sl.No.</Label>
                {/* Free text (client request) — no predefined dropdown. */}
                <Input
                  value={form.instrument.probeSlNo}
                  onChange={(e) => updateForm({ instrument: { ...form.instrument, probeSlNo: e.target.value } })}
                  placeholder="e.g. AVN-RFET-D-183"
                  className="text-sm"
                />
              </div>
              <div className="space-y-2">
                <Label>Probe Diameter (mm)</Label>
                {/* Directly typable numeric input (decimals allowed, e.g. 12.7);
                    the "mm" unit is a fixed non-editable suffix — NO dropdown. */}
                <RfetUnitInput
                  unit="mm"
                  value={form.instrument.probeDiameter}
                  onChange={(v) => updateForm({ instrument: { ...form.instrument, probeDiameter: v } })}
                  placeholder="e.g. 15 or 12.7"
                />
              </div>
              <div className="space-y-2">
                <Label>Length of Probe (m)</Label>
                {/* Plain numeric input — NO dropdown; the "m" unit is a fixed
                    non-editable suffix, so it can never be typed or altered. */}
                <RfetUnitInput
                  unit="m"
                  value={form.instrument.lengthOfProbe}
                  onChange={(v) => updateForm({ instrument: { ...form.instrument, lengthOfProbe: v } })}
                  placeholder="e.g. 15"
                />
              </div>
            </div>
            {/* Instrument images — printed BELOW the Instrument Used table
                as ONE row of TWO equal side-by-side bordered boxes (equal
                size, clean borders, consistent spacing, vertically aligned,
                aspect ratio preserved — never stretched, distorted or
                cropped). LEFT: the STANDARD instrument photograph — the
                default template image shows until a custom upload replaces
                it; Remove deletes the custom upload and restores the
                default. RIGHT: the RFET technical reference image — same
                replace / remove / restore behaviour. Both positions are
                independently manageable and saved with the report. */}
            <div className="rounded-md border p-3">
              <Label className="text-sm font-semibold">Instrument Images (printed below the Instrument Used table — standard instrument LEFT, technical reference RIGHT)</Label>
              <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
                {/* LEFT — Standard Instrument Photograph: custom upload
                    (category INSTRUMENT) or the default template image. */}
                <div className="space-y-1.5">
                  <div className="flex h-[220px] items-center justify-center overflow-hidden rounded-md border border-zinc-300 bg-white p-2">
                    {(photos.INSTRUMENT ?? []).length > 0 ? (
                      <AuthImage
                        src={`/api/rfet/${editingRfetReportId}/photos/${(photos.INSTRUMENT ?? [])[0].id}`}
                        alt="Standard instrument photograph"
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src="/rfet/instrument-olympus-ms5800.png"
                        alt="Standard instrument photograph (default)"
                        className="max-h-full max-w-full object-contain"
                      />
                    )}
                  </div>
                  <p className="text-center text-xs text-muted-foreground">Standard Instrument Photograph{(photos.INSTRUMENT ?? []).length > 0 ? " (custom)" : " (default)"}</p>
                  <div className="flex justify-center gap-2">
                    <label className="cursor-pointer">
                      <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden"
                        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void handleFiles("INSTRUMENT", [f]); }} />
                      <Button size="sm" variant="outline" asChild>
                        <span><RefreshCw className="mr-1.5 h-3.5 w-3.5" />Replace</span>
                      </Button>
                    </label>
                    {(photos.INSTRUMENT ?? []).length > 0 && (
                      <Button size="sm" variant="outline" className="text-red-600 hover:text-red-700"
                        onClick={() => {
                          const p = (photos.INSTRUMENT ?? [])[0];
                          if (p) void removePhoto("INSTRUMENT", p.id);
                        }}>
                        <Trash2 className="mr-2 h-3.5 w-3.5" /> Remove
                      </Button>
                    )}
                  </div>
                </div>
                {/* RIGHT — RFET Technical Reference Image: custom upload
                    (category REFERENCE) or the default diagram. */}
                <div className="space-y-1.5">
                  <div className="flex h-[220px] items-center justify-center overflow-hidden rounded-md border border-zinc-300 bg-white p-2">
                    {(photos.REFERENCE ?? []).length > 0 ? (
                      <AuthImage
                        src={`/api/rfet/${editingRfetReportId}/photos/${(photos.REFERENCE ?? [])[0].id}`}
                        alt="RFET technical reference"
                        className="max-h-full max-w-full object-contain"
                      />
                    ) : (
                      /* eslint-disable-next-line @next/next/no-img-element */
                      <img
                        src="/rfet/reference-diagram.png"
                        alt="RFET technical reference (default)"
                        className="max-h-full max-w-full object-contain"
                      />
                    )}
                  </div>
                  <p className="text-center text-xs text-muted-foreground">Technical Reference — RFET Principle{(photos.REFERENCE ?? []).length > 0 ? " (custom)" : " (default)"}</p>
                  <div className="flex justify-center gap-2">
                    <label className="cursor-pointer">
                      <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden"
                        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void handleFiles("REFERENCE", [f]); }} />
                      <Button size="sm" variant="outline" asChild>
                        <span><RefreshCw className="mr-1.5 h-3.5 w-3.5" />Replace</span>
                      </Button>
                    </label>
                    {(photos.REFERENCE ?? []).length > 0 && (
                      <Button size="sm" variant="outline" className="text-red-600 hover:text-red-700"
                        onClick={() => {
                          const p = (photos.REFERENCE ?? [])[0];
                          if (p) void removePhoto("REFERENCE", p.id);
                        }}>
                        <Trash2 className="mr-2 h-3.5 w-3.5" /> Remove
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* ─── 6. PURPOSE — ONE proper editable rich-text box with a pale
                yellow background so the field visibly reads as editable.
                Select text and apply Bold / Italic / Underline / text colour /
                highlight / alignment (incl. Justify) with the floating
                toolbar — nothing is forced by default; normal text stays
                normal. Content autosaves with the report and is kept
                verbatim: the final PDF and Word documents print ONLY the
                entered text (no yellow background, no box border, no
                editing controls), with formatting preserved. The reference
                sentence stays live (equipment name / ID substituted) until
                the box is edited. ─── */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">6. Purpose</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label className="text-sm font-semibold">Purpose</Label>
              <RichTextArea
                value={rfetRenderPurposeText(form.purposeText1, form)}
                onChange={(v) => updateForm({ purposeText1: v })}
                rows={5}
                showAlignButtons
                editorClassName="bg-[#FFFDE7]"
                placeholder="Purpose of this inspection — type here; select text to format it (bold, italic, underline, colour, highlight, alignment)."
              />
              <p className="text-xs text-muted-foreground">
                Type the purpose directly into this box — it saves automatically with the report. Select text to apply bold,
                italic, underline, text colour, highlighting or alignment (including Justify). No formatting is applied
                automatically — plain text stays plain until you choose otherwise.
              </p>
            </div>
            {/* Additional remarks (optional) and the Optional Image After
                Purpose were REMOVED per client request — no empty
                placeholders or gaps are left behind. */}
          </CardContent>
        </Card>

        {/* ─── 7. TUBE SHEET PHOTOGRAPHS — the upload area lives DIRECTLY
                under this heading (never on another step): click to select,
                multiple photographs, each displays immediately with
                Replace / Remove and an optional caption. ─── */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">7. Tube Sheet Photographs</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-xs text-muted-foreground">
              PNG · JPG · JPEG · WEBP — up to 10 MB each. One photograph per PDF page, numbered automatically
              (Figure 1, Figure 2, …); the figure number — and caption, when entered — print above the image.
            </p>
            {(photos.TUBESHEET ?? []).length > 0 ? (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {(photos.TUBESHEET ?? []).map((p, idx) => (
                  <div key={p.id} className="space-y-1.5">
                    <div className="relative overflow-hidden rounded border bg-zinc-50">
                      <AuthImage
                        src={`/api/rfet/${editingRfetReportId}/photos/${p.id}`}
                        alt={p.caption || `Tube sheet photograph ${idx + 1}`}
                        className="aspect-square w-full object-contain"
                      />
                      <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
                        Figure {idx + 1}
                      </span>
                      <label className="absolute top-2 left-2 cursor-pointer rounded-full bg-white/90 p-1 text-zinc-700 shadow-sm hover:bg-white" title="Replace photograph">
                        <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            e.target.value = "";
                            if (f && editingRfetReportId) void uploadOne("TUBESHEET", f, editingRfetReportId, p.id);
                          }} />
                        <RefreshCw className="h-3 w-3" />
                      </label>
                      <button
                        onClick={() => void removePhoto("TUBESHEET", p.id)}
                        className="absolute top-2 right-2 rounded-full bg-red-600 p-1 text-white hover:bg-red-700"
                        title="Remove photograph"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </div>
                    <Input
                      type="text"
                      className="h-7 text-xs"
                      value={p.caption}
                      onChange={(e) => {
                        const v = e.target.value;
                        setPhotos((ps) => ({
                          ...ps,
                          TUBESHEET: (ps.TUBESHEET ?? []).map((x) => x.id === p.id ? { ...x, caption: v } : x),
                        }));
                      }}
                      onBlur={() => void saveCaption("TUBESHEET", p.id, p.caption)}
                      placeholder={`Figure ${idx + 1} — caption (optional)`}
                    />
                  </div>
                ))}
                <label className="cursor-pointer">
                  <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple className="hidden"
                    onChange={(e) => { void handleFiles("TUBESHEET", e.target.files); e.target.value = ""; }} />
                  <div className="flex aspect-square flex-col items-center justify-center rounded-md border-2 border-dashed border-zinc-300 text-muted-foreground transition-colors hover:border-amber-400 hover:text-amber-700">
                    <Plus className="h-6 w-6" />
                    <span className="mt-1 text-xs">Add more</span>
                  </div>
                </label>
              </div>
            ) : (
              <label className="block cursor-pointer">
                <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple className="hidden"
                  onChange={(e) => { void handleFiles("TUBESHEET", e.target.files); e.target.value = ""; }} />
                <div className="rounded-md border-2 border-dashed border-zinc-300 p-8 text-center transition-colors hover:border-amber-400 hover:bg-zinc-50">
                  <Upload className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />
                  <p className="text-sm font-medium text-zinc-700">Add the tube sheet photographs here</p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    or <span className="text-amber-700 underline">click to select files</span>
                  </p>
                </div>
              </label>
            )}
          </CardContent>
        </Card>

        {/* ─── 8. TUBE IDENTIFICATION AND NUMBERING CONVENTION ─── */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">8. Tube Identification and Numbering Convention</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-2">
              <Label>Inspection viewing face</Label>
              <RfetSelect
                fieldKey="inspectionViewingFace"
                value={form.tubeIdentification.inspectionViewingFace}
                onChange={(v) => updateForm({ tubeIdentification: { ...form.tubeIdentification, inspectionViewingFace: v } })}
                placeholder="Select"
              />
            </div>
            <div className="space-y-2">
              <Label>Tube Numbering</Label>
              <RfetSelect
                fieldKey="tubeNumbering"
                value={form.tubeIdentification.tubeNumbering}
                onChange={(v) => updateForm({ tubeIdentification: { ...form.tubeIdentification, tubeNumbering: v } })}
                placeholder="Select"
              />
            </div>
            {/* Row Numbering and Column Numbering are MUTUALLY EXCLUSIVE:
                selecting one disables + visually blurs the other; each has a
                minus/remove control so the selection can be cleared and the
                other method chosen. Both can never be active together (the
                saved state enforces it too). */}
            <div className={`space-y-2 ${form.tubeIdentification.columnNumbering ? "opacity-60" : ""}`}>
              <div className="flex items-center justify-between">
                <Label>Row Numbering</Label>
                {form.tubeIdentification.rowNumbering && (
                  <button
                    type="button"
                    onClick={() => updateForm({ tubeIdentification: { ...form.tubeIdentification, rowNumbering: "" } })}
                    className="rounded-full bg-red-600 p-1 text-white hover:bg-red-700"
                    title="Remove Row Numbering selection"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
              <RfetSelect
                fieldKey="rowNumbering"
                value={form.tubeIdentification.rowNumbering}
                disabled={!!form.tubeIdentification.columnNumbering}
                dimmed={!!form.tubeIdentification.columnNumbering}
                onChange={(v) => updateForm({
                  tubeIdentification: {
                    ...form.tubeIdentification,
                    rowNumbering: v,
                    columnNumbering: v ? "" : form.tubeIdentification.columnNumbering,
                  },
                })}
                placeholder="Select"
              />
              {form.tubeIdentification.columnNumbering && (
                <p className="text-[10px] leading-tight text-zinc-500">
                  Column Numbering is selected — remove it to enable Row Numbering.
                </p>
              )}
            </div>
            <div className={`space-y-2 ${form.tubeIdentification.rowNumbering ? "opacity-60" : ""}`}>
              <div className="flex items-center justify-between">
                <Label>Column Numbering</Label>
                {form.tubeIdentification.columnNumbering && (
                  <button
                    type="button"
                    onClick={() => updateForm({ tubeIdentification: { ...form.tubeIdentification, columnNumbering: "" } })}
                    className="rounded-full bg-red-600 p-1 text-white hover:bg-red-700"
                    title="Remove Column Numbering selection"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
              </div>
              <RfetSelect
                fieldKey="columnNumbering"
                value={form.tubeIdentification.columnNumbering}
                disabled={!!form.tubeIdentification.rowNumbering}
                dimmed={!!form.tubeIdentification.rowNumbering}
                onChange={(v) => updateForm({
                  tubeIdentification: {
                    ...form.tubeIdentification,
                    columnNumbering: v,
                    rowNumbering: v ? "" : form.tubeIdentification.rowNumbering,
                  },
                })}
                placeholder="Select"
              />
              {form.tubeIdentification.rowNumbering && (
                <p className="text-[10px] leading-tight text-zinc-500">
                  Row Numbering is selected — remove it to enable Column Numbering.
                </p>
              )}
            </div>
          </CardContent>
        </Card>

        {/* ─── 10. TUBE LAYOUT hint (upload lives in Step 3) ─── */}
        {/* ─── 10. TUBE LAYOUT — image uploaded HERE, full PDF page ─── */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">10. Tube Layout and Tube-by-Tube Results</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <SingleImageSlot
              reportId={editingRfetReportId}
              apiUrlPrefix="/api/rfet"
              category="TUBE_LAYOUT"
              photo={(photos.TUBE_LAYOUT ?? [])[0] ?? null}
              onFiles={(files) => void handleFiles("TUBE_LAYOUT", files)}
              onRemove={async () => {
                const p = (photos.TUBE_LAYOUT ?? [])[0];
                if (p) await removePhoto("TUBE_LAYOUT", p.id);
              }}
            />
            <p className="text-xs text-muted-foreground">
              Prints on a full PDF page, centred with its aspect ratio preserved.
            </p>
          </CardContent>
        </Card>

        {/* ─── 11. CALIBRATION STANDARD ─── */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">11. Calibration Standard</CardTitle>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-2 lg:col-span-2">
              <Label>Calibration Tube Standard</Label>
              <RfetSelect
                fieldKey="calibrationTubeStandard"
                value={form.calibration.calibrationTubeStandard}
                onChange={(v) => updateForm({ calibration: { ...form.calibration, calibrationTubeStandard: v } })}
                placeholder="Select or type"
              />
            </div>
            <div className="space-y-2">
              <Label>Tube MOC</Label>
              <RfetSelect
                fieldKey="tubeMoc"
                value={form.calibration.tubeMoc}
                onChange={(v) => updateForm({ calibration: { ...form.calibration, tubeMoc: v } })}
                placeholder="Select or type"
              />
            </div>
            <div className="space-y-2">
              <Label>Tube Outside Diameter</Label>
              <RfetUnitInput unit="mm"
                value={form.calibration.tubeOutsideDiameter}
                onChange={(v) => updateForm({ calibration: { ...form.calibration, tubeOutsideDiameter: v } })}
                placeholder="e.g. 19.05" />
            </div>
            <div className="space-y-2">
              <Label>Tube Wall Thickness</Label>
              <RfetUnitInput unit="mm"
                value={form.calibration.tubeWallThickness}
                onChange={(v) => updateForm({ calibration: { ...form.calibration, tubeWallThickness: v } })}
                placeholder="e.g. 1.24" />
            </div>
            <div className="space-y-2">
              <Label>Tube Length</Label>
              <RfetUnitInput unit="mm"
                value={form.calibration.tubeLength}
                onChange={(v) => updateForm({ calibration: { ...form.calibration, tubeLength: v } })}
                placeholder="e.g. 6000" />
            </div>
            <div className="space-y-2 lg:col-span-3">
              <Label>Artificial Reflectors</Label>
              {/* Checkbox multi-select (client request): any combination of
                  the standard reflector sets can be selected, plus a Custom
                  free-text description typed by the user. Every selection is
                  saved with the report and prints in the PDF / Word export —
                  NOT a single-select dropdown. */}
              <div className="rounded-md border p-3 space-y-2">
                {RFET_REFLECTOR_OPTIONS.map((opt) => {
                  const checked = form.calibration.artificialReflectorSelections.includes(opt);
                  return (
                    <label key={opt} className="flex cursor-pointer items-start gap-2 text-sm">
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 shrink-0 accent-amber-600"
                        checked={checked}
                        onChange={(e) => {
                          const next = e.target.checked
                            ? [...form.calibration.artificialReflectorSelections, opt]
                            : form.calibration.artificialReflectorSelections.filter((s) => s !== opt);
                          updateForm({
                            calibration: {
                              ...form.calibration,
                              artificialReflectorSelections: next,
                              // keep the legacy single-value field in sync for
                              // older consumers (first selection wins)
                              artificialReflectors: next[0] ?? "",
                            },
                          });
                        }}
                      />
                      <span className="leading-snug">{opt}</span>
                    </label>
                  );
                })}
                <label className="flex cursor-pointer items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 shrink-0 accent-amber-600"
                    checked={form.calibration.artificialReflectorsCustom.trim().length > 0}
                    onChange={(e) => {
                      // Unchecking clears the typed Custom text; checking
                      // simply focuses the field for typing.
                      if (!e.target.checked) {
                        updateForm({ calibration: { ...form.calibration, artificialReflectorsCustom: "" } });
                      }
                    }}
                  />
                  <span className="leading-snug">Custom — type your own standard / reflector description</span>
                </label>
                <Textarea
                  rows={2}
                  value={form.calibration.artificialReflectorsCustom}
                  onChange={(e) => updateForm({ calibration: { ...form.calibration, artificialReflectorsCustom: e.target.value } })}
                  placeholder="e.g. ASME Sec-V Article-17 notched CW tubes with 20%, 40% & 60% flaws — describe your own reflector set"
                  className="text-sm"
                />
                <p className="text-xs text-muted-foreground">
                  Tick every reflector set used; several can be selected at once. Custom text is saved and printed in the report.
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* ─── 12. CALIBRATION TUBE RESULTS — image uploaded HERE, half page ─── */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">12. Calibration Tube Results</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <SingleImageSlot
              reportId={editingRfetReportId}
              apiUrlPrefix="/api/rfet"
              category="CALIBRATION_RESULT"
              photo={(photos.CALIBRATION_RESULT ?? [])[0] ?? null}
              onFiles={(files) => void handleFiles("CALIBRATION_RESULT", files)}
              onRemove={async () => {
                const p = (photos.CALIBRATION_RESULT ?? [])[0];
                if (p) await removePhoto("CALIBRATION_RESULT", p.id);
              }}
            />
            <p className="text-xs text-muted-foreground">
              Prints in a half-page layout, centred, aspect ratio preserved.
            </p>
          </CardContent>
        </Card>

        {/* ─── 13. REFERENCE DOCUMENTS — add / edit / delete / restore ─── */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">13. Reference Documents</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-[#f1f4f9]">
                    <th className="w-16 border-b px-3 py-2 text-center font-semibold">Sl.No.</th>
                    <th className="border-b px-3 py-2 text-left font-semibold">Reference Document</th>
                    <th className="w-10 border-b px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {(() => {
                    // Sl.No. is derived from the ACTIVE list position — it
                    // renumbers automatically after every add/delete/restore.
                    let n = 0;
                    return form.referenceDocs.filter((d) => !d.deleted).map((d) => {
                      n += 1;
                      return (
                        <tr key={d.id}>
                          <td className="border-b px-3 py-1.5 text-center tabular-nums">{n}</td>
                          <td className="border-b px-3 py-1.5">
                            <Input
                              value={d.text}
                              onChange={(e) => patchReferenceDoc(d.id, { text: e.target.value })}
                              placeholder="Reference document or standard"
                              className="text-sm"
                            />
                          </td>
                          <td className="border-b px-3 py-1.5 text-center">
                            <Button size="sm" variant="ghost" onClick={() => deleteReferenceDoc(d.id)}
                              title="Delete (recoverable via Restore)">
                              <Trash2 className="h-4 w-4 text-red-600" />
                            </Button>
                          </td>
                        </tr>
                      );
                    });
                  })()}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between">
              <Button size="sm" variant="outline" onClick={addReferenceDoc}>
                <Plus className="mr-1.5 h-3.5 w-3.5" /> Add Reference
              </Button>
              <span className="text-xs text-muted-foreground">
                Serial numbers renumber automatically; deleted entries stay recoverable.
              </span>
            </div>
            {(() => {
              const deletedDocs = form.referenceDocs.filter((d) => d.deleted);
              if (deletedDocs.length === 0) return null;
              return (
                <div className="rounded-md border border-dashed p-3">
                  <p className="mb-2 text-xs font-semibold text-muted-foreground">
                    Deleted references — recoverable this session and after save/reopen
                  </p>
                  <div className="space-y-2">
                    {deletedDocs.map((d) => (
                      <div key={d.id} className="flex items-center justify-between gap-3">
                        <span className="truncate text-sm text-muted-foreground">
                          {d.text.trim() || "(empty entry)"}
                        </span>
                        <Button size="sm" variant="outline" onClick={() => restoreReferenceDoc(d.id)}>
                          <Undo2 className="mr-1.5 h-3.5 w-3.5" /> Restore
                        </Button>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}
            <p className="text-xs text-muted-foreground">
              The report's standard entries are present by default; add further standards, reword any entry,
              delete entries from the active report or restore previously deleted ones. Only the active
              reference documents print in the final PDF and Word report.
            </p>
          </CardContent>
        </Card>

        {/* ─── 14. PERSONNEL QUALIFICATION AND CERTIFICATION ─── */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">14. Personnel Qualification and Certification</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="overflow-x-auto rounded-md border">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-[#f1f4f9]">
                    <th className="w-16 border-b px-3 py-2 text-center font-semibold">Sl.No.</th>
                    <th className="border-b px-3 py-2 text-left font-semibold">Name</th>
                    <th className="border-b px-3 py-2 text-left font-semibold">Position</th>
                    <th className="border-b px-3 py-2 text-left font-semibold">Qualification</th>
                    <th className="w-10 border-b px-3 py-2" />
                  </tr>
                </thead>
                <tbody>
                  {form.personnel.map((p, i) => (
                    // Every row is a plain, editable, white entry — no locked
                    // prefill block, no coloured background anywhere.
                    <tr key={p.id} className="bg-white">
                      <td className="border-b px-3 py-1.5 text-center tabular-nums">{i + 1}</td>
                      <td className="border-b px-3 py-1.5">
                        <Input className="h-8 text-sm" value={p.name}
                          onChange={(e) => patchPersonnelRow(p.id, { name: e.target.value })}
                          placeholder="Name" />
                      </td>
                      <td className="border-b px-3 py-1.5">
                        {/* Multi-line (client request): Enter / Shift+Enter
                            inserts a line break — no form submit, no section
                            change; line breaks are preserved in the save and
                            printed in the PDF / Word report. */}
                        <Textarea className="min-h-8 text-sm" rows={2} value={p.position}
                          onChange={(e) => patchPersonnelRow(p.id, { position: e.target.value })}
                          placeholder="Position / Designation" />
                      </td>
                      <td className="border-b px-3 py-1.5">
                        <Textarea className="min-h-8 text-sm" rows={2} value={p.qualification}
                          onChange={(e) => patchPersonnelRow(p.id, { qualification: e.target.value })}
                          placeholder="Qualification" />
                      </td>
                      <td className="border-b px-3 py-1.5 text-center">
                        <button
                          onClick={() => removePersonnelRow(p.id)}
                          className="rounded-full bg-red-600 p-1 text-white hover:bg-red-700"
                          title="Remove personnel row"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex items-center justify-between">
              <Button type="button" size="sm" variant="outline" onClick={addPersonnelRow}>
                <Plus className="mr-1.5 h-3.5 w-3.5" /> Add Personnel
              </Button>
              <p className="text-xs text-muted-foreground">
                Every row is editable and saved with the report; add as many personnel rows as required.
              </p>
            </div>
          </CardContent>
        </Card>

        {/* Step 2 navigation */}
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" onClick={() => setStep(1)} disabled={saving}>
            <ArrowLeft className="mr-2 h-4 w-4" /> Previous
          </Button>
          <Button variant="ghost" onClick={() => void saveHeader()} disabled={saving}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            Save Draft
          </Button>
          <Button onClick={() => void proceedToNext()} disabled={saving}>
            Proceed to Next <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        </div>
      </div>
    );
  }

  // ═══ STEP 3 — FINDINGS & PHOTOS ═══
  function renderStep3() {
    const certSections: Array<{ title: string; cat: string; hint: string }> = [
      { title: "ASNT NDT – RFET Level-3 Certificate", cat: "CERT_RFET_L3", hint: "Level-3 certificate scan(s)" },
      { title: "RFET Level-2 Certificates", cat: "CERT_RFET_L2", hint: "Level-2 certificate scan(s) — multiple allowed" },
      { title: "RFET Instrument Calibration Certificate", cat: "CERT_RFET_INSTRUMENT", hint: "Instrument calibration certificate scan(s)" },
    ];
    return (
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <Button variant="ghost" onClick={() => setStep(2)} disabled={saving}>
            <ArrowLeft className="mr-2 h-4 w-4" /> Previous
          </Button>
        </div>

        {/* Tube Layout (section 10) and Calibration Tube Results (section 12)
            images upload DIRECTLY inside those sections in Step 2 — the
            upload controls deliberately live there and nowhere else, so the
            same control is never duplicated in another step. */}

        {/* ─── 15. CERTIFICATES — three separate sections ───
            PDF and image certificates (JPG / JPEG / PNG / WebP) upload
            through /api/rfet/[id]/photos under their own CERT_RFET_*
            categories and are stored permanently (storage/photos/ + an
            RfetPhoto row mapped to this exact report). Every tile keeps its
            original filename with View / Download / Replace / Remove. */}
        {certSections.map((section) => (
          <Card key={section.cat}>
            <CardHeader>
              <CardTitle className="text-base">{section.title}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <p className="text-xs text-muted-foreground">
                {section.hint} — PDF, JPG, JPEG, PNG and WebP are supported; numbered
                automatically; each certificate prints on its own PDF page under this heading.
              </p>
              {(uploadingByCat[section.cat] ?? 0) > 0 ? (
                <p className="flex items-center gap-1.5 text-xs font-medium text-amber-700" role="status" aria-live="polite">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Uploading certificate…
                </p>
              ) : null}
              {(photos[section.cat] ?? []).length > 0 ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                  {(photos[section.cat] ?? []).map((p, idx) => {
                    const photoUrl = `/api/rfet/${editingRfetReportId}/photos/${p.id}`;
                    const isPdf = (p.mimeType ?? "").includes("pdf") || p.fileName.toLowerCase().endsWith(".pdf");
                    return (
                      <div key={p.id} className="space-y-1.5">
                        <div className="relative overflow-hidden rounded border bg-zinc-50">
                          {isPdf ? (
                            <a
                              href={photoUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="flex aspect-square flex-col items-center justify-center gap-1.5 text-zinc-500 hover:text-zinc-700"
                              title="View certificate"
                            >
                              <FileText className="h-10 w-10" />
                              <span className="rounded bg-zinc-200 px-1.5 py-0.5 text-[10px] font-semibold">PDF</span>
                            </a>
                          ) : (
                            <AuthImage
                              src={photoUrl}
                              alt={p.caption || `Certificate ${idx + 1}`}
                              className="aspect-square w-full object-contain"
                            />
                          )}
                          <span className="absolute bottom-1 left-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white">
                            Certificate {idx + 1}
                          </span>
                          <label className="absolute top-2 left-2 cursor-pointer rounded-full bg-white/90 p-1 text-zinc-700 shadow-sm hover:bg-white" title="Replace certificate">
                            <input type="file" accept={CERT_ACCEPT} className="hidden"
                              onChange={(e) => {
                                const f = e.target.files?.[0];
                                e.target.value = "";
                                if (f && editingRfetReportId) void uploadOne(section.cat, f, editingRfetReportId, p.id);
                              }} />
                            <RefreshCw className="h-3 w-3" />
                          </label>
                          <button
                            onClick={() => void removePhoto(section.cat, p.id)}
                            className="absolute top-2 right-2 rounded-full bg-red-600 p-1 text-white hover:bg-red-700"
                            title="Remove certificate"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                        <a
                          href={photoUrl}
                          download={p.fileName}
                          className="block truncate text-[11px] font-medium text-zinc-700 hover:text-zinc-900 hover:underline"
                          title={`Download ${p.fileName}`}
                        >
                          {p.fileName}
                        </a>
                        <div className="flex items-center gap-2 text-[11px]">
                          <a href={photoUrl} target="_blank" rel="noreferrer" className="text-indigo-700 hover:underline">View</a>
                          <a href={photoUrl} download={p.fileName} className="text-indigo-700 hover:underline">Download</a>
                          <button
                            onClick={() => void removePhoto(section.cat, p.id)}
                            className="text-red-600 hover:text-red-700 hover:underline"
                          >Remove</button>
                        </div>
                        <Input
                          type="text"
                          className="h-7 text-xs"
                          value={p.caption}
                          onChange={(e) => {
                            const v = e.target.value;
                            setPhotos((ps) => ({
                              ...ps,
                              [section.cat]: (ps[section.cat] ?? []).map((x) => x.id === p.id ? { ...x, caption: v } : x),
                            }));
                          }}
                          onBlur={() => void saveCaption(section.cat, p.id, p.caption)}
                          placeholder={`Certificate ${idx + 1} — caption (optional)`}
                        />
                      </div>
                    );
                  })}
                  <label className="cursor-pointer">
                    <input type="file" accept={CERT_ACCEPT} multiple className="hidden"
                      onChange={(e) => { void handleFiles(section.cat, e.target.files); e.target.value = ""; }} />
                    <div className="flex aspect-square flex-col items-center justify-center rounded-md border-2 border-dashed border-zinc-300 text-muted-foreground transition-colors hover:border-amber-400 hover:text-amber-700">
                      <Plus className="h-6 w-6" />
                      <span className="mt-1 text-xs">Add more</span>
                    </div>
                  </label>
                </div>
              ) : (
                <label className="block cursor-pointer">
                  <input type="file" accept={CERT_ACCEPT} multiple className="hidden"
                    onChange={(e) => { void handleFiles(section.cat, e.target.files); e.target.value = ""; }} />
                  <div className="rounded-md border-2 border-dashed border-zinc-300 p-6 text-center transition-colors hover:border-amber-400 hover:bg-zinc-50">
                    <Upload className="mx-auto mb-2 h-8 w-8 text-muted-foreground" />
                    <p className="text-sm text-zinc-700">Drag and drop the certificate files here (PDF, JPG, JPEG, PNG)</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      or <span className="text-amber-700 underline">click to select files</span> — multiple files allowed
                    </p>
                  </div>
                </label>
              )}
            </CardContent>
          </Card>
        ))}

        {/* ─── SIGN-OFF — same as VBT Step 3 ─── */}
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Sign-Off (front page)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
              {([
                { key: "signPrepared" as const, label: "Prepared By", cat: "SIGN_PREPARED" },
                { key: "signReviewed" as const, label: "Reviewed By", cat: "SIGN_REVIEWED" },
                { key: "signApproved" as const, label: "Approved By", cat: "SIGN_APPROVED" },
              ]).map((s) => {
                const sig = form[s.key];
                const sigPhoto = (photos[s.cat] ?? [])[0];
                return (
                  <div key={s.key} className="space-y-2 rounded-md border p-3">
                    <div className="flex items-center justify-between">
                      <Label className="text-sm font-semibold">{s.label}</Label>
                      <label className="cursor-pointer">
                        <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden"
                          onChange={(e) => { void handleFiles(s.cat, e.target.files); e.target.value = ""; }} />
                        <Button size="sm" variant="outline" asChild>
                          <span><PenTool className="mr-1.5 h-3.5 w-3.5" />{sigPhoto ? "Replace" : "Upload"} Signature</span>
                        </Button>
                      </label>
                    </div>
                    {sigPhoto && (
                      <div className="flex items-center gap-2">
                        <div className="relative h-10 w-32 rounded border bg-zinc-50">
                          <AuthImage
                            src={`/api/rfet/${editingRfetReportId}/photos/${sigPhoto.id}`}
                            alt="Signature"
                            className="h-full w-full object-contain"
                          />
                        </div>
                        <button
                          onClick={() => void removePhoto(s.cat, sigPhoto.id)}
                          className="rounded-full bg-red-600 p-1 text-white hover:bg-red-700"
                          title="Remove signature"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                    <div className="space-y-1.5">
                      <Label className="text-xs">Name</Label>
                      <Input
                        value={sig.name}
                        onChange={(e) => updateForm({ [s.key]: { ...sig, name: e.target.value } } as Partial<RfetFormState>)}
                        placeholder="e.g. Akhil"
                        className="text-sm"
                      />
                      <Label className="text-xs">Designation</Label>
                      <Input
                        value={sig.designation}
                        onChange={(e) => updateForm({ [s.key]: { ...sig, designation: e.target.value } } as Partial<RfetFormState>)}
                        placeholder="e.g. NDT Technician"
                        className="text-sm"
                      />
                      <Label className="text-xs">Date</Label>
                      {s.key === "signApproved" ? (
                        <div className="flex h-9 w-full items-center rounded-md border bg-zinc-50 px-3 text-sm text-zinc-600">
                          {approvedAt
                            ? new Date(approvedAt).toLocaleDateString("en-GB")
                            : <span className="text-zinc-400">Auto-filled on admin approval</span>}
                        </div>
                      ) : (
                        <RfetDateField
                          value={sig.date}
                          onChange={(v) => updateForm({ [s.key]: { ...sig, date: v } } as Partial<RfetFormState>)}
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {/* Step 3 navigation */}
        <div className="flex items-center gap-2">
          <Button variant="ghost" onClick={() => setStep(2)}>
            <ArrowLeft className="mr-2 h-4 w-4" /> Previous
          </Button>
          <Button variant="ghost" onClick={() => void saveHeader()} disabled={saving}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
            Save Draft
          </Button>
          <Button
            onClick={() => {
              void saveHeader().then(() => {
                if (editingRfetReportId) openRfetReport(editingRfetReportId);
              });
            }}
            disabled={saving || !editingRfetReportId}
          >
            Review Report <ArrowRight className="ml-2 h-4 w-4" />
          </Button>
        </div>
      </div>
    );
  }
}

// ─── Single-image slot (Tube Layout / Calibration Tube Results) ───
// One image per slot; the API replaces the previous image. Preview card
// with Replace / Remove; empty state is a compact drop zone.
function SingleImageSlot({
  reportId,
  apiUrlPrefix,
  category,
  photo,
  onFiles,
  onRemove,
}: {
  reportId: string | null;
  apiUrlPrefix: string;
  category: string;
  photo: RfetPhotoRow | null;
  onFiles: (files: FileList | File[] | null) => void;
  onRemove: () => Promise<void>;
}) {
  if (photo) {
    return (
      <div className="flex flex-wrap items-start gap-4">
        <div className="overflow-hidden rounded border bg-zinc-50" style={{ maxWidth: "420px" }}>
          <AuthImage
            src={`${apiUrlPrefix}/${reportId}/photos/${photo.id}`}
            alt={category}
            className="h-auto max-h-[280px] w-full object-contain"
          />
        </div>
        <div className="flex flex-col gap-2">
          <label className="cursor-pointer">
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; if (f) onFiles([f]); e.target.value = ""; }} />
            <Button size="sm" variant="outline" asChild>
              <span><RefreshCw className="mr-2 h-4 w-4" /> Replace Image</span>
            </Button>
          </label>
          <Button size="sm" variant="outline" className="text-red-600 hover:text-red-700" onClick={() => void onRemove()}>
            <Trash2 className="mr-2 h-4 w-4" /> Remove Image
          </Button>
        </div>
      </div>
    );
  }
  return (
    <label className="block cursor-pointer">
      <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden"
        onChange={(e) => { onFiles(e.target.files); e.target.value = ""; }} />
      <div className="rounded-md border-2 border-dashed border-zinc-300 p-6 text-center transition-colors hover:border-amber-400 hover:bg-zinc-50">
        <Upload className="mx-auto mb-2 h-8 w-8 text-muted-foreground" />
        <p className="text-sm text-zinc-700">Upload the image (PNG · JPG · WEBP · GIF, max 10 MB)</p>
      </div>
    </label>
  );
}

// ─── Primary photo uploader — same UI as the VBT primary-photo block ───
// The selected image is displayed IMMEDIATELY: either the uploaded photo
// (stored against the report) or, for a brand-new report whose header is not
// complete yet, a local object-URL preview until the first Save stores it.
function RfetPrimaryPhotoUploader({
  reportId,
  photo,
  localPreview,
  onUpload,
  onRemove,
  onCaption,
  onCaptionBlur,
}: {
  reportId: string | null;
  photo: RfetPhotoRow | null;
  localPreview?: string | null;
  onUpload: (file: File) => Promise<boolean>;
  onRemove: () => Promise<void>;
  onCaption: (caption: string) => void;
  onCaptionBlur: () => void;
}) {
  const ACCEPTED_TYPES = "image/png,image/jpeg,image/webp,image/gif";
  const ACCEPTED_EXTS = [".png", ".jpg", ".jpeg", ".webp", ".gif"];
  const [uploadStatus, setUploadStatus] = useState<"idle" | "uploading" | "error">("idle");
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [previewKey, setPreviewKey] = useState(0);

  async function handleFile(file: File) {
    if (!file.type.startsWith("image/") || !ACCEPTED_EXTS.some((ext) => file.name.toLowerCase().endsWith(ext))) {
      setUploadError(`"${file.name}" is not a supported image. Allowed: PNG, JPG, JPEG, WebP, GIF.`);
      setUploadStatus("error");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      setUploadError(`"${file.name}" is larger than 10 MB.`);
      setUploadStatus("error");
      return;
    }
    setUploadStatus("uploading");
    setUploadError(null);
    const ok = await onUpload(file);
    if (ok) {
      setUploadStatus("idle");
      setPreviewKey((k) => k + 1);
    } else {
      setUploadError("The upload failed — click the drop zone to try again.");
      setUploadStatus("error");
    }
  }

  if (photo || localPreview) {
    const isStored = Boolean(photo);
    return (
      <div className="flex flex-wrap items-start gap-4">
        <div className="overflow-hidden rounded border bg-zinc-50" style={{ maxWidth: "360px", minWidth: "240px" }}>
          {photo ? (
            <AuthImage
              key={previewKey}
              src={`/api/rfet/${reportId}/photos/${photo.id}`}
              alt="Primary inspection photo"
              className="h-auto max-h-[260px] w-full object-contain"
            />
          ) : (
            /* Local preview — shown instantly after selection, aspect ratio
               and quality preserved (object-contain, no cropping). */
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={localPreview ?? ""}
              alt="Primary inspection photo (preview)"
              className="h-auto max-h-[260px] w-full object-contain"
            />
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className={`flex items-start gap-2 ${isStored ? "text-emerald-700" : "text-amber-700"}`}>
            {isStored ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <Upload className="mt-0.5 h-4 w-4 shrink-0" />}
            <div className="text-xs">
              <p className="font-semibold">
                {isStored ? "Photo uploaded successfully" : "Image ready — stored when the report is saved"}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <label className="cursor-pointer">
              <input type="file" accept={ACCEPTED_TYPES} className="hidden"
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void handleFile(f); }}
                disabled={uploadStatus === "uploading"} />
              <Button size="sm" variant="outline" asChild disabled={uploadStatus === "uploading"}>
                <span>
                  {uploadStatus === "uploading"
                    ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Uploading…</>
                    : <><RefreshCw className="mr-2 h-4 w-4" /> Replace Photo</>}
                </span>
              </Button>
            </label>
            <Button size="sm" variant="outline" className="text-red-600 hover:text-red-700"
              onClick={() => void onRemove()} disabled={uploadStatus === "uploading" || !photo}>
              <Trash2 className="mr-2 h-4 w-4" /> Remove Photo
            </Button>
          </div>
          <Input
            type="text"
            className="h-8 text-sm"
            value={photo?.caption ?? ""}
            onChange={(e) => onCaption(e.target.value)}
            onBlur={onCaptionBlur}
            placeholder="Caption printed above the photograph (optional)"
          />
          {uploadStatus === "error" && uploadError && (
            <div className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-700">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <div className="flex-1">
                <p className="font-semibold">Upload failed</p>
                <p className="mt-0.5">{uploadError}</p>
              </div>
              <button onClick={() => { setUploadStatus("idle"); setUploadError(null); }}
                className="shrink-0 text-red-500 hover:text-red-700" title="Dismiss">
                <X className="h-3 w-3" />
              </button>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <label className="block cursor-pointer">
      <input type="file" accept={ACCEPTED_TYPES} className="hidden"
        onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void handleFile(f); }}
        disabled={uploadStatus === "uploading"} />
      <div className={`rounded-md border-2 border-dashed p-8 text-center transition-colors ${
        uploadStatus === "error" ? "border-red-300 bg-red-50" : "border-zinc-300 hover:border-amber-400 hover:bg-zinc-50"
      } ${uploadStatus === "uploading" ? "opacity-60" : ""}`}>
        {uploadStatus === "uploading"
          ? <Loader2 className="mx-auto mb-3 h-10 w-10 animate-spin text-muted-foreground" />
          : <Upload className="mx-auto mb-3 h-10 w-10 text-muted-foreground" />}
        <p className="text-sm font-medium text-zinc-700">
          {uploadStatus === "uploading" ? "Uploading…" : "Drag and drop the primary inspection photograph here"}
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          or <span className="text-amber-700 underline">click to select a file</span> (PNG · JPG · JPEG · WEBP, max 10 MB)
        </p>
        {uploadStatus === "error" && uploadError && (
          <p className="mt-2 text-xs text-red-600">{uploadError}</p>
        )}
      </div>
    </label>
  );
}
