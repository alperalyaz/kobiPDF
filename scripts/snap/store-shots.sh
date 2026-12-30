#!/bin/bash
# Pictures for the Snap Store page, taken from the real snap on a virtual 1920x1080 screen.
#   store-shots.sh <folder with sample PDFs> <output folder> <command...>
set -u
docs=$1; out=$2; shift 2
app=("$@")
mkdir -p "$out"
setxkbmap tr
key() { xdotool key --clearmodifiers "$1"; sleep "${2:-1.5}"; }
click() { xdotool mousemove "$1" "$2"; sleep 0.3; xdotool click 1; sleep "${3:-1.5}"; }
shot() { xdotool mousemove 1900 700; sleep 0.7; import -window root -depth 8 "$out/$lang-$1.png"; }

# A handwritten-looking line in the middle of the signature window.
draw() {
  xdotool mousemove 780 560 mousedown 1
  python3 - <<'P' | while read -r x y; do xdotool mousemove "$x" "$y"; sleep 0.01; done
from math import sin, pi
for i in range(121):
    t = i / 120
    print(int(780 + 360 * t + 22 * sin(t * 14 * pi)), int(545 - 48 * sin(t * 9 * pi) * (1 - 0.65 * t)))
P
  xdotool mouseup 1; sleep 1
}

for lang in tr en; do
  # Button positions follow from the width of the labels in each language.
  if [ $lang = tr ]; then
    file=Fiyat-Teklifi.pdf word=Hidrolik toggle=1720 edit=597 sign=944 pages=440
  else
    file=Quotation.pdf word=Hydraulic toggle=1753 edit=518 sign=856 pages=392
  fi
  "${app[@]}" "$docs/$file" > /dev/null 2>&1 &
  sleep 14
  click $toggle 17
  key ctrl+0 2
  shot 1-view
  click $edit 137
  click 970 415
  shot 2-edit
  key Escape; key Escape; key v
  key ctrl+f 2
  xdotool type --delay 90 "$word"; key Return 3; key Escape
  shot 3-search
  click 19 215
  click $sign 137 3
  draw
  shot 4-signature
  key Escape
  click $pages 86
  shot 5-pages
  pkill -9 -x kobipdf; sleep 3
done
