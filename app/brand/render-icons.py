#!/usr/bin/env python3
"""Render Opencycle's app icons and splash screens from the SVG sources in app/brand.

Sources (app/brand):
  opencycle-mark.svg                  the open ring, 64 x 64 (splash screens; the in-app
                                      mark in src/components/LunaraMark.tsx uses the same path)
  opencycle-app-icon.svg              iOS App Store icon, web icons, Android legacy icons
  opencycle-round-icon.svg            Android ic_launcher_round
  opencycle-adaptive-foreground.svg   Android adaptive-icon foreground (transparent)
  variants/*.svg                      other icon ideas; not used by the app

Needs rsvg-convert (librsvg; macOS: brew install librsvg) and Pillow. Usage:
  python3 app/brand/render-icons.py                     write every app asset
  python3 app/brand/render-icons.py --previews DIR      also write 1024 px previews of the
                                                        icon and the variants into DIR
The iOS icon, the web icons and the splash screens are written without alpha: App Store
Connect refuses an App Store icon that has an alpha channel.
"""
import io
import re
import subprocess
import sys
from pathlib import Path

from PIL import Image

BRAND = Path(__file__).resolve().parent
APP = BRAND.parent
RES = APP / "android/app/src/main/res"
SPLASH_BACKGROUND = "#FFF8FA"
# The mark's share of the shorter side of a splash screen.
SPLASH_MARK_SHARE = 0.40

DENSITIES = {"mdpi": 1, "hdpi": 1.5, "xhdpi": 2, "xxhdpi": 3, "xxxhdpi": 4}
ANDROID_SPLASH = {
    "drawable": (480, 320),
    "drawable-land-mdpi": (480, 320),
    "drawable-land-hdpi": (800, 480),
    "drawable-land-xhdpi": (1280, 720),
    "drawable-land-xxhdpi": (1600, 960),
    "drawable-land-xxxhdpi": (1920, 1280),
    "drawable-port-mdpi": (320, 480),
    "drawable-port-hdpi": (480, 800),
    "drawable-port-xhdpi": (720, 1280),
    "drawable-port-xxhdpi": (960, 1600),
    "drawable-port-xxxhdpi": (1280, 1920),
}


def render(svg: str | Path, width: int, height: int | None = None) -> Image.Image:
    """SVG (a path or SVG text) to a Pillow image of the given size."""
    args = ["rsvg-convert", "-w", str(width), "-h", str(height or width)]
    if isinstance(svg, Path):
        out = subprocess.run(args + [str(svg)], capture_output=True, check=True).stdout
    else:
        out = subprocess.run(args, input=svg.encode(), capture_output=True, check=True).stdout
    return Image.open(io.BytesIO(out)).convert("RGBA")


def save(image: Image.Image, path: Path, opaque: bool) -> None:
    if opaque:
        flat = Image.new("RGB", image.size, (255, 255, 255))
        flat.paste(image, mask=image.getchannel("A"))
        image = flat
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, optimize=True)
    shown = path.relative_to(APP) if path.is_relative_to(APP) else path
    print(f"{shown}  {image.size[0]}x{image.size[1]}{'' if opaque else '  (alpha)'}")


def mark_elements() -> str:
    """The drawing elements of opencycle-mark.svg (everything inside <svg>, no comments)."""
    text = (BRAND / "opencycle-mark.svg").read_text()
    inner = re.search(r"<svg[^>]*>(.*)</svg>", text, re.S)
    if not inner:
        raise SystemExit("opencycle-mark.svg has no <svg> element")
    return re.sub(r"<!--.*?-->", "", inner.group(1), flags=re.S).strip()


def splash(width: int, height: int) -> Image.Image:
    box = SPLASH_MARK_SHARE * min(width, height)
    scale = box / 64
    x, y = (width - box) / 2, (height - box) / 2
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}">'
        f'<rect width="{width}" height="{height}" fill="{SPLASH_BACKGROUND}"/>'
        f'<g transform="translate({x:.2f} {y:.2f}) scale({scale:.4f})">{mark_elements()}</g></svg>'
    )
    return render(svg, width, height)


def main() -> None:
    icon = BRAND / "opencycle-app-icon.svg"
    round_icon = BRAND / "opencycle-round-icon.svg"
    foreground = BRAND / "opencycle-adaptive-foreground.svg"

    # iOS: one 1024 px App Store icon (Xcode makes the other sizes) and the splash image set.
    save(render(icon, 1024), APP / "ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png", True)
    ios_splash = splash(2732, 2732)
    for name in ("splash-2732x2732.png", "splash-2732x2732-1.png", "splash-2732x2732-2.png"):
        save(ios_splash, APP / "ios/App/App/Assets.xcassets/Splash.imageset" / name, True)

    # Web build.
    for name, size in (("apple-touch-icon.png", 180), ("icon-192.png", 192), ("icon-512.png", 512), ("maskable-512.png", 512)):
        save(render(icon, size), APP / "public/icons" / name, True)

    # Android launcher icons (48 dp legacy and round, 108 dp adaptive foreground) and splash screens.
    for density, factor in DENSITIES.items():
        folder = RES / f"mipmap-{density}"
        save(render(icon, round(48 * factor)), folder / "ic_launcher.png", True)
        save(render(round_icon, round(48 * factor)), folder / "ic_launcher_round.png", False)
        save(render(foreground, round(108 * factor)), folder / "ic_launcher_foreground.png", False)
    for folder, (width, height) in ANDROID_SPLASH.items():
        save(splash(width, height), RES / folder / "splash.png", True)

    if "--previews" in sys.argv:
        out = Path(sys.argv[sys.argv.index("--previews") + 1]).resolve()
        save(render(icon, 1024), out / "opencycle-icon-v1-open-ring.png", True)
        save(render(BRAND / "variants/opencycle-icon-v2-phase-ring.svg", 1024), out / "opencycle-icon-v2-phase-ring.png", True)
        save(render(BRAND / "variants/opencycle-icon-v3-teal-ring.svg", 1024), out / "opencycle-icon-v3-teal-ring.png", True)


if __name__ == "__main__":
    main()
