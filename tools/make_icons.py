#!/usr/bin/env python3
"""生成 PWA / apple-touch-icon PNG 图标(竹青绿印章风)。
用法: uv run --with pillow tools/make_icons.py
"""
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "icons"
BAMBOO = (85, 112, 77)      # 竹青深
PAPER = (253, 249, 239)     # 米白
FONT_CANDIDATES = [
    "/System/Library/Fonts/Supplemental/Songti.ttc",
    "/System/Library/Fonts/Supplemental/STSong.ttf",
    "/System/Library/Fonts/PingFang.ttc",
    "/System/Library/Fonts/Hiragino Sans GB.ttc",
]


def load_font(size: int) -> ImageFont.FreeTypeFont:
    for p in FONT_CANDIDATES:
        if Path(p).exists():
            try:
                return ImageFont.truetype(p, size, index=0)
            except Exception:
                continue
    print("no CJK font found"); sys.exit(1)


def rounded(draw: ImageDraw.ImageDraw, box, **kw) -> None:
    draw.rounded_rectangle(box, **kw)


def make(size: int, out_name: str, maskable: bool = False) -> None:
    img = Image.new("RGB", (size, size), BAMBOO)
    d = ImageDraw.Draw(img)
    if not maskable:
        # 内圈白描线,像印章的边
        m = int(size * 0.055)
        rounded(d, (m, m, size - m, size - m), radius=int(size * 0.18),
                outline=(255, 255, 255, 90), width=max(2, size // 90))
        font = load_font(int(size * 0.42))
        text = "简听"
        # 水平居中
        x0, y0, x1, y1 = d.textbbox((0, 0), text, font=font)
        d.text(((size - (x1 - x0)) / 2 - x0, (size - (y1 - y0)) / 2 - y0), text,
               font=font, fill=PAPER)
    else:
        # maskable:内容收进中央 80% 安全区
        font = load_font(int(size * 0.34))
        text = "简听"
        x0, y0, x1, y1 = d.textbbox((0, 0), text, font=font)
        d.text(((size - (x1 - x0)) / 2 - x0, (size - (y1 - y0)) / 2 - y0), text,
               font=font, fill=PAPER)
    OUT.mkdir(parents=True, exist_ok=True)
    img.save(OUT / out_name, "PNG")
    print(f"ok {out_name} ({size}x{size})")


def make_touch(size: int = 180) -> None:
    img = Image.new("RGB", (size, size), BAMBOO)
    d = ImageDraw.Draw(img)
    m = int(size * 0.06)
    rounded(d, (m, m, size - m, size - m), radius=int(size * 0.2),
            outline=(255, 255, 255), width=2)
    font = load_font(int(size * 0.40))
    text = "简听"
    x0, y0, x1, y1 = d.textbbox((0, 0), text, font=font)
    d.text(((size - (x1 - x0)) / 2 - x0, (size - (y1 - y0)) / 2 - y0), text,
           font=font, fill=PAPER)
    img.save(OUT / "apple-touch-icon.png", "PNG")
    print("ok apple-touch-icon.png (180x180)")


if __name__ == "__main__":
    make(192, "icon-192.png")
    make(512, "icon-512.png")
    make(512, "icon-512-maskable.png", maskable=True)
    make_touch()
