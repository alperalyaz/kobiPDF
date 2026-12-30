#!/bin/bash
# Drives kobiPDF on a virtual X11 screen the way a user would (mouse and keyboard) and checks the files
# it writes. Every step leaves a screenshot. Used by .github/workflows/snap.yml.
#   try-linux.sh <label> <folder with sample PDFs> <output folder> <command...>
set -u
label=$1; docs=$2; out=$3; shift 3
app=("$@")
mkdir -p "$out"
results="$out/$label-results.txt"; : > "$results"
failed=0
pass() { echo "PASS  $1" | tee -a "$results"; }
fail() { echo "FAIL  $1" | tee -a "$results"; failed=1; }
check() { local name=$1; shift; if "$@"; then pass "$name"; else fail "$name"; fi; }
n=0
shot() { n=$((n + 1)); import -window root "$out/$label-$(printf %02d $n)-$1.png"; }
key() { xdotool key --clearmodifiers "$1"; sleep "${2:-1}"; }
click() { xdotool mousemove "$1" "$2"; sleep 0.3; xdotool click 1; sleep "${3:-1}"; }
# Turkish keyboard, so that xdotool finds every letter on a real key.
setxkbmap tr
write() { xdotool type --delay 90 "$1"; sleep 1; }
running() { pgrep -f "$1" > /dev/null; }
has_text() { pdftotext -layout "$1" - 2>/dev/null | grep -qF -- "$2"; }

quote="$docs/Fiyat Teklifi - Şubat Ğüİıöç.pdf"
note="$docs/İrsaliye Notu.pdf"

"${app[@]}" "$quote" > "$out/$label-app.log" 2>&1 &
for _ in $(seq 60); do xdotool search --onlyvisible --name kobiPDF > /dev/null 2>&1 && break; sleep 1; done
sleep 8
win=$(xdotool search --onlyvisible --name kobiPDF | tail -1)
check "window opens" test -n "$win"
xprop -id "$win" WM_CLASS _GTK_APPLICATION_ID _NET_WM_NAME >> "$results" 2>&1
shot opened

# Add Text, then type Turkish letters on the page.
click 517 137
click 1300 640
write 'Türkçe deneme: ğüşıöç ĞÜŞİÖÇ'
shot text-typed
click 640 740
shot text-placed
key ctrl+s 4
shot saved
check "save: added Turkish text is in the file" has_text "$quote" 'Türkçe deneme: ğüşıöç ĞÜŞİÖÇ'
check "save: original text is still there" has_text "$quote" 'Yağ tankı 60 L'
check "save: file is a valid PDF" qpdf --check "$quote" > /dev/null
pdftoppm -r 80 -png -f 1 -l 1 "$quote" "$out/$label-saved-page"

# Save As with a typed name that has no extension.
key ctrl+shift+s 4
shot save-as-dialog
key ctrl+a 0.5
write "$docs/farkli-kayit"
shot save-as-named
key Return 4
shot save-as-done
if [ ! -f "$docs/farkli-kayit.pdf" ]; then key Return 4; shot save-as-second; fi
check "save as: .pdf is added to the name" test -f "$docs/farkli-kayit.pdf"
check "save as: text is in the copy" has_text "$docs/farkli-kayit.pdf" 'Türkçe deneme: ğüşıöç'
check "save as: no file without extension" test ! -e "$docs/farkli-kayit"

# Open dialog.
key ctrl+o 4
shot open-dialog
cp "$note" "$docs/not.pdf"
write "$docs/not.pdf"
key Return 5
shot open-done

# A second start hands its file to the running window.
"${app[@]}" "$note" >> "$out/$label-app.log" 2>&1 &
sleep 6
shot second-instance
check "still one window" test "$(xdotool search --onlyvisible --name kobiPDF | wc -l)" = 1

# The way a file manager opens a PDF: through the installed desktop entry.
desktop=/var/lib/snapd/desktop/applications/kobipdf_kobipdf.desktop
[ -f "$desktop" ] || desktop=/usr/share/applications/kobipdf.desktop # the .deb
if [ -f "$desktop" ]; then
  cp "$note" "$docs/Çift Tıklama.pdf"
  gio launch "$desktop" "$docs/Çift Tıklama.pdf" >> "$out/$label-app.log" 2>&1 &
  sleep 6
  shot desktop-entry
fi

# A PDF outside the home folder: the snap may not read it, and has to say so.
cp "$note" /tmp/disarida.pdf
"${app[@]}" /tmp/disarida.pdf >> "$out/$label-app.log" 2>&1 &
sleep 5
shot outside-home
# Picked in the desktop's file dialog, the same file opens and can be saved.
key ctrl+o 4
write /tmp/disarida.pdf
key Return 5
shot outside-home-dialog
# Add Text is still the active tool.
click 1300 640
write 'EK SATIR'
click 640 900
key ctrl+s 4
shot outside-home-saved
check "file outside home: opens from the dialog and saves" has_text /tmp/disarida.pdf 'EK SATIR'

if [ "${PRINT:-}" = 1 ]; then
  key ctrl+p 6
  shot print-dialog
  click 650 248
  shot print-list
  write SinamaYazici
  key Return
  shot print-chosen
  click 1332 898 12
  shot print-sent
  sleep 10
  printed=$(find "$HOME/spool" -type f -size +0 | head -1)
  check "print: the job reached the printer" test -n "$printed"
  if [ -n "$printed" ]; then
    file "$printed"; pdfinfo "$printed" | grep -E 'Pages|Page size' | tee -a "$results"
    pdftoppm -r 60 -png "$printed" "$out/$label-printed"
  fi
fi
key ctrl+q 1
xdotool search --onlyvisible --name kobiPDF windowclose; sleep 2
shot closed
exit $failed
