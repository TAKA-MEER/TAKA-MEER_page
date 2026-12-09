"""サイト全体の検査（標準ライブラリだけ）。

    python tools/check/check_site.py

問題があれば1行ずつ出して終了コード 1、無ければ「OK (16 pages)」で 0。
調べること：16ページがそろっているか／サイト内リンク切れ／img の alt／lang と viewport／
ヘッダーのメニューとフッターのナビの順が全ページ同じか／古いデザインの名残。
"""
from __future__ import annotations

import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlparse, unquote

SITE = Path(__file__).resolve().parents[2] / "site"

PAGES = [
    "index.html", "404.html",
    "day/index.html",
    "move/index.html", "move/tech.html",
    "lift/index.html", "lift/tech.html", "lift/strength.html",
    "measure/index.html", "measure/tech.html",
    "records/index.html", "records/tech.html",
    "project/index.html", "project/lessons.html", "project/development.html",
    "glossary/index.html",
]

# ナビの順（設計書 §7）。ヘッダーのメニューとフッターの両方がこの順
NAV = ["概要", "お立会試験の1日", "見る", "走る", "測る", "記録する", "プロジェクトについて", "用語集"]

# 古いデザインの名残（ページにも CSS にも残さない）
OLD_MARKS = ["BIZ+UDPGothic", "Barlow+Condensed", "prefers-color-scheme: dark"]


class Page(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.links: list[str] = []
        self.imgs_without_alt = 0
        self.lang = None
        self.viewport = False
        self.menu: list[str] = []
        self.footer_nav: list[str] = []
        self._stack: list[str] = []      # 'menu' / 'footer' の中にいるか
        self._in_a = False
        self._a_text = ""
        self._sub = 0                    # リンクの中の添え書き（.nav-sub）は数えない

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "html":
            self.lang = a.get("lang")
        if tag == "meta" and a.get("name") == "viewport":
            self.viewport = True
        if tag == "img" and not (a.get("alt") or "").strip():
            self.imgs_without_alt += 1
        for key in ("href", "src"):
            if a.get(key):
                self.links.append(a[key])
        cls = (a.get("class") or "").split()
        if tag == "nav" and "site-menu" in cls:
            self._stack.append("menu")
        elif tag == "nav" and "footer-nav" in cls:
            self._stack.append("footer")
        elif tag == "nav":
            self._stack.append("other")
        if tag == "a" and self._stack and self._stack[-1] in ("menu", "footer"):
            self._in_a, self._a_text = True, ""
        if self._in_a and ("nav-sub" in cls or self._sub):
            self._sub += 1

    def handle_endtag(self, tag):
        if self._sub and tag != "a":
            self._sub -= 1
            return
        if tag == "a" and self._in_a:
            text = " ".join(self._a_text.split())
            (self.menu if self._stack[-1] == "menu" else self.footer_nav).append(text)
            self._in_a = False
        if tag == "nav" and self._stack:
            self._stack.pop()

    def handle_data(self, data):
        if self._in_a and not self._sub:
            self._a_text += data


def resolve(page: str, link: str) -> Path | None:
    """サイト内の相対リンクを site/ 内のパスにする。外部・アンカーだけ・特殊は None。"""
    u = urlparse(link)
    if u.scheme or u.netloc or link.startswith(("#", "mailto:", "tel:", "data:")):
        return None
    path = unquote(u.path)
    if not path:
        return None
    if path.startswith("/TAKA-MEER_page/"):
        target = SITE / path[len("/TAKA-MEER_page/"):]
    elif path.startswith("/"):
        return SITE / "__absolute_path_not_allowed__"
    else:
        target = (SITE / page).parent / path
    if path.endswith("/") or target.is_dir():
        target = target / "index.html"
    return target


def check() -> list[str]:
    problems: list[str] = []
    menus: dict[str, list[str]] = {}
    for page in PAGES:
        f = SITE / page
        if not f.exists():
            problems.append(f"{page}: ページが無い")
            continue
        html = f.read_text(encoding="utf-8")
        p = Page()
        p.feed(html)
        if p.lang != "ja":
            problems.append(f"{page}: <html lang=\"ja\"> が無い")
        if not p.viewport:
            problems.append(f"{page}: viewport の meta が無い")
        if p.imgs_without_alt:
            problems.append(f"{page}: alt の無い img が {p.imgs_without_alt} 個")
        for link in p.links:
            t = resolve(page, link)
            if t is not None and not t.exists():
                problems.append(f"{page}: リンク切れ {link}")
        if page != "404.html" or p.menu:
            if p.menu != NAV:
                problems.append(f"{page}: ヘッダーのメニューの順が違う {p.menu}")
            if p.footer_nav != NAV:
                problems.append(f"{page}: フッターのナビの順が違う {p.footer_nav}")
        menus[page] = p.menu
        for mark in OLD_MARKS:
            if mark in html:
                problems.append(f"{page}: 古いデザインの名残 {mark}")
    for css in (SITE / "assets" / "css").glob("*.css"):
        text = css.read_text(encoding="utf-8")
        for mark in OLD_MARKS:
            if mark in text:
                problems.append(f"assets/css/{css.name}: 古いデザインの名残 {mark}")
    return problems


def main() -> int:
    problems = check()
    for line in problems:
        print(line)
    if problems:
        print(f"NG ({len(problems)} 件)")
        return 1
    print(f"OK ({len(PAGES)} pages)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
