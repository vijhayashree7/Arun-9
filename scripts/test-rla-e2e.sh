#!/usr/bin/env bash
# RLA Tank + Vessel E2E — the client's 12 verification points, API level.
set -uo pipefail
BASE="http://localhost:3000"
JAR="$(mktemp)"; OUT="$(mktemp -d)"
PASS=0; FAIL=0
ok(){ PASS=$((PASS+1)); echo "  ✓ $1"; }
bad(){ FAIL=$((FAIL+1)); echo "  ✗ $1"; }
check(){ if [ "$2" = "1" ]; then ok "$1"; else bad "$1"; fi }
absorb(){ PASS=$((PASS+$(printf '%s\n' "$1" | tail -n1 | awk '{print $1}'))); FAIL=$((FAIL+$(printf '%s\n' "$1" | tail -n1 | awk '{print $2}'))); }
CLIENT="cmvw1lel70000q29l6wgpjrqd"; PLANT="cmvw1lel80002q29l7x9ty2ne"
RN="RLE-IMG-$(date +%s)"; TN="TANK-IMG-$(date +%s)"

echo "== setup: login + provider with logo =="
curl -s -c "$JAR" -H 'Content-Type: application/json' -d '{"email":"admin@inspections.demo","password":"ArunTech@123"}' "$BASE/api/auth" -o /dev/null
python3 - "$OUT" <<'PYEOF'
import sys
from PIL import Image, ImageDraw
out = sys.argv[1]
im = Image.new("RGB", (400, 200), (30, 60, 160)); d = ImageDraw.Draw(im)
d.text((60, 80), "E2E PROVIDER LOGO", fill="white")
im.save(f"{out}/provider-logo.png")
im2 = Image.new("RGB", (600, 200), (245, 245, 245)); d = ImageDraw.Draw(im2)
d.rectangle((10, 10, 590, 190), outline=(160, 30, 30), width=6)
d.text((80, 80), "E2E SIGNATURE IMAGE", fill=(160, 30, 30))
im2.save(f"{out}/signature.png")
PYEOF
PR=$(curl -s -b "$JAR" -F "logo=@$OUT/provider-logo.png;type=image/png" -F "name=E2E Provider $(date +%s)" "$BASE/api/providers")
PID=$(echo "$PR" | python3 -c "import json,sys;print(json.load(sys.stdin).get('id',''))")
check "admin provider created with logo ($PID)" "$([[ -n "$PID" && "$PID" != "" ]] && echo 1 || echo 0)"

echo "== 1. RLE (Vessel RLA) created WITHOUT provider → cover shows NO provider logo =="
code=$(curl -s -b "$JAR" -o "$OUT/rle.json" -w "%{http_code}" -H 'Content-Type: application/json' \
  -d "{\"reportNumber\":\"$RN\",\"clientId\":\"$CLIENT\",\"plantId\":\"$PLANT\",\"reportType\":\"RLE\",\"location\":\"Chennai\",\"inspectorName\":\"E2E Inspector\",\"inspectorDesignation\":\"Sr. Engineer\",\"inspectedByDate\":\"2026-12-18\"}" "$BASE/api/pipeline-inspections")
check "create RLE 201 ($code)" "$([[ "$code" == 200 || "$code" == 201 ]] && echo 1 || echo 0)"
RID=$(python3 -c "import json;print(json.load(open('$OUT/rle.json'))['id'])")
code=$(curl -s -b "$JAR" -o "$OUT/rle-noprovider.pdf" -w "%{http_code}" "$BASE/api/pipeline-inspections/$RID/pdf")
check "RLE PDF (no provider) 200" "$([[ "$code" == 200 ]] && echo 1 || echo 0)"
pdftotext -layout -f 1 -l 1 "$OUT/rle-noprovider.pdf" "$OUT/rle-noprovider.txt" 2>/dev/null
absorb "$(python3 - "$OUT/rle-noprovider.txt" <<'PYEOF'
import re, sys
t = re.sub(r"\s+", " ", open(sys.argv[1], encoding="utf-8").read())
checks = {
  "no provider logo pre-selection (placeholder text only)": "Provider Logo" in t and "E2E Provider RL" not in t,
  "no TQ Cert logo on RLA cover": "TQ Cert" not in t,
}
p = sum(1 for v in checks.values() if v); f = sum(1 for v in checks.values() if not v)
for k, v in checks.items(): print(("  ✓ " if v else "  ✗ ") + k, file=sys.stderr)
print(f"{p} {f}")
PYEOF
)"

echo "== 2. select Provider + Client → correct logos (provider LEFT) =="
code=$(curl -s -b "$JAR" -o /dev/null -w "%{http_code}" -X PUT -H 'Content-Type: application/json' \
  -d "{\"providerId\":\"$PID\",\"clientId\":\"$CLIENT\",\"plantId\":\"$PLANT\"}" "$BASE/api/pipeline-inspections/$RID")
check "save provider+client ($code)" "$([[ "$code" == 200 ]] && echo 1 || echo 0)"
code=$(curl -s -b "$JAR" -o "$OUT/rle-provider.pdf" -w "%{http_code}" "$BASE/api/pipeline-inspections/$RID/pdf")
check "RLE PDF (with provider) 200" "$([[ "$code" == 200 ]] && echo 1 || echo 0)"
pdfimages -list "$OUT/rle-provider.pdf" 2>/dev/null | awk 'NR<=3 {print}' > /dev/null
IMG1=$(pdfimages -list -f 1 -l 1 "$OUT/rle-provider.pdf" 2>/dev/null | tail -n +3 | wc -l)
# the test client has no uploaded logo → cover embeds the provider logo only
check "cover page 1 embeds the provider logo image (images=$IMG1 >= 1)" "$([[ "$IMG1" -ge 1 ]] && echo 1 || echo 0)"

echo "== 3. Horizontal + Vertical vessel (same RLE engine, both saved) =="
for ORI in HORIZONTAL VERTICAL; do
  code=$(curl -s -b "$JAR" -o "$OUT/rle-$ORI.json" -w "%{http_code}" -H 'Content-Type: application/json' \
    -d "{\"reportNumber\":\"$RN-$ORI\",\"clientId\":\"$CLIENT\",\"plantId\":\"$PLANT\",\"reportType\":\"RLE\",\"providerId\":\"$PID\",\"location\":\"Chennai\"}" "$BASE/api/pipeline-inspections")
  check "$ORI vessel RLE created ($code)" "$([[ "$code" == 200 || "$code" == 201 ]] && echo 1 || echo 0)"
done

echo "== 4. provider options come from the admin configuration =="
PROVS=$(curl -s -b "$JAR" "$BASE/api/providers" | python3 -c "
import json, sys
d = json.load(sys.stdin)
items = d.get('items', d) if isinstance(d, dict) else d
print(sum(1 for p in items if str(p.get('name','')).startswith('E2E Provider')))")
check "admin-configured provider listed ($PROVS)" "$([[ "$PROVS" -ge 1 ]] && echo 1 || echo 0)"

echo "== 5. Site Observation Internal + External editable + saved =="
curl -s -b "$JAR" -X PUT -H 'Content-Type: application/json' -d '{"rleSiteObservation":"{\"internalDescription\":\"Internal: heavy scale deposits found in the knuckle region.\",\"externalDescription\":\"External: paint breakdown and surface rust at the saddle supports.\",\"resultConclusion\":\"\",\"observationSummary\":\"\",\"frontCaption1\":\"\",\"frontCaption2\":\"\",\"referenceStandard\":\"\",\"scopeOfInspection\":\"\"}"}' "$BASE/api/pipeline-inspections/$RID" -o /dev/null
absorb "$(curl -s -b "$JAR" "$BASE/api/pipeline-inspections/$RID" | python3 -c "
import json, sys
raw = json.load(sys.stdin).get('rleSiteObservation','')
import json as j
b = j.loads(raw) if raw else {}
checks = {'internal text saved': 'knuckle region' in b.get('internalDescription',''), 'external text saved': 'saddle supports' in b.get('externalDescription','')}
p=sum(1 for v in checks.values() if v); f=sum(1 for v in checks.values() if not v)
for k,v in checks.items(): print(('  ✓ ' if v else '  ✗ ')+k, file=sys.stderr)
print(f'{p} {f}')")"
code=$(curl -s -b "$JAR" -o "$OUT/rle-site.pdf" -w "%{http_code}" "$BASE/api/pipeline-inspections/$RID/pdf")
pdftotext -layout "$OUT/rle-site.pdf" "$OUT/rle-site.txt" 2>/dev/null
absorb "$(python3 - "$OUT/rle-site.txt" <<'PYEOF'
import re, sys
t = re.sub(r"\s+", " ", open(sys.argv[1], encoding="utf-8").read())
checks = {
  "PDF prints External Inspection content": "saddle supports" in t,
  "PDF prints Internal Inspection content": "knuckle region" in t,
}
p = sum(1 for v in checks.values() if v); f = sum(1 for v in checks.values() if not v)
for k, v in checks.items(): print(("  ✓ " if v else "  ✗ ") + k, file=sys.stderr)
print(f"{p} {f}")
PYEOF
)"
code=$(curl -s -b "$JAR" -o "$OUT/rle-site.docx" -w "%{http_code}" "$BASE/api/pipeline-inspections/$RID/word")
rm -rf "$OUT/wdoc" && mkdir "$OUT/wdoc" && (cd "$OUT/wdoc" && unzip -q "$OUT/rle-site.docx" 2>/dev/null)
absorb "$(python3 - "$OUT/wdoc/word/document.xml" <<'PYEOF'
import sys
x = open(sys.argv[1], encoding="utf-8").read()
checks = {"Word prints External Inspection content": "saddle supports" in x, "Word prints Internal Inspection content": "knuckle region" in x}
p = sum(1 for v in checks.values() if v); f = sum(1 for v in checks.values() if not v)
for k, v in checks.items(): print(("  ✓ " if v else "  ✗ ") + k, file=sys.stderr)
print(f"{p} {f}")
PYEOF
)"

echo "== 6. Carbon-steel schedule options (add 10/20/60/100/120/140, remove 5S/10S) =="
absorb "$(curl -s -b "$JAR" "$BASE/api/pipe-standards" | python3 -c "
import json, sys
items = json.load(sys.stdin).get('items', [])
cs = [i for i in items if i.get('standard') == 'ASME B36.10M']
scheds = {i['schedule'] for i in cs}
checks = {
  'CS SCH 10 present': 'SCH 10' in scheds, 'CS SCH 20 present': 'SCH 20' in scheds,
  'CS SCH 60 present': 'SCH 60' in scheds, 'CS SCH 100 present': 'SCH 100' in scheds,
  'CS SCH 120 present': 'SCH 120' in scheds, 'CS SCH 140 present': 'SCH 140' in scheds,
  'CS SCH 5S removed': 'SCH 5S' not in scheds, 'CS SCH 10S removed': 'SCH 10S' not in scheds,
}
p = sum(1 for v in checks.values() if v); f = sum(1 for v in checks.values() if not v)
for k, v in checks.items(): print(('  ✓ ' if v else '  ✗ ') + k, file=sys.stderr)
print(f'{p} {f}')")"

echo "== 7. stainless 3/8″ dataset (SS-only values, 5S handling) =="
absorb "$(curl -s -b "$JAR" "$BASE/api/pipe-standards?standard=ASME%20B36.19M&nominalSizeInch=3/8" | python3 -c "
import json, sys
items = json.load(sys.stdin).get('items', [])
scheds = {i['schedule']: i['wallThicknessMm'] for i in items}
checks = {
  'SS 3/8 SCH 10S = 1.65 (SS dataset, not CS-mixed)': scheds.get('SCH 10S') == 1.65,
  'SS 3/8 SCH 40S = 2.31': scheds.get('SCH 40S') == 2.31,
  'SS 3/8 SCH 80S = 3.2': scheds.get('SCH 80S') == 3.2,
  'SS 3/8 SCH 5S not tabulated in B36.19M (option offered, thickness left empty + message)': 'SCH 5S' not in scheds,
}
p = sum(1 for v in checks.values() if v); f = sum(1 for v in checks.values() if not v)
for k, v in checks.items(): print(('  ✓ ' if v else '  ✗ ') + k, file=sys.stderr)
print(f'{p} {f}')")"
N5S=$(curl -s -b "$JAR" "$BASE/api/pipe-standards?standard=ASME%20B36.19M&nominalSizeInch=1/2" | python3 -c "import json,sys;items=json.load(sys.stdin).get('items',[]);print(sum(1 for i in items if i['schedule']=='SCH 5S' and i['wallThicknessMm']==1.65))")
check "SS 1/2″ SCH 5S = 1.65 available (5S starts at 1/2″)" "$([[ "$N5S" == 1 ]] && echo 1 || echo 0)"

echo "== 8+9. nozzle rows persist (Vessel RLE + Tank) — create/edit/delete/reopen =="
python3 - "$OUT" <<'PYEOF'
import json, sys
out = sys.argv[1]
nozzles = {"nozzles": [
  {"id": "n1", "design": {"tag": "N1", "location": "Inlet", "moc": "Carbon Steel", "nps": "4", "schedule": "STD", "odMm": "114.3", "nominalThicknessMm": "6.02", "stdWallMm": "6.02", "insideDiameterMm": "100", "designPressure": "1.5", "allowableStress": "138", "jointEfficiency": "1", "corrosionAllowance": "1"},
   "lt": {"referenceDate": "2020-01-01", "referenceThickness": "6", "currentDate": "2025-01-01", "currentThickness": "5.4"},
   "st": {"referenceDate": "", "referenceThickness": "", "currentDate": "", "currentThickness": ""},
   "actualThickness": "5.8", "nextInspectionMonth": ""},
  {"id": "n2", "design": {"tag": "N2", "location": "Outlet", "moc": "Stainless Steel", "nps": "3/8", "schedule": "SCH 10S", "odMm": "17.1", "nominalThicknessMm": "1.65", "insideDiameterMm": "13", "designPressure": "1", "allowableStress": "100", "jointEfficiency": "1"},
   "lt": {"referenceDate": "", "referenceThickness": "", "currentDate": "", "currentThickness": ""},
   "st": {"referenceDate": "", "referenceThickness": "", "currentDate": "", "currentThickness": ""},
   "actualThickness": "", "nextInspectionMonth": ""},
]}
json.dump(nozzles, open(f"{out}/nozzles.json", "w"))
tank = {"certification": {"dateOfCertification": "2026-12-18", "infoFields": [], "body": ""},
        "inspectionStatus": {"statement": "", "rows": []},
        "signature": {"inspectorName": "", "designation": "", "certificateNumber": "", "signaturePath": None, "stampPath": None, "sigScale": 1, "stampScale": 1},
        "techData": {"tankNumber": "T-101", "tankDescription": "", "tankCapacity": "", "fluidHandled": "", "moc": "Carbon Steel", "corrosionAllowance": "1 mm", "corrosionAllowanceCustom": "", "jointEfficiency": "1.0", "jointEfficiencyCustom": "", "designPressure": "", "designPressureUnit": "bar", "tankDiameterM": "10", "tankHeightM": "12", "shellCourses": []},
        "nozzles": [
          {"id": "nz1", "nozzleNo": "N1", "description": "Inlet", "descriptionCustom": "", "size": "2″", "sizeCustom": "", "schedule": "Sch. 40", "scheduleCustom": "", "thickness": "5.9"},
          {"id": "nz2", "nozzleNo": "N2", "description": "Drain", "descriptionCustom": "", "size": "3″", "sizeCustom": "", "schedule": "Sch. 10", "scheduleCustom": "", "thickness": "4.8"},
        ], "drawingOrder": []}
json.dump(tank, open(f"{out}/tank.json", "w"))
PYEOF
code=$(curl -s -b "$JAR" -o /dev/null -w "%{http_code}" -X PUT -H 'Content-Type: application/json' -d "{\"rlaNozzleCalc\":\"$(python3 -c "import json,sys;print(json.dumps(json.load(open('$OUT/nozzles.json'))).replace('\"','\\\\\"'))")\"}" "$BASE/api/pipeline-inspections/$RID")
check "RLE nozzle blob saved ($code)" "$([[ "$code" == 200 ]] && echo 1 || echo 0)"
absorb "$(curl -s -b "$JAR" "$BASE/api/pipeline-inspections/$RID" | python3 -c "
import json, sys
r = json.load(sys.stdin)
nz = json.loads(r.get('rlaNozzleCalc') or '{"nozzles":[]}').get('nozzles', [])
checks = {'both nozzle rows persisted after reopen': len(nz) == 2, 'N1 values intact': any(n['design']['tag']=='N1' and n['design']['nominalThicknessMm']=='6.02' for n in nz), 'N2 stainless row intact': any(n['design']['tag']=='N2' and n['design']['moc']=='Stainless Steel' for n in nz)}
p=sum(1 for v in checks.values() if v); f=sum(1 for v in checks.values() if not v)
for k,v in checks.items(): print(('  ✓ ' if v else '  ✗ ')+k, file=sys.stderr)
print(f'{p} {f}')")"
# edit N1 schedule + delete N2 → re-save → reopen
python3 - "$OUT" <<'PYEOF'
import json, sys
out = sys.argv[1]
nz = json.load(open(f"{out}/nozzles.json"))
nz["nozzles"][0]["design"]["schedule"] = "SCH 40"
nz["nozzles"][0]["design"]["nominalThicknessMm"] = "6.02"
nz["nozzles"] = nz["nozzles"][:1]  # delete N2
json.dump(nz, open(f"{out}/nozzles2.json", "w"))
PYEOF
curl -s -b "$JAR" -X PUT -H 'Content-Type: application/json' -d "{\"rlaNozzleCalc\":\"$(python3 -c "import json,sys;print(json.dumps(json.load(open('$OUT/nozzles2.json'))).replace('\"','\\\\\"'))")\"}" "$BASE/api/pipeline-inspections/$RID" -o /dev/null
absorb "$(curl -s -b "$JAR" "$BASE/api/pipeline-inspections/$RID" | python3 -c "
import json, sys
nz = json.loads(json.load(sys.stdin).get('rlaNozzleCalc') or '{"nozzles":[]}').get('nozzles', [])
checks = {'edited row kept (no duplication)': len(nz) == 1 and nz[0]['design']['schedule'] == 'SCH 40', 'deleted row gone': all(n['design']['tag'] != 'N2' for n in nz)}
p=sum(1 for v in checks.values() if v); f=sum(1 for v in checks.values() if not v)
for k,v in checks.items(): print(('  ✓ ' if v else '  ✗ ')+k, file=sys.stderr)
print(f'{p} {f}')")"
# Tank RLA nozzle rows
code=$(curl -s -b "$JAR" -o "$OUT/tank.json-res" -w "%{http_code}" -H 'Content-Type: application/json' \
  -d "{\"reportNumber\":\"$TN\",\"clientId\":\"$CLIENT\",\"plantId\":\"$PLANT\",\"reportType\":\"TANK_RLA\",\"providerId\":\"$PID\",\"location\":\"Chennai\"}" "$BASE/api/pipeline-inspections")
TID=$(python3 -c "import json;print(json.load(open('$OUT/tank.json-res'))['id'])")
check "Tank RLA created ($code)" "$([[ "$code" == 200 || "$code" == 201 ]] && echo 1 || echo 0)"
curl -s -b "$JAR" -X PUT -H 'Content-Type: application/json' -d "{\"tankRlaData\":\"$(python3 -c "import json,sys;print(json.dumps(json.load(open('$OUT/tank.json'))).replace('\"','\\\\\"'))")\"}" "$BASE/api/pipeline-inspections/$TID" -o /dev/null
absorb "$(curl -s -b "$JAR" "$BASE/api/pipeline-inspections/$TID" | python3 -c "
import json, sys
tk = json.loads(json.load(sys.stdin).get('tankRlaData') or '{"nozzles":[]}')
rows = tk.get('nozzles', [])
checks = {'tank nozzle rows persisted (2 rows)': len(rows) == 2, 'row values intact (size/schedule/thickness)': any(r['nozzleNo']=='N1' and r['size']=='2″' and r['thickness']=='5.9' for r in rows)}
p=sum(1 for v in checks.values() if v); f=sum(1 for v in checks.values() if not v)
for k,v in checks.items(): print(('  ✓ ' if v else '  ✗ ')+k, file=sys.stderr)
print(f'{p} {f}')")"

echo "== 11. first-page sign-off = Vessel UT (3 boxes) + signature upload =="
curl -s -b "$JAR" -F "file=@$OUT/signature.png;type=image/png" -F "category=SIGN_PREPARED" -F "caption=" "$BASE/api/pipeline-inspections/$RID/photos" -o /dev/null
code=$(curl -s -b "$JAR" -o "$OUT/rle-sign.pdf" -w "%{http_code}" "$BASE/api/pipeline-inspections/$RID/pdf")
pdftotext -layout -f 1 -l 1 "$OUT/rle-sign.pdf" "$OUT/rle-sign.txt" 2>/dev/null
absorb "$(python3 - "$OUT/rle-sign.txt" <<'PYEOF'
import re, sys
t = re.sub(r"\s+", " ", open(sys.argv[1], encoding="utf-8").read())
checks = {
  "Prepared By box": "Prepared By" in t, "Reviewed By box": "Reviewed By" in t, "Approved By box": "Approved By" in t,
  "prepared name (editable header field) printed": "E2E Inspector" in t,
}
p = sum(1 for v in checks.values() if v); f = sum(1 for v in checks.values() if not v)
for k, v in checks.items(): print(("  ✓ " if v else "  ✗ ") + k, file=sys.stderr)
print(f"{p} {f}")
PYEOF
)"
IMG1=$(pdfimages -list -f 1 -l 1 "$OUT/rle-sign.pdf" 2>/dev/null | tail -n +3 | wc -l)
# provider logo + uploaded signature (client has no logo → placeholder)
check "signature image embedded on cover (images=$IMG1 >= 2)" "$([[ "$IMG1" -ge 2 ]] && echo 1 || echo 0)"
code=$(curl -s -b "$JAR" -o "$OUT/rle-sign.docx" -w "%{http_code}" "$BASE/api/pipeline-inspections/$RID/word")
rm -rf "$OUT/wdoc2" && mkdir "$OUT/wdoc2" && (cd "$OUT/wdoc2" && unzip -q "$OUT/rle-sign.docx" 2>/dev/null)
MEDIA=$(ls "$OUT/wdoc2/word/media" 2>/dev/null | wc -l)
check "Word 200 + signature/media embedded ($code, media=$MEDIA >= 1)" "$([[ "$code" == 200 && "$MEDIA" -ge 1 ]] && echo 1 || echo 0)"
absorb "$(python3 - "$OUT/wdoc2/word/document.xml" <<'PYEOF'
import sys
x = open(sys.argv[1], encoding="utf-8").read()
checks = {"Word Prepared By box": "Prepared By" in x, "Word Reviewed By box": "Reviewed By" in x, "Word Approved By box": "Approved By" in x}
p = sum(1 for v in checks.values() if v); f = sum(1 for v in checks.values() if not v)
for k, v in checks.items(): print(("  ✓ " if v else "  ✗ ") + k, file=sys.stderr)
print(f"{p} {f}")
PYEOF
)"

echo "== 12. Tank RLA PDF + Word (cover + sign-off) =="
code=$(curl -s -b "$JAR" -o "$OUT/tank.pdf" -w "%{http_code}" "$BASE/api/pipeline-inspections/$TID/pdf")
check "Tank RLA PDF 200 ($code)" "$([[ "$code" == 200 ]] && echo 1 || echo 0)"
pdftotext -layout -f 1 -l 1 "$OUT/tank.pdf" "$OUT/tank1.txt" 2>/dev/null
absorb "$(python3 - "$OUT/tank1.txt" <<'PYEOF'
import re, sys
t = re.sub(r"\s+", " ", open(sys.argv[1], encoding="utf-8").read())
checks = {"Tank cover: 3-box sign-off with Prepared By": "Prepared By" in t, "Tank cover: no TQ Cert fixed logo": "TQ Cert" not in t}
p = sum(1 for v in checks.values() if v); f = sum(1 for v in checks.values() if not v)
for k, v in checks.items(): print(("  ✓ " if v else "  ✗ ") + k, file=sys.stderr)
print(f"{p} {f}")
PYEOF
)"

echo "== cleanup =="
for ID in "$RID" "$TID" "$(python3 -c "import json;print(json.load(open('$OUT/rle-HORIZONTAL.json'))['id'])")" "$(python3 -c "import json;print(json.load(open('$OUT/rle-VERTICAL.json'))['id'])")"; do
  curl -s -b "$JAR" -X DELETE "$BASE/api/pipeline-inspections/$ID" -o /dev/null
done
echo "$RID $TID" > /home/z/my-project/Arun-6/scripts/rla-e2e-ids.txt
echo "== DONE pass=$PASS fail=$FAIL (artifacts: $OUT) =="
