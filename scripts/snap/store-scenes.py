"""Asks OpenAI for the desk scenes of the store pictures. store-compose.py then puts the real kobiPDF
screens on the green monitors, so the program itself is never drawn by the image model.

The key is typed by its owner, sent only to api.openai.com and not shown or kept.
Existing scenes are not made again; delete one from release/snap-scenes to get a new one.
"""

import base64
import getpass
import json
import re
import sys
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

OUT = Path(__file__).resolve().parents[2] / "release" / "snap-scenes"
API = "https://api.openai.com/v1/"
COMMON = (
    "Photorealistic wide advertising photo. One large modern desktop monitor with a thin black bezel stands in "
    "the centre, seen exactly from the front with no tilt or rotation, its screen a 16:9 rectangle filling about "
    "70 percent of the picture width. The whole screen is one flat, evenly lit pure chroma green (#00FF00) with no "
    "reflections, no text and no icons, and nothing stands in front of it. Nothing else in the picture is green. "
    "No logos, no brand names, no readable text anywhere. Natural light, shallow depth of field, calm and tidy. Scene: "
)
SCENES = {
    "edit": "the office of a small machine workshop in the morning, a mug and a vernier caliper on a wooden desk, "
    "the blurred workshop with metal parts behind a window.",
    "view": "a bright small business office, a notebook, reading glasses and a cup of Turkish tea on the desk, "
    "blurred shelves with binders behind.",
    "signature": "a meeting table in warm afternoon light, a fountain pen and a wooden company stamp next to the "
    "monitor stand, blurred office behind.",
    "search": "an accountant's desk in the evening under a warm desk lamp, a calculator and stacked paper folders "
    "at the side, dark blurred room behind.",
    "pages": "a small warehouse office, a clipboard and small cardboard boxes on the desk, blurred shelves with "
    "boxes behind.",
}


def call(path: str, key: str, body: dict | None = None) -> dict:
    request = urllib.request.Request(
        API + path,
        data=json.dumps(body).encode() if body else None,
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"},
    )
    try:
        with urllib.request.urlopen(request, timeout=300) as answer:
            return json.load(answer)
    except urllib.error.HTTPError as error:
        try:
            detail = json.load(error)["error"]
            text = f"{detail.get('code') or detail.get('type')}: {detail.get('message')}"
        except (ValueError, KeyError, TypeError):
            text = "yanıt okunamadı"
        # OpenAI repeats part of a wrong key in its message.
        raise RuntimeError(f"HTTP {error.code} - {re.sub(r'sk-[^ ]+', '(anahtar)', text)}") from None


def newest_model(key: str) -> str:
    names = [m["id"] for m in call("models", key)["data"]]
    found = [n for n in names if re.fullmatch(r"gpt-image-\d+(\.\d+)?", n)]
    if not found:
        raise RuntimeError("Bu anahtarla kullanılabilen bir gpt-image modeli yok.")
    return max(found, key=lambda n: float(n.removeprefix("gpt-image-")))


def make(name: str, model: str, key: str) -> str:
    body = {"model": model, "prompt": COMMON + SCENES[name], "size": "1536x1024", "quality": "high", "n": 1}
    try:
        data = call("images/generations", key, body)["data"][0]["b64_json"]
    except (RuntimeError, OSError) as error:
        return f"X  {name}: {error}"
    (OUT / f"{name}.png").write_bytes(base64.b64decode(data))
    return f"OK {name}"


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    todo = [n for n in SCENES if not (OUT / f"{n}.png").exists()]
    if not todo:
        print("Bütün sahneler hazır.")
        return 0
    print(f"{len(todo)} sahne üretilecek; ücreti OpenAI hesabınızdan düşer.")
    key = getpass.getpass("OpenAI anahtarı (yazarken görünmez): ").strip()
    try:
        model = newest_model(key)
    except (RuntimeError, OSError) as error:
        print(f"Olmadı: {error}")
        return 1
    print(f"Model: {model}. Bir iki dakika sürebilir...")
    with ThreadPoolExecutor(5) as pool:
        results = list(pool.map(lambda n: make(n, model, key), todo))
    print("\n".join(results))
    return 0 if all(r.startswith("OK") for r in results) else 1


if __name__ == "__main__":
    sys.exit(main())
