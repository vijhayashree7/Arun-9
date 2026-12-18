// ─── RFET report photos: list + upload ───
// Minimal front-page pools only (the RFET technical sections are pending):
//   PRIMARY            — front-page inspection photograph (single; re-upload
//                        replaces — the standard front-page photo slot)
//   SIGN_PREPARED / SIGN_REVIEWED / SIGN_APPROVED — cover signature scans
//                        (single each; re-upload replaces)
// No ECT-specific image pools are copied into RFET.
// Optional replacePhotoId form field: uploads IN PLACE of that record —
// the new file takes the old record's position (sortOrder) and caption,
// so replacing one photograph never renumbers the others.
// Same on-disk storage model as the VBT photo route (storage/photos/,
// sanitized filenames — report numbers legitimately contain slashes).
// Content validation: the declared MIME type must be one of the allowed
// image types AND the file's magic bytes must match it — uploads are never
// trusted by extension alone.
import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getSession } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { writeFileSync, mkdirSync, existsSync, unlinkSync } from "fs";
import { join } from "path";
import { WORKSPACE_ROOT } from "@/lib/workspace-root";

const PHOTO_STORAGE_DIR = `${WORKSPACE_ROOT}/storage/photos`;
const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
const ALLOWED_MIME_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

// Image MIME types plus PDF — PDF is accepted ONLY for the certificate
// pools (the certificate section renders PDF certificates as real pages in
// the PDF/Word exports); the front-page / signature / technical image pools
// stay images-only.
const PDF_MIME_TYPE = "application/pdf";

export const PHOTO_CATEGORIES = [
  "PRIMARY",
  // Technical image pools used by the report sections (these were MISSING
  // from this whitelist once, with the same silent coercion to "PRIMARY"
  // as the certificate pools below — every technical upload replaced the
  // front-page photo and was lost on reload).
  "TUBESHEET",
  "TUBE_LAYOUT",
  "CALIBRATION_RESULT",
  "INSTRUMENT",
  "PURPOSE_IMAGE",
  // Technical reference image printed on the RIGHT of the Instrument Used
  // section (default: public/rfet/reference-diagram.png — a custom upload
  // replaces it, removing the upload restores the default).
  "REFERENCE",
  "SIGN_PREPARED",
  "SIGN_REVIEWED",
  "SIGN_APPROVED",
  // The three certificate sections of the report (Step 3). These were
  // MISSING from this whitelist once — the upload route silently coerced
  // them to "PRIMARY", so every certificate upload replaced the front-page
  // photo and the previous upload, and the certificates never reached the
  // report documents. They are first-class categories now.
  "CERT_RFET_L3",
  "CERT_RFET_L2",
  "CERT_RFET_INSTRUMENT",
] as const;

type PhotoCategory = (typeof PHOTO_CATEGORIES)[number];

function isPhotoCategory(v: string): v is PhotoCategory {
  return (PHOTO_CATEGORIES as readonly string[]).includes(v);
}

/** Strict category resolution for UPLOADS: an unknown category is rejected
    (never silently re-mapped — a coerced category would file the upload
    under the wrong pool and lose it on reload). */
function photoCategoryFromUpload(value: string | null): PhotoCategory | null {
  const v = (value ?? "").trim().toUpperCase();
  return isPhotoCategory(v) ? v : null;
}

/** Lenient resolution for the GET ?category= filter (default PRIMARY). */
function photoCategoryFrom(value: string | null): PhotoCategory {
  const v = (value ?? "").trim().toUpperCase();
  return isPhotoCategory(v) ? v : "PRIMARY";
}

// Magic-byte sniffing (§ content validation): the first bytes must match
// the declared MIME type, otherwise the upload is rejected.
function sniffMime(buf: Buffer): string | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "image/png";
  if (buf.toString("ascii", 0, 4) === "GIF8") return "image/gif";
  if (buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "image/webp";
  if (buf.toString("ascii", 0, 5) === "%PDF-") return "application/pdf";
  return null;
}

export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;

  const report = await db.rfetInspection.findUnique({ where: { id } });
  if (!report) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const isAdmin = session.dashboardRole === "ADMIN";
  if (!isAdmin && report.inspectorId !== session.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  // Optional ?category= filter (default: the PRIMARY pool).
  const requested = photoCategoryFrom(new URL(req.url).searchParams.get("category"));
  const photos = await db.rfetPhoto.findMany({
    where: { rfetInspectionId: id, category: requested },
    orderBy: { sortOrder: "asc" },
  });

  return NextResponse.json({ items: photos });
}

export async function POST(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const session = await getSession(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const { id } = await ctx.params;

  const report = await db.rfetInspection.findUnique({ where: { id } });
  if (!report) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const isAdmin = session.dashboardRole === "ADMIN";
  if (!isAdmin && report.inspectorId !== session.id) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const editableStatuses = ["Draft", "Returned for Revision", "Changes Pending Review"];
  if (!isAdmin && !editableStatuses.includes(report.status)) {
    return NextResponse.json(
      { error: `Cannot upload photos to a report in "${report.status}" state.` },
      { status: 403 },
    );
  }

  const formData = await req.formData();
  const file = formData.get("file") as File | null;
  const caption = formData.get("caption") as string | null;
  // Uploads are STRICT: an unknown / missing category is a 400 — the old
  // behaviour silently re-mapped everything to PRIMARY, which filed
  // certificate uploads under the front-page pool (they disappeared from
  // the certificate sections on reload and even deleted the front page
  // photo, because PRIMARY is a single-image pool).
  const category = photoCategoryFromUpload(
    typeof formData.get("category") === "string" ? String(formData.get("category")) : null,
  );
  if (!category) {
    return NextResponse.json(
      { error: `Invalid category. Allowed: ${PHOTO_CATEGORIES.join(", ")}` },
      { status: 400 },
    );
  }
  const replacePhotoId =
    typeof formData.get("replacePhotoId") === "string"
      ? String(formData.get("replacePhotoId")).trim()
      : "";

  if (!file) {
    return NextResponse.json({ error: "No file provided" }, { status: 400 });
  }
  // PDF certificates are accepted for the certificate pools only — the PDF
  // and Word generators rasterize them into real certificate pages.
  const isCertificateCategory = category.startsWith("CERT_");
  const allowedTypes = isCertificateCategory
    ? [...ALLOWED_MIME_TYPES, PDF_MIME_TYPE]
    : ALLOWED_MIME_TYPES;
  if (!allowedTypes.includes(file.type)) {
    return NextResponse.json(
      {
        error: isCertificateCategory
          ? `Unsupported file type: ${file.type}. Allowed: PDF, JPEG, PNG, WebP, GIF.`
          : `Unsupported file type: ${file.type}. Allowed: JPEG, PNG, WebP, GIF.`,
      },
      { status: 400 },
    );
  }
  if (file.size > MAX_FILE_SIZE) {
    return NextResponse.json(
      { error: `File too large: ${file.size} bytes. Maximum: ${MAX_FILE_SIZE} bytes (10 MB).` },
      { status: 400 },
    );
  }

  // ── Optional in-place replacement ──
  let replaceSortOrder: number | null = null;
  let replaceCaption: string | null = null;
  if (replacePhotoId) {
    const old = await db.rfetPhoto.findUnique({ where: { id: replacePhotoId } });
    if (!old || old.rfetInspectionId !== id) {
      return NextResponse.json({ error: "Photo to replace not found" }, { status: 404 });
    }
    replaceSortOrder = old.sortOrder;
    replaceCaption = old.caption;
    try {
      if (old.filePath && existsSync(old.filePath)) unlinkSync(old.filePath);
    } catch { /* old file already gone */ }
    await db.rfetPhoto.delete({ where: { id: replacePhotoId } });
  }

  const arrayBuffer = await file.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  // Content sniffing — declared type and actual bytes must agree.
  const sniffed = sniffMime(buffer);
  if (!sniffed || sniffed !== file.type) {
    return NextResponse.json(
      { error: `File content does not match its declared type (${file.type}). Upload rejected.` },
      { status: 400 },
    );
  }

  mkdirSync(PHOTO_STORAGE_DIR, { recursive: true });

  // Unique, filesystem-safe filename: report numbers contain slashes.
  // The user-supplied name never reaches the path (no traversal possible).
  const ext = file.type === "image/jpeg" ? "jpg" : file.type.split("/")[1];  const timestamp = new Date().toISOString().replace(/[:.]/g, "-").slice(0, -1) + "Z";
  const randomSuffix = Math.random().toString(36).slice(2, 8);
  const safeReportNumber = report.reportNumber.replace(/[^a-zA-Z0-9._-]+/g, "_");
  const fileName = `${safeReportNumber}_${category}_${timestamp}_${randomSuffix}.${ext}`;
  const filePath = join(PHOTO_STORAGE_DIR, fileName);

  writeFileSync(filePath, buffer);

  // Single-image pools replace their previous image (the two Instrument
  // Used image positions and every signature / front-page slot hold exactly
  // ONE image — a fresh upload replaces it, so no duplicates can pile up).
  const singleImageCategories: string[] = [
    "PRIMARY", "INSTRUMENT", "REFERENCE",
    "SIGN_PREPARED", "SIGN_REVIEWED", "SIGN_APPROVED",
  ];
  if (singleImageCategories.includes(category)) {
    const previous = await db.rfetPhoto.findMany({
      where: { rfetInspectionId: id, category },
    });
    for (const p of previous) {
      try {
        if (p.filePath && existsSync(p.filePath)) unlinkSync(p.filePath);
      } catch { /* old file already gone */ }
    }
    await db.rfetPhoto.deleteMany({ where: { rfetInspectionId: id, category } });
  }

  // sortOrder: in-place replacements keep the replaced record's position;
  // fresh uploads append within the category pool.
  let nextSortOrder: number;
  if (replaceSortOrder !== null) {
    nextSortOrder = replaceSortOrder;
  } else {
    const sameCategory = await db.rfetPhoto.findMany({
      where: { rfetInspectionId: id, category },
      select: { sortOrder: true },
    });
    nextSortOrder = sameCategory.length > 0
      ? Math.max(...sameCategory.map((p) => p.sortOrder)) + 1
      : 0;
  }

  const photo = await db.rfetPhoto.create({
    data: {
      rfetInspectionId: id,
      fileName: file.name,
      filePath,
      fileSize: file.size,
      mimeType: file.type,
      caption: (caption?.trim() || replaceCaption || null),
      sortOrder: nextSortOrder,
      uploadedById: session.id,
      uploadedByName: session.name,
      category,
    },
  });

  await recordAudit({
    userId: session.id,
    userName: session.name,
    action: "UPLOAD",
    entity: "RfetPhoto",
    entityId: photo.id,
    details: replacePhotoId
      ? `Replaced ${category} image in RFET report ${report.reportNumber}`
      : `Uploaded ${category} image to RFET report ${report.reportNumber}`,
  });

  return NextResponse.json(photo, { status: 201 });
}
