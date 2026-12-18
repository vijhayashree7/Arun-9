#!/usr/bin/env bash
# v2 — Exports the COMPLETE ArunTech application as a single ZIP for local
# VS Code use. Updated for the current workspace layout (project root is
# apps/Arun-8) and for FULL data inclusion (upload/ reference templates now
# included; only agent sample data is removed from the STAGED DB copy).
#
# - stages an exact copy of the project (no node_modules/.next/.git/.env/logs)
# - snapshots the live SQLite DB consistently (VACUUM INTO) into the staged tree
# - removes agent sample data + scrubs credentials on the STAGED DB copy only
# - regenerates FILE_INVENTORY.txt from the staged tree
# - zips, then validates: integrity, entry counts vs staged tree, key files,
#   storage/upload assets, the 13 report categories, the LATEST source fixes,
#   and a full extract-and-diff equivalence test
set -euo pipefail

ROOT=/home/z/my-project
APP_ROOT="$ROOT/apps/Arun-8"
STAGE="$ROOT/apps/ArunTech_export_staging"
APP="$STAGE/ArunTech"
ZIP="$ROOT/download/ArunTech_Complete_Application_Latest.zip"

echo "── 1. staging exact copy (rsync, excluding build dirs / secrets / logs)"
rm -rf "$STAGE"; mkdir -p "$APP"
rsync -a \
  --exclude="node_modules/" \
  --exclude=".next/" \
  --exclude=".git/" \
  --exclude=".env" \
  --exclude="*.log" \
  --exclude="*.pid" \
  --exclude="tsconfig.tsbuildinfo" \
  --exclude=".DS_Store" \
  "$APP_ROOT/" "$APP/"
symlinks=$(find "$APP" -type l | wc -l)
echo "staged (symlinks: $symlinks)"

echo "── 2. consistent SQLite snapshot into the staged tree (VACUUM INTO)"
rm -f "$APP/db/custom.db"
node - <<'EOF'
const { DatabaseSync } = require("node:sqlite");
const live = "/home/z/my-project/apps/Arun-8/db/custom.db";
const staged = "/home/z/my-project/apps/ArunTech_export_staging/ArunTech/db/custom.db";
const db = new DatabaseSync(live, { readOnly: true });
db.exec(`VACUUM INTO '${staged}'`);
db.close();
const chk = new DatabaseSync(staged);
const row = chk.prepare("PRAGMA integrity_check").get();
chk.close();
console.log("snapshot integrity:", JSON.stringify(row));
EOF

echo "── 3. remove agent sample data from staged DB"
(cd "$APP_ROOT" && DATABASE_URL="file:$APP/db/custom.db" bun scripts/export-clean-staged-db.ts 2>&1 | grep -vE "^prisma:(query|info)" || true)

echo "── 4. scrub credentials on staged DB (preserves all project data)"
(cd "$APP_ROOT" && DATABASE_URL="file:$APP/db/custom.db" bun scripts/scrub-db-for-export.ts 2>&1 | grep -vE "^prisma:(query|info)" || true)

echo "── 5. regenerate FILE_INVENTORY.txt from staged tree"
(cd "$APP" && find . -type f | sed 's|^\./||' | LC_ALL=C sort > FILE_INVENTORY.txt)
echo "inventory lines: $(wc -l < "$APP/FILE_INVENTORY.txt")"

echo "── 6. zip"
rm -f "$ZIP"
(cd "$STAGE" && zip -rq "$ZIP" ArunTech)

echo "── 7. validate"
echo "── 7a. archive integrity"
unzip -tq "$ZIP" | tail -1

echo "── 7b. entry counts (zip vs staged tree)"
zip_files=$(zipinfo -1 "$ZIP" | grep -vc '/$')
zip_dirs=$(zipinfo -1 "$ZIP" | grep -c '/$')
st_files=$(find "$APP" -type f | wc -l)
st_dirs=$(find "$APP" -type d | wc -l)
echo "zip: $zip_files files / $zip_dirs folders | staged: $st_files files / $st_dirs folders"
[ "$zip_files" = "$st_files" ] && [ "$zip_dirs" = "$st_dirs" ] && echo "COUNT MATCH ✓" || { echo "COUNT MISMATCH ✗"; exit 1; }

echo "── 7c. forbidden entries must be absent (build dirs / secrets / logs)"
zipinfo -1 "$ZIP" > "$STAGE/ziplist.txt"
bad=$(grep -E '^ArunTech/(node_modules/|\.next/|\.git/|dev\.log$|dev-server\.log$|dev\.pid$|server\.log$|tsconfig\.tsbuildinfo$|\.env$)' "$STAGE/ziplist.txt" || true)
if [ -z "$bad" ]; then echo "no forbidden entries ✓"; else echo "FORBIDDEN FOUND ✗"; echo "$bad" | head; exit 1; fi

echo "── 7d. required entries present"
missing=0
for f in ArunTech/package.json ArunTech/package-lock.json ArunTech/bun.lock \
         ArunTech/tsconfig.json ArunTech/next.config.ts ArunTech/tailwind.config.ts \
         ArunTech/postcss.config.mjs ArunTech/eslint.config.mjs ArunTech/components.json \
         ArunTech/.env.example ArunTech/.gitignore ArunTech/README.md \
         ArunTech/prisma/schema.prisma ArunTech/prisma/migrations/0001_initial_schema.sql \
         ArunTech/prisma/migrations/0007_tank_rla_data.sql \
         ArunTech/db/custom.db ArunTech/db/backups/latest.bak \
         ArunTech/src/lib/report-categories.ts ArunTech/src/lib/vutm-rows.ts \
         ArunTech/src/lib/client-logo-mapping.ts \
         ArunTech/src/lib/pdf/pipeline-report.ts ArunTech/src/lib/word/pipeline-report.ts \
         ArunTech/src/components/views/pipeline-report-form-view.tsx \
         ArunTech/src/components/views/pipeline-report-detail-view.tsx \
         ArunTech/src/app/api/pipeline-inspections/route.ts \
         ArunTech/FILE_INVENTORY.txt; do
  grep -Fxq "$f" "$STAGE/ziplist.txt" || { echo "MISSING: $f ✗"; missing=1; }
done
for d in photos drawings certificates logos pdfs tank-rla; do
  n=$(grep -c "^ArunTech/storage/$d/" "$STAGE/ziplist.txt"); echo "storage/$d: $n files"
  [ "$n" -gt 0 ] || missing=1
done
for d in upload public/images public/rfet public/ect prisma/migrations src/app/api src/lib/pdf db/approved-pdfs; do
  n=$(grep -c "^ArunTech/$d/" "$STAGE/ziplist.txt"); echo "$d: $n files"
  [ "$n" -gt 0 ] || { echo "MISSING dir content: $d ✗"; missing=1; }
done
[ "$missing" = 0 ] && echo "all required entries ✓" || exit 1

echo "── 7e. report implementations (13 categories / 25+ report types)"
grep -c 'cat("' "$APP/src/lib/report-categories.ts" | xargs echo "categories defined:"
forms=$(find "$APP/src/components/views" -name "*-report-form-view.tsx" | wc -l)
details=$(find "$APP/src/components/views" -name "*-report-detail-view.tsx" | wc -l)
echo "report form views: $forms | report detail views: $details"
for f in pipeline borescope hosescope ect rfet vbt metro hardness ut-gov rla; do
  find "$APP/src/components/views" -name "$f-report-form-view.tsx" | grep -q . \
    && echo "  ✓ $f report implementation" \
    || { echo "  ✗ MISSING $f report implementation"; missing=1; }
done
# Vessel, Tank and Tank-RLA families live inside the unified pipeline form/detail views.
grep -q "VESSEL_UTM" "$APP/src/components/views/pipeline-report-form-view.tsx" \
  && echo "  ✓ vessel family (VESSEL_UTM/DPT/MPT/WELDSCAN/COMBINED) in pipeline-report-form-view" \
  || { echo "  ✗ vessel family missing"; missing=1; }
grep -q "TANK_UTM" "$APP/src/components/views/pipeline-report-form-view.tsx" \
  && echo "  ✓ tank family (TANK_DPT/MPT/UTM/WELDSCAN/RLA) in pipeline-report-form-view" \
  || { echo "  ✗ tank family missing"; missing=1; }
grep -q "tankRla" "$APP/src/components/views/pipeline-report-form-view.tsx" \
  && [ -f "$APP/src/components/views/tank-rla-report-detail-view.tsx" ] \
  && [ -f "$APP/src/lib/tank-rla-form.ts" ] \
  && [ -f "$APP/src/lib/pdf/tank-rla-report.ts" ] \
  && echo "  ✓ tank-rla report implementation (form in pipeline-report-form-view + dedicated detail/libs)" \
  || { echo "  ✗ tank-rla report implementation missing"; missing=1; }
[ "$missing" = 0 ] && echo "all report implementations ✓" || exit 1

echo "── 7f. latest workspace changes present in staged source"
grep -q "ONE unified row shape for BOTH orientations" "$APP/src/lib/vutm-rows.ts" \
  && echo "  ✓ Vessel UT unified clock-row fix (vutm-rows.ts)" \
  || { echo "  ✗ vutm-rows.ts fix missing"; exit 1; }
! grep -q "directionRowsFromClockRow" "$APP/src/lib/vutm-rows.ts" \
  && echo "  ✓ dead direction-row converters removed" \
  || { echo "  ✗ old converters still present"; exit 1; }
grep -q "Array.isArray(row\[clock\])" "$APP/src/components/views/pipeline-report-form-view.tsx" \
  && echo "  ✓ readings-table array guards (pipeline-report-form-view.tsx)" \
  || { echo "  ✗ render guards missing"; exit 1; }

echo "── 7g. extract-and-diff equivalence test"
rm -rf "$STAGE/_verify"; mkdir -p "$STAGE/_verify"
unzip -q "$ZIP" -d "$STAGE/_verify"
if diff -rq "$STAGE/_verify/ArunTech" "$APP" > "$STAGE/diff.txt" 2>&1; then
  echo "extracted tree identical to staged tree ✓"
else
  echo "DIFFERENCES ✗"; head -20 "$STAGE/diff.txt"; exit 1
fi

echo "── 8. result"
ls -lh "$ZIP" | awk '{print "ZIP size: " $5 "  " $9}'
sha256sum "$ZIP" | awk '{print "sha256: " $1}'
echo "staging kept at $STAGE for inspection"
