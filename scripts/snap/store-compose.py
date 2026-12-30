"""Puts the real kobiPDF screens on the green monitors of release/snap-scenes and adds a headline.

Output: 1920x1080 pictures in release/snap-store. Needs Pillow and numpy.
Usage: python store-compose.py [scene folder] [output folder]
"""

import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parents[2]
SHOTS = ROOT / "docs" / "snap" / "screenshots"
W, H = 1920, 1080
EDGE = 20
SCREEN, TOP = 1330, 66  # width of the monitor's picture and its distance from the top
# scene, real screen, Turkish line, English line; in store order
PICTURES = [
    ("edit", "en-2-edit", "Teklifteki yazıyı yerinde düzeltin", "Fix the text right in your quotation"),
    ("view", "tr-1-view", "PDF'lerinizi rahatça okuyun", "Read your PDFs comfortably"),
    ("signature", "en-4-signature", "İmzanızı atın, kaşenizi basın", "Sign it and add your stamp"),
    ("search", "tr-3-search", "Aradığınızı saniyeler içinde bulun", "Find it in seconds"),
    ("pages", "en-5-pages", "Sayfaları birleştirin, bölün, sıralayın", "Merge, split and reorder pages"),
]


def font(size: int, bold: bool) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype("segoeuib.ttf" if bold else "segoeui.ttf", size)


def frame(image: Image.Image) -> Image.Image:
    """Cuts the photo so that the screen is large, and stretches it a little until the screen is 16:9."""
    quad = corners(green(np.array(image)))
    left, right = quad[[0, 3], 0].mean(), quad[[1, 2], 0].mean()
    top, bottom = quad[[0, 1], 1].mean(), quad[[2, 3], 1].mean()
    across, down = SCREEN / (right - left), SCREEN * 9 / 16 / (bottom - top)
    if not 0.88 < across / down < 1.14:
        raise ValueError("ekranın oranı 16:9'dan çok uzak")
    x = min(max((left + right) / 2 * across - W / 2, 0), image.width * across - W)
    y = min(max(top * down - TOP, 0), image.height * down - H)
    if x < 0 or y < 0:
        raise ValueError("fotoğraf bu yakınlaştırmaya yetmiyor")
    box = (x / across, y / down, (x + W) / across, (y + H) / down)
    return image.resize((W, H), Image.LANCZOS, box=box)


def green(pixels: np.ndarray) -> np.ndarray:
    r, g, b = (pixels[..., i].astype(int) for i in range(3))
    return (g > 90) & (g > r * 1.35) & (g > b * 1.35)


def corners(mask: np.ndarray) -> np.ndarray:
    """Corners of the screen: top left, top right, bottom right, bottom left."""
    # Opening drops stray green specks before looking for the extremes.
    clean = Image.fromarray((mask * 255).astype("uint8")).filter(ImageFilter.MinFilter(9)).filter(ImageFilter.MaxFilter(9))
    y, x = np.nonzero(np.array(clean) > 0)
    if len(x) < mask.size * 0.15:
        raise ValueError("yeşil ekran bulunamadı ya da çok küçük")
    found = [np.argmin(x + y), np.argmax(x - y), np.argmax(x + y), np.argmin(x - y)]
    quad = np.array([(x[i], y[i]) for i in found], float)
    area = 0.5 * abs(np.dot(quad[:, 0], np.roll(quad[:, 1], 1)) - np.dot(quad[:, 1], np.roll(quad[:, 0], 1)))
    if not 0.93 < len(x) / area < 1.07:
        raise ValueError("yeşil alan düzgün bir dörtgen değil")
    return quad


def warp(shot: Image.Image, quad: np.ndarray) -> Image.Image:
    source = [(EDGE, EDGE), (EDGE + shot.width, EDGE), (EDGE + shot.width, EDGE + shot.height), (EDGE, EDGE + shot.height)]
    # The outermost pixels go on past the edge, so an uneven screen edge shows no black.
    shot = Image.fromarray(np.pad(np.array(shot), ((EDGE, EDGE), (EDGE, EDGE), (0, 0)), "edge"))
    rows, values = [], []
    for (x, y), (u, v) in zip(quad, source):
        rows += [[x, y, 1, 0, 0, 0, -u * x, -u * y], [0, 0, 0, x, y, 1, -v * x, -v * y]]
        values += [u, v]
    return shot.transform((W, H), Image.PERSPECTIVE, np.linalg.solve(rows, values), Image.BICUBIC)


def headline(image: Image.Image, turkish: str, english: str) -> Image.Image:
    big, small = font(54, True), font(32, False)
    draw = ImageDraw.Draw(image)
    width = max(draw.textlength(turkish, big), draw.textlength(english, small)) + 110
    left, top = (W - width) / 2, H - 172
    layer = Image.new("RGBA", (W, H))
    box = ImageDraw.Draw(layer)
    box.rounded_rectangle((left, top, left + width, H - 28), 26, fill=(31, 41, 71, 238))
    box.rounded_rectangle((left + 24, top + 28, left + 32, H - 56), 4, fill=(214, 32, 39, 255))
    box.text((left + 58, top + 14), turkish, "white", big)
    box.text((left + 58, top + 86), english, (205, 213, 232, 255), small)
    return Image.alpha_composite(image.convert("RGBA"), layer).convert("RGB")


def main() -> int:
    scenes = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "release" / "snap-scenes"
    out = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "release" / "snap-store"
    out.mkdir(parents=True, exist_ok=True)
    failed = 0
    for number, (scene, shot, turkish, english) in enumerate(PICTURES, 1):
        path = scenes / f"{scene}.png"
        if not path.exists():
            print(f"-  {scene}: sahne yok")
            failed += 1
            continue
        try:
            photo = frame(Image.open(path).convert("RGB"))
            mask = green(np.array(photo))
            quad = corners(mask)
        except ValueError as error:
            print(f"X  {scene}: {error}")
            failed += 1
            continue
        screen = warp(Image.open(SHOTS / f"{shot}.png").convert("RGB"), quad)
        # A little wider than the green, so no green edge is left around the screen.
        cut = Image.fromarray((mask * 255).astype("uint8")).filter(ImageFilter.MaxFilter(7)).filter(ImageFilter.GaussianBlur(1))
        photo.paste(screen, (0, 0), cut)
        target = out / f"{number}-{scene}.png"
        headline(photo, turkish, english).save(target, optimize=True)
        print(f"OK {target.name} {target.stat().st_size // 1024} KB, ekran {np.ptp(quad[:, 0]):.0f}x{np.ptp(quad[:, 1]):.0f}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
