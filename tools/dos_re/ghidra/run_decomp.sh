#!/bin/sh
# Decompile the unmodified 1994 kernel (MAIN.EXE) with Ghidra in batch mode.
#
#   tools/dos_re/ghidra/run_decomp.sh            -> out/ghidra/decomp_raw.c (every function)
#   then: python3 tools/dos_re/ghidra/decomp.py  -> out/ghidra/decomp.c (file seg:off names, DG[...] data refs)
#
# Ghidra 12.2 and the JDK 25 it requires live in tools/vendor/ (downloaded by setup_vendor.sh; not project source).
# The program is imported from a COPY in out/ghidra/ so the read-only original directory is never
# touched by the tool.
set -eu
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
JDK=$(ls -d "$ROOT"/tools/vendor/jdk25/jdk-* | head -1)/Contents/Home
GHIDRA=$(ls -d "$ROOT"/tools/vendor/ghidra/ghidra_* | head -1)
OUT="$ROOT/out/ghidra"
mkdir -p "$OUT/proj"
[ -f "$OUT/MAIN.EXE" ] || cp "$ROOT/dos_game/Uncharted.Waters.2/sea2/MAIN.EXE" "$OUT/MAIN.EXE"
export JAVA_HOME="$JDK"
export PATH="$JDK/bin:$PATH"
rm -f "$OUT/decomp_raw.c"
# every call target found by the byte sweep (exe_map.py) becomes a function entry as well
python3 - "$ROOT/tools/dos_re" "$OUT/starts.txt" <<'PY'
import sys
sys.path.insert(0, sys.argv[1])
import exe_map
m = exe_map.build()
with open(sys.argv[2], "w") as f:
    for fo in m["starts"]:
        seg, off = m["canon"].get(fo, (fo >> 4, fo & 15))
        if seg * 16 + off != fo:
            seg, off = fo >> 4, fo & 15
        f.write(f"{seg + 0x1000:x}:{off:04x}\n")
print("starts:", len(m["starts"]))
PY
"$GHIDRA/support/analyzeHeadless" "$OUT/proj" UW2 \
    -import "$OUT/MAIN.EXE" -overwrite \
    -processor "x86:LE:16:Real Mode" -cspec default \
    -analysisTimeoutPerFile 5400 \
    -scriptPath "$ROOT/tools/dos_re/ghidra" \
    -preScript MakeFunctions.java "$OUT/starts.txt" \
    -postScript DecompAll.java "$OUT/decomp_raw.c"
ls -la "$OUT/decomp_raw.c"
