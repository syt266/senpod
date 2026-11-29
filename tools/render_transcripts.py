#!/usr/bin/env python3
"""把 transcripts/*.md 渲染成 transcripts/html/*.html 片段(无 <body> 包装)。
用法: uv run --with markdown tools/render_transcripts.py
新增一集时:1) 放好 transcripts/xxx.md  2) 跑本脚本  3) 在 data/episodes.json 里登记。
"""
import html as html_mod
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MD_DIR = ROOT / "transcripts"
OUT_DIR = MD_DIR / "html"


def render(md_text: str) -> str:
    import markdown  # type: ignore

    body = markdown.markdown(md_text, extensions=["tables", "sane_lists", "smarty"], output_format="html5")
    return body


def main() -> int:
    if not MD_DIR.exists():
        print("no transcripts dir"); return 1
    OUT_DIR.mkdir(exist_ok=True)
    files = sorted(MD_DIR.glob("*.md"))
    if not files:
        print("no .md files"); return 0
    for f in files:
        text = f.read_text(encoding="utf-8")
        out = render(text)
        (OUT_DIR / (f.stem + ".html")).write_text(out, encoding="utf-8")
        print(f"ok  {f.name} -> html/{f.stem}.html ({len(out)} chars)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
