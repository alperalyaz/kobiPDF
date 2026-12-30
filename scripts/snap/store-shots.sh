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

for lang in tr en; do
  if [ $lang = tr ]; then file=Fiyat-Teklifi.pdf word=Hidrolik toggle=1720; else file=Quotation.pdf word=Hydraulic toggle=1753; fi
  "${app[@]}" "$docs/$file" > /dev/null 2>&1 &
  sleep 14
  click $toggle 17
  key ctrl+0 2
  shot 1-view
  key ctrl+f 2
  xdotool type --delay 90 "$word"; key Return 3
  shot 2-search
  key Escape; key Escape
  key ctrl+f 1
  # The remaining pictures depend on where the buttons are; the list view of each tab shows that.
  click 440 86; shot 3-pages
  click 113 86
  click 944 137 3; shot 4-signature
  key Escape
  key ctrl+p 6; shot 5-print
  key Escape
  pkill -9 -x kobipdf; sleep 3
done
