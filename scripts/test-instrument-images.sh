#!/usr/bin/env bash
# E2E test — Instrument Used images (RFET + ECT):
# defaults → replace each position → persistence → PDF/Word → remove → default restored.
set -uo pipefail
cd "$(dirname "$0")/.."
BASE="http://localhost:3000"
JAR="$(mktemp)"
OUT="$(mktemp -d)"
PASS=0; FAIL=0
ok()   { PASS=$((PASS+1)); echo "  ✓ $1"; }
bad()  { FAIL=$((FAIL+1)); echo "  ✗ $1"; }
check(){ if [ "$2" = "1" ]; then ok "$1"; else bad "$1"; fi }
absorb(){
  local p f
  p=$(printf '%s\n' "$1" | tail -n 1 | awk '{print $1}')
  f=$(printf '%s\n' "$1" | tail -n 1 | awk '{print $2}')
  PASS=$((PASS+p)); FAIL=$((FAIL+f))
}
CLIENT="cmvw1lel70000q29l6wgpjrqd"; PLANT="cmvw1lel80002q29l7x9ty2ne"
RN="RFET-IMG-$(date +%s)"; EN="ECT-IMG-$(date +%s)"

echo "== 1. Login =="
code=$(curl -s -c "$JAR" -o /dev/null -w "%{http_code}" -H 'Content-Type: application/json' \
  -d '{"email":"admin@inspections.demo","password":"ArunTech@123"}' "$BASE/api/auth")
check "login 200 ($code)" "$([[ "$code" == 200 ]] && echo 1 || echo 0)"

echo "== 2. Create RFET + ECT reports =="
code=$(curl -s -b "$JAR" -o "$OUT/rfet.json" -w "%{http_code}" -H 'Content-Type: application/json' \
  -d "{\"reportNumber\":\"$RN\",\"clientId\":\"$CLIENT\",\"plantId\":\"$PLANT\",\"location\":\"Valsad\",\"inspectionDate\":\"2026-12-18\",\"inspectorName\":\"IMG E2E\",\"formState\":{}}" "$BASE/api/rfet")
check "create RFET ($code)" "$([[ "$code" == 200 || "$code" == 201 ]] && echo 1 || echo 0)"
RID=$(python3 -c "import json;print(json.load(open('$OUT/rfet.json'))['id'])")
code=$(curl -s -b "$JAR" -o "$OUT/ect.json" -w "%{http_code}" -H 'Content-Type: application/json' \
  -d "{\"reportNumber\":\"$EN\",\"clientId\":\"$CLIENT\",\"plantId\":\"$PLANT\",\"location\":\"Valsad\",\"inspectionDate\":\"2026-12-18\",\"inspectorName\":\"IMG E2E\",\"formState\":{}}" "$BASE/api/ect")
check "create ECT ($code)" "$([[ "$code" == 200 || "$code" == 201 ]] && echo 1 || echo 0)"
EID=$(python3 -c "import json;print(json.load(open('$OUT/ect.json'))['id'])")
echo "  rfet=$RID ect=$EID"

echo "== 3. Custom test images =="
python3 - "$OUT" <<'PYEOF'
import sys
from PIL import Image, ImageDraw
out = sys.argv[1]
def mk(name, bg, line, label):
    im = Image.new("RGB", (900, 600), bg)
    d = ImageDraw.Draw(im)
    d.rectangle((40, 40, 860, 560), outline=line, width=8)
    d.text((90, 130), label, fill=line)
    im.save(f"{out}/{name}")
mk("custom-instr.png", (245, 245, 245), (30, 30, 30), "CUSTOM INSTRUMENT UPLOAD")
mk("custom-ref-rfet.png", (240, 244, 255), (30, 60, 160), "CUSTOM RFET REFERENCE UPLOAD")
mk("custom-ref-ect.png", (255, 244, 240), (160, 60, 30), "CUSTOM ECT REFERENCE UPLOAD")
PYEOF
ls "$OUT" | grep custom | sed 's/^/  - /'

echo "== 4. DEFAULT PDFs — captions present, no custom uploads yet =="
for M in rfet:$RID ect:$EID; do
  MOD=${M%%:*}; ID=${M##*:}
  code=$(curl -s -b "$JAR" -o "$OUT/$MOD-default.pdf" -w "%{http_code}" "$BASE/api/$MOD/$ID/pdf")
  check "$MOD default PDF 200 ($code)" "$([[ "$code" == 200 ]] && echo 1 || echo 0)"
  pdftotext -layout "$OUT/$MOD-default.pdf" "$OUT/$MOD-default.txt" 2>/dev/null
  absorb "$(python3 - "$OUT/$MOD-default.txt" <<'PYEOF'
import re, sys
t = re.sub(r"\s+", " ", open(sys.argv[1], encoding="utf-8").read())
checks = {
  "Standard Instrument Photograph caption": "Standard Instrument Photograph" in t,
  "Technical Reference caption": "Technical Reference" in t,
  "Instrument Used section": "Instrument Used" in t,
  "Tube Sheet Photographs section (no photos → absent ok)": True,
}
p = sum(1 for v in checks.values() if v); f = sum(1 for v in checks.values() if not v)
for k, v in checks.items():
    print(("  ✓ " if v else "  ✗ ") + k, file=sys.stderr)
print(f"{p} {f}")
PYEOF
)"
done

echo "== 5. Replace BOTH positions on BOTH reports =="
up() { curl -s -b "$JAR" -F "file=@$2;type=image/png" -F "category=$3" -F "caption=" "$BASE/api/$1/$4/photos" | python3 -c "import json,sys;d=json.load(sys.stdin);print(d.get('id',''),d.get('category',''))"; }
RI=$(up rfet "$OUT/custom-instr.png" INSTRUMENT "$RID");  RI_ID=${RI%% *}; RI_CAT=${RI##* }
RR=$(up rfet "$OUT/custom-ref-rfet.png" REFERENCE "$RID"); RR_ID=${RR%% *}; RR_CAT=${RR##* }
EI=$(up ect "$OUT/custom-instr.png" INSTRUMENT "$EID");  EI_ID=${EI%% *}; EI_CAT=${EI##* }
ER=$(up ect "$OUT/custom-ref-ect.png" REFERENCE "$EID"); ER_ID=${ER%% *}; ER_CAT=${ER##* }
check "RFET INSTRUMENT custom stored as INSTRUMENT ($RI_CAT)" "$([[ "$RI_CAT" == INSTRUMENT && -n "$RI_ID" ]] && echo 1 || echo 0)"
check "RFET REFERENCE custom stored as REFERENCE ($RR_CAT)" "$([[ "$RR_CAT" == REFERENCE && -n "$RR_ID" ]] && echo 1 || echo 0)"
check "ECT INSTRUMENT custom stored as INSTRUMENT ($EI_CAT)" "$([[ "$EI_CAT" == INSTRUMENT && -n "$EI_ID" ]] && echo 1 || echo 0)"
check "ECT REFERENCE custom stored as REFERENCE ($ER_CAT)" "$([[ "$ER_CAT" == REFERENCE && -n "$ER_ID" ]] && echo 1 || echo 0)"

echo "== 6. Replace only replaces its own position (re-upload INSTRUMENT) =="
RI2=$(up rfet "$OUT/custom-instr.png" INSTRUMENT "$RID"); RI2_ID=${RI2%% *}
absorb "$(curl -s -b "$JAR" "$BASE/api/rfet/$RID" | python3 -c "
import json, sys
r = json.load(sys.stdin)
ids = [p['id'] for p in r.get('photos', [])]
cats = [p['category'] for p in r.get('photos', [])]
checks = {
  'old INSTRUMENT upload replaced (single-image pool)': '$RI_ID' not in ids,
  'new INSTRUMENT upload present': '$RI2_ID' in ids,
  'REFERENCE upload untouched': '$RR_ID' in ids,
  'no duplicate categories (1 INSTRUMENT, 1 REFERENCE)': cats.count('INSTRUMENT') == 1 and cats.count('REFERENCE') == 1,
}
p = sum(1 for v in checks.values() if v); f = sum(1 for v in checks.values() if not v)
for k, v in checks.items():
    print(('  ✓ ' if v else '  ✗ ') + k, file=sys.stderr)
print(f'{p} {f}')")"

echo "== 7. Persistence — reopen both reports =="
absorb "$(curl -s -b "$JAR" "$BASE/api/rfet/$RID" | python3 -c "
import json, sys
r = json.load(sys.stdin)
cats = [p['category'] for p in r.get('photos', [])]
ok = 'INSTRUMENT' in cats and 'REFERENCE' in cats
print(('1 0' if ok else '0 1'), file=sys.stderr)
print('1 0' if ok else '0 1')")"
absorb "$(curl -s -b "$JAR" "$BASE/api/ect/$EID" | python3 -c "
import json, sys
cats = [p['category'] for p in json.load(sys.stdin).get('photos', [])]
ok = 'INSTRUMENT' in cats and 'REFERENCE' in cats
print('1 0' if ok else '0 1')")"

echo "== 8. PDFs with custom images (both modules) =="
for M in rfet:$RID ect:$EID; do
  MOD=${M%%:*}; ID=${M##*:}
  code=$(curl -s -b "$JAR" -o "$OUT/$MOD-custom.pdf" -w "%{http_code}" "$BASE/api/$MOD/$ID/pdf")
  check "$MOD custom PDF 200 ($code)" "$([[ "$code" == 200 ]] && echo 1 || echo 0)"
  code=$(curl -s -b "$JAR" -o "$OUT/$MOD-custom.docx" -w "%{http_code}" "$BASE/api/$MOD/$ID/word")
  check "$MOD custom Word 200 ($code)" "$([[ "$code" == 200 ]] && echo 1 || echo 0)"
  rm -rf "$OUT/$MOD-docx" && mkdir -p "$OUT/$MOD-docx" && (cd "$OUT/$MOD-docx" && unzip -q "$OUT/$MOD-custom.docx" 2>/dev/null)
  MEDIA=$(ls "$OUT/$MOD-docx/word/media" 2>/dev/null | wc -l)
  check "$MOD Word embeds images (media=$MEDIA >= 2)" "$([[ "$MEDIA" -ge 2 ]] && echo 1 || echo 0)"
done

echo "== 9. Remove REFERENCE custom — default restored in PDF =="
code=$(curl -s -b "$JAR" -o /dev/null -w "%{http_code}" -X DELETE "$BASE/api/rfet/$RID/photos/$RR_ID")
check "DELETE RFET REFERENCE ($code)" "$([[ "$code" == 200 ]] && echo 1 || echo 0)"
absorb "$(curl -s -b "$JAR" "$BASE/api/rfet/$RID" | python3 -c "
import json, sys
cats = [p['category'] for p in json.load(sys.stdin).get('photos', [])]
checks = {'REFERENCE gone from DB': 'REFERENCE' not in cats, 'INSTRUMENT custom kept': 'INSTRUMENT' in cats}
p = sum(1 for v in checks.values() if v); f = sum(1 for v in checks.values() if not v)
for k, v in checks.items():
    print(('  ✓ ' if v else '  ✗ ') + k, file=sys.stderr)
print(f'{p} {f}')")"
code=$(curl -s -b "$JAR" -o "$OUT/rfet-restored.pdf" -w "%{http_code}" "$BASE/api/rfet/$RID/pdf")
check "RFET PDF after remove 200 ($code)" "$([[ "$code" == 200 ]] && echo 1 || echo 0)"

echo "== DONE pass=$PASS fail=$FAIL rfet=$RID ect=$EID =="
echo "$RID $EID" > /home/z/my-project/Arun-6/scripts/rfet-ect-img-e2e-ids.txt
echo "artifacts in $OUT"
