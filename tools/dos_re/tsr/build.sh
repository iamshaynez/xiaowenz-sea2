#!/bin/sh
# Build the observation tracer and install it where the kernel page stages it from.
#   tools/dos_re/tsr/build.sh            -> game/public/dos-tools/uw2trace.com (+ listing next to the source)
set -e
HERE=$(cd "$(dirname "$0")" && pwd)
GAME=$(cd "$HERE/../../../game" && pwd)
nasm -f bin -l "$HERE/uw2trace.lst" "$HERE/uw2trace.asm" -o "$GAME/public/dos-tools/uw2trace.com"
echo "uw2trace.com: $(stat -f %z "$GAME/public/dos-tools/uw2trace.com") bytes -> game/public/dos-tools/"
# Also build the tiny int 0x65 mailbox compatibility TSR (used only by remaster direct-MAIN autoexec)
nasm -f bin -l "$HERE/endipc.lst" "$HERE/endipc.asm" -o "$GAME/public/dos-tools/endipc.com"
echo "endipc.com: $(stat -f %z "$GAME/public/dos-tools/endipc.com") bytes -> game/public/dos-tools/"
