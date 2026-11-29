#!/usr/bin/env python3
"""同步 Noto Serif SC 可变字体(fontsource 分块版)到仓库。
已预生成,无需再跑。升级字体时:
  1) cd /Users/xiaodecai/AI/Zcode/senpod-assets
     npm pack @fontsource-variable/noto-serif-sc --registry https://registry.npmmirror.com
  2) tar -xzf fontsource-variable-noto-serif-sc-*.tgz
  3) uv run tools/sync_fonts.py <解包目录>/package
"""
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FONTS = ROOT / "assets" / "fonts"


def main() -> int:
    if len(sys.argv) < 2:
        print(__doc__)
        return 1
    pkg = Path(sys.argv[1])
    (FONTS / "files").mkdir(parents=True, exist_ok=True)
    n = 0
    for f in (pkg / "files").glob("*.woff2"):
        shutil.copy2(f, FONTS / "files" / f.name)
        n += 1
    shutil.copy2(pkg / "index.css", FONTS / "noto-serif-sc.css")
    shutil.copy2(pkg / "LICENSE", FONTS / "LICENSE-NotoSerifSC.txt")
    print(f"ok: {n} woff2 chunks + css + license -> assets/fonts/")
    return 0


if __name__ == "__main__":
    sys.exit(main())
