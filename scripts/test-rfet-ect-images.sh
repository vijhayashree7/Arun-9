#!/usr/bin/env bash
# RFET + ECT instrument/reference image E2E — the client's verification flow:
# defaults before replacement → replace each position → save/refresh/reopen →
# PDF + Word show the right images → remove restores the default.
set -uo pipefail
BASE="http://localhost:3000"
JAR="$(mktemp)"; OUT="$(mktemp -d)"
PASS=0; FAIL=0
ok(){ PASS=$((PASS+1)); echo "  ✓ $1"; }
bad(){ FAIL=$((FAIL+1)); echo "  ✗ $1"; }
check(){ if [ "$2" = "1" ]; then ok "$1"; else bad "$1"; fi }
STAMP=$(date +%s)

curl -s -c "$JAR" -H 'Content-Type: application/json' -d '{"email":"admin@inspections.demo","password":"ArunTech@123"}' "$BASE/api/auth" -o /dev/null
# distinctively-sized custom test images (aspect distinguishes them in the PDF)
python3 - "$OUT" <<'PYEOF'
import sys
from PIL import Image, ImageDraw
out = sys.argv[1]
im = Image.new("RGB", (640, 360), (10, 90, 140))   # 16:9 → custom instrument
d = ImageDraw.Draw(im); d.text((240, 170), "CUSTOM INSTRUMENT", fill="white")
im.save(f"{out}/custom-instrument.png")
im2 = Image.new("RGB", (720, 240), (110, 20, 60))  # 3:1 → custom reference
d = ImageDraw.Draw(im2); d.text((260, 110), "CUSTOM REFERENCE", fill="white")
im2.save(f"{out}/custom-reference.png")
PYEOF

make_report() { # $1 module  $2 reportNumber → sets globals API + RID
  API="api/$1"
  RID=$(curl -s -b "$JAR" -H 'Content-Type: application/json' \
    -d "{\"reportNumber\":\"$2\",\"clientId\":\"cmvw1lel70000q29l6wgpjrqd\",\"plantId\":\"cmvw1lel80002q29l7x9ty2ne\",\"location\":\"Chennai\",\"inspectorName\":\"E2E Inspector\"}" \
    "$BASE/$API" | python3 -c "import json,sys;print(json.load(sys.stdin).get('id',''))")
}
absorb(){ local p f; p=$(printf '%s\n' "$1" | tail -n1 | awk '{print $1}'); f=$(printf '%s\n' "$1" | tail -n1 | awk '{print $2}'); PASS=$((PASS+${p:-0})); FAIL=$((FAIL+${f:-0})); }

img_dims_page() { # $1 pdf  $2 page → "WxH" list of embedded images
  pdfimages -list -f "$2" -l "$2" "$1" 2>/dev/null | tail -n +3 | awk '{print $4"x"$5}' | tr '\n' ' '
}
find_page() { # $1 pdf $2 needle → first page containing needle
  local n total
  total=$(pdfinfo "$1" 2>/dev/null | awk '/^Pages/{print $2}')
  for ((n=1; n<=total; n++)); do
    pdftotext -layout -f "$n" -l "$n" "$1" - 2>/dev/null | grep -q "$2" && { echo "$n"; return; }
  done
  echo 0
}

for MOD in rfet ect; do
  echo "════ $MOD ════"
  make_report "$MOD" "E2E-${MOD^^}-IMG-$STAMP"
  check "$MOD report created ($RID)" "$([[ ${#RID} -gt 10 ]] && echo 1 || echo 0)"

  echo "-- 1. DEFAULTS before any replacement --"
  code=$(curl -s -b "$JAR" -o "$OUT/$MOD-default.pdf" -w "%{http_code}" "$BASE/$API/$RID/pdf")
  check "$MOD default PDF 200" "$([[ "$code" == 200 ]] && echo 1 || echo 0)"
  PG=$(find_page "$OUT/$MOD-default.pdf" "Instrument Make & Model")
  check "Instrument Used section found (page $PG)" "$([[ "$PG" != 0 ]] && echo 1 || echo 0)"
  DIMS=$(img_dims_page "$OUT/$MOD-default.pdf" "$PG")
  echo "    embedded images on page: $DIMS"
  absorb "$(python3 - "${DIMS}" <<'PYEOF'
import sys
dims = sys.argv[1].split()
dims = dims[2:]  # skip the two page-header logos (ArunTech + client)
# default instrument 500x500 (square, may be resampled to a square-ish box);
# default RFET reference 413x337 / ECT 338x278 — accept any two images with
# the FIRST clearly squarer than the second (instrument 1:1 vs diagram >1.2:1)
def ratio(s):
    w, h = s.lower().replace("x", " ").split()
    return int(w) / int(h)
ok = len(dims) >= 2 and abs(ratio(dims[0]) - 1.0) < 0.35 and ratio(dims[1]) > 1.15
print(("  ✓ two default images in position (instrument left, reference right)" if ok else "  ✗ default images wrong/missing: " + " ".join(dims)), file=sys.stderr)
print("1 0" if ok else "0 1")
PYEOF
)"
  pdftotext -layout -f "$PG" -l "$PG" "$OUT/$MOD-default.pdf" "$OUT/$MOD-page.txt" 2>/dev/null
  absorb "$(python3 - "$OUT/$MOD-page.txt" <<'PYEOF'
import sys
t = " ".join(open(sys.argv[1], encoding="utf-8").read().split())
ok = ("Standard Instrument Photograph" in t) and ("Technical Reference" in t)
print(("  ✓ captions print under both boxes" if ok else "  ✗ captions missing"), file=sys.stderr)
print("1 0" if ok else "0 1")
PYEOF
)"

  echo "-- 2. REPLACE both positions independently --"
  code=$(curl -s -b "$JAR" -F "file=@$OUT/custom-instrument.png;type=image/png" -F "category=INSTRUMENT" -F "caption=" "$BASE/$API/$RID/photos" -o /dev/null -w "%{http_code}")
  check "$MOD INSTRUMENT replaced ($code)" "$([[ "$code" == 200 || "$code" == 201 ]] && echo 1 || echo 0)"
  code=$(curl -s -b "$JAR" -F "file=@$OUT/custom-reference.png;type=image/png" -F "category=REFERENCE" -F "caption=" "$BASE/$API/$RID/photos" -o /dev/null -w "%{http_code}")
  check "$MOD REFERENCE replaced ($code)" "$([[ "$code" == 200 || "$code" == 201 ]] && echo 1 || echo 0)"

  echo "-- 3. persistence after reopen (save/refresh/reopen) --"
  absorb "$(curl -s -b "$JAR" "$BASE/$API/$RID" | python3 -c "
import json, sys
d = json.load(sys.stdin)
photos = d.get('photos') or d.get('reportPhotos') or []
cats = [p.get('category') for p in photos]
ok = 'INSTRUMENT' in cats and 'REFERENCE' in cats
print(('  ✓ both custom uploads persist on reopen' if ok else '  ✗ custom uploads lost'), file=sys.stderr)
print('1 0' if ok else '0 1')")"
  code=$(curl -s -b "$JAR" -o "$OUT/$MOD-custom.pdf" -w "%{http_code}" "$BASE/$API/$RID/pdf")
  PG2=$(find_page "$OUT/$MOD-custom.pdf" "Instrument Make & Model")
  DIMS2=$(img_dims_page "$OUT/$MOD-custom.pdf" "$PG2")
  echo "    embedded images on page: $DIMS2"
  absorb "$(python3 - "${DIMS2}" <<'PYEOF'
import sys
dims = sys.argv[1].split()
dims = dims[2:]  # skip the two page-header logos
def ratio(s):
    w, h = s.lower().replace("x", " ").split()
    return int(w) / int(h)
# custom instrument 640x360 (16:9) then custom reference 720x240 (3:1)
ok = len(dims) >= 2 and ratio(dims[0]) > 1.5 and ratio(dims[1]) > 2.4
print(("  ✓ PDF shows BOTH custom images (instrument then reference)" if ok else "  ✗ custom images not in PDF: " + " ".join(dims)), file=sys.stderr)
print("1 0" if ok else "0 1")
PYEOF
)"

  echo "-- 4. REMOVE one position → only that default restores --"
  PID=$(curl -s -b "$JAR" "$BASE/$API/$RID?category=INSTRUMENT" | python3 -c "
import json, sys
d = json.load(sys.stdin)
items = d.get('items') or d.get('photos') or d
print([p['id'] for p in items if p.get('category') == 'INSTRUMENT'][0])")
  code=$(curl -s -b "$JAR" -X DELETE -o /dev/null -w "%{http_code}" "$BASE/$API/$RID/photos/$PID")
  check "$MOD custom INSTRUMENT deleted ($code)" "$([[ "$code" == 200 ]] && echo 1 || echo 0)"
  code=$(curl -s -b "$JAR" -o "$OUT/$MOD-restored.pdf" -w "%{http_code}" "$BASE/$API/$RID/pdf")
  PG3=$(find_page "$OUT/$MOD-restored.pdf" "Instrument Make & Model")
  DIMS3=$(img_dims_page "$OUT/$MOD-restored.pdf" "$PG3")
  echo "    embedded images on page: $DIMS3"
  absorb "$(python3 - "${DIMS3}" <<'PYEOF'
import sys
dims = sys.argv[1].split()
dims = dims[2:]  # skip the two page-header logos
def ratio(s):
    w, h = s.lower().replace("x", " ").split()
    return int(w) / int(h)
# first back to square default; second still the 3:1 custom
ok = len(dims) >= 2 and abs(ratio(dims[0]) - 1.0) < 0.35 and ratio(dims[1]) > 2.4
print(("  ✓ removal restores ONLY the standard instrument default (reference stays custom)" if ok else "  ✗ restore behaviour wrong: " + " ".join(dims)), file=sys.stderr)
print("1 0" if ok else "0 1")
PYEOF
)"

  echo "-- 5. Word output --"
  code=$(curl -s -b "$JAR" -o "$OUT/$MOD.docx" -w "%{http_code}" "$BASE/$API/$RID/word")
  rm -rf "$OUT/$MOD-w" && mkdir "$OUT/$MOD-w" && (cd "$OUT/$MOD-w" && unzip -q "$OUT/$MOD.docx" 2>/dev/null)
  MEDIA=$(ls "$OUT/$MOD-w/word/media" 2>/dev/null | wc -l)
  absorb "$(python3 - "$OUT/$MOD-w/word/document.xml" <<'PYEOF'
import sys
x = open(sys.argv[1], encoding="utf-8").read()
ok = "Standard Instrument Photograph" in x and "Technical Reference" in x
print(("  ✓ Word prints both image captions (media embedded)" if ok else "  ✗ Word captions missing"), file=sys.stderr)
print("1 0" if ok else "0 1")
PYEOF
)"
  check "$MOD Word 200 + media present ($code, media=$MEDIA >= 2)" "$([[ "$code" == 200 && "$MEDIA" -ge 2 ]] && echo 1 || echo 0)"

  echo "$RID" >> "$OUT/ids-$MOD.txt"
done

echo "== cleanup =="
for f in "$OUT"/ids-*.txt; do
  while read -r RID; do curl -s -b "$JAR" -X DELETE "$BASE/api/$([ "$f" = "$OUT/ids-rfet.txt" ] && echo rfet || echo ect)/$RID" -o /dev/null; done < "$f"
done
echo "== DONE pass=$PASS fail=$FAIL (artifacts: $OUT) =="
