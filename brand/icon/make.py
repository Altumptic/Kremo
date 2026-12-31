"""Draws the Kremo icon and writes every size the apps need.

    python brand/icon/make.py            # needs Pillow, Playwright and Edge

The art is one drawing at three levels of detail: the full one, a middle one
with a simpler belt, and a small one with just the face and a band, because a
belt of stitches turns to noise at 16 pixels.
"""
import io, math, pathlib, struct, sys
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
BODY = ("M517 0C496 1 475 9 454 16C433 23 411 30 390 43C369 56 347 74 326 93C305 112 282 133 264 154C246 175 228 197 217 218"
        "C206 239 200 261 196 282C192 303 190 324 190 346C190 368 191 390 193 411C195 432 203 454 204 475C205 496 204 518 197 539"
        "C190 560 173 582 160 603C147 624 130 646 120 668C110 690 104 711 98 732C92 753 87 775 85 796C83 817 82 838 87 860"
        "C92 882 100 908 115 925C130 942 158 954 179 960C200 966 222 960 243 964C264 968 286 979 307 986C328 993 351 1001 372 1007"
        "C393 1013 414 1020 435 1023C456 1026 478 1023 499 1023C520 1023 542 1025 563 1023C584 1021 606 1016 628 1011"
        "C650 1006 671 1000 692 993C713 986 735 972 756 967C777 962 798 964 820 960C842 956 867 956 885 943C903 930 919 903 927 882"
        "C935 861 935 839 935 818C935 797 933 776 928 754C923 732 912 710 903 689C894 668 889 646 877 625C865 604 842 582 832 561"
        "C822 540 818 518 816 497C814 476 820 454 822 432C824 410 831 389 830 368C829 347 824 325 817 304C810 283 798 262 786 240"
        "C774 218 760 196 746 175C732 154 716 132 699 111C682 90 665 64 645 47C625 30 602 18 581 10C560 2 538 -1 517 0Z")
# A squircle, softer than a rounded rectangle.
TILE = "M512 0C860 0 1024 164 1024 512C1024 860 860 1024 512 1024C164 1024 0 860 0 512C0 164 164 0 512 0Z"
TILE_WIN = "M232 0H792C948 0 1024 76 1024 232V792C1024 948 948 1024 792 1024H232C76 1024 0 948 0 792V232C0 76 76 0 232 0Z"

ROSE = ["....r....", "...rrr...", "..rr.rr..", ".rr.k.rr.", "rr.kkk.rr", ".rr.k.rr.", "..rr.rr..", "...rrr...", "....r...."]


def cross(x, y, s, color):
    """One stitch: two crossed threads."""
    a = s * .36
    return (f'<path d="M{x-a:.1f} {y-a:.1f}L{x+a:.1f} {y+a:.1f}M{x+a:.1f} {y-a:.1f}L{x-a:.1f} {y+a:.1f}" '
            f'stroke="{color}" stroke-width="{s*.36:.1f}" stroke-linecap="round"/>')


def belt():
    """Rosettes between two hems, wrapped around the body like cloth."""
    out, cols, step = [], 30, 0.0
    ink = {"r": "#c81e2c", "k": "#1a1113"}
    r = 440
    for c in range(-cols, cols + 1):
        ang = c * 21.5 / r
        if abs(ang) > 1.45:
            continue
        x = 510 + r * math.sin(ang)
        drop = 46 * math.cos(ang)
        w = 21.5 * max(math.cos(ang), .35)
        col = (c + 6) % 12
        cells = {0: "r" if c % 2 == 0 else None, 14: "r" if c % 2 == 0 else None}
        for i in range(9):
            if col < 9 and ROSE[i][col] != ".":
                cells[i + 3] = ROSE[i][col]
        if col == 10:
            cells[6] = cells[7] = cells[8] = "k"
        for row, k in cells.items():
            if k:
                y = 562 + row * 21.5 + drop
                g = cross(0, 0, 21.5, ink[k])
                out.append(f'<g transform="translate({x:.1f} {y:.1f}) scale({w/21.5:.2f} 1)">{g}</g>')
    return "".join(out)


def band(simple):
    """The belt where stitches no longer read: diamonds, or a plain band."""
    if simple:
        return '<path d="M60 640Q510 720 960 640V770Q510 850 60 770Z" fill="#c81e2c"/>'
    s = '<g fill="none" stroke="#c81e2c" stroke-width="26"><path d="M60 585Q510 675 960 585"/><path d="M60 832Q510 922 960 832"/></g>'
    for a in (-1.12, -.56, 0, .56, 1.12):
        x, y, w = 510 + 440 * math.sin(a), 708 + 45 * math.cos(a), 84 * math.cos(a) + 8
        s += f'<path d="M{x} {y-84}L{x+w} {y}L{x} {y+84}L{x-w} {y}Z" fill="#c81e2c"/><path d="M{x} {y-28}L{x+w/3} {y}L{x} {y+28}L{x-w/3} {y}Z" fill="#1a1113"/>'
    return s


def cloth():
    """The ground: the same rosettes, sewn tone on tone."""
    out, s = [], 26
    for gy in range(-1, 4):
        for gx in range(-1, 5):
            ox, oy = gx * 13 * s - 40 + (gy % 2) * 6.5 * s, gy * 11.5 * s - 30
            for i, line in enumerate(ROSE):
                for j, k in enumerate(line):
                    if k != ".":
                        out.append(cross(ox + j * s, oy + i * s, s, "#ff6a72" if k == "r" else "#5d0a13"))
    return f'<g opacity=".2">{"".join(out)}</g>'


def eyes(level):
    if level == "small":
        return ''.join(f'<ellipse cx="{x}" cy="345" rx="76" ry="112" fill="#0b0708"/><circle cx="{x-22}" cy="300" r="27" fill="#fff"/>' for x in (394, 640))
    out = ""
    for x in (400, 630):
        out += (f'<ellipse cx="{x}" cy="352" rx="66" ry="96" fill="#b79a86" opacity=".55"/>'
                f'<ellipse cx="{x}" cy="350" rx="58" ry="89" fill="url(#eye)"/>'
                f'<ellipse cx="{x-17}" cy="305" rx="19" ry="25" fill="#fff" transform="rotate(18 {x-17} 305)"/>'
                f'<circle cx="{x+20}" cy="392" r="8" fill="#fff" opacity=".55"/>')
    return out


def svg(level="full", tile="win", size=1024, scale=1.0):
    path = {"win": TILE_WIN, "mac": TILE, "square": "M0 0H1024V1024H0Z"}.get(tile)
    k, ty = {"full": (.88, 74), "mid": (.89, 68), "small": (.93, 48)}[level]
    if tile is None:
        k, ty = 1, 0
    tx = 512 - 510 * k
    face = "" if level == "small" else '<g filter="url(#blur)"><ellipse cx="318" cy="472" rx="62" ry="38" fill="#ee7a70" opacity=".6"/><ellipse cx="702" cy="472" rx="58" ry="38" fill="#ee7a70" opacity=".6"/></g>'
    sash = belt() if level == "full" else band(level == "small")
    mascot = f'''<g transform="translate({tx:.1f} {ty}) scale({k})">
<g clip-path="url(#body)"><path d="{BODY}" fill="url(#skin)"/>
<path d="{BODY}" fill="url(#rim)"/>
<path d="{BODY}" fill="none" stroke="#8d4a42" stroke-width="70" opacity=".42" filter="url(#soft)" transform="translate(-14 -12)"/>
{sash}<path d="{BODY}" fill="url(#side)"/>{face}{eyes(level)}
<ellipse cx="420" cy="140" rx="120" ry="60" fill="#fff" opacity=".55" filter="url(#soft)" transform="rotate(-38 420 140)"/></g></g>'''
    ground = "" if tile is None else f'''<path d="{path}" fill="url(#bg)"/>
{cloth() if level == "full" else ""}<path d="{path}" fill="url(#glow)"/>
<g transform="translate({tx:.1f} {ty+18}) scale({k})"><path d="{BODY}" fill="#3d0309" opacity=".62" filter="url(#shadow)"/></g>'''
    edge = "" if tile in (None, "square") or level == "small" else f'<path d="{path}" fill="none" stroke="url(#edge)" stroke-width="10"/>'
    clip = f'<clipPath id="tile"><path d="{path}"/></clipPath>' if tile else ""
    inner = f'<g{" clip-path=%surl(#tile)%s" % (chr(34), chr(34)) if tile else ""}>{ground}{mascot}{edge}</g>'
    off = 512 * (1 - scale)
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 1024 1024"><defs>{clip}
<clipPath id="body"><path d="{BODY}"/></clipPath>
<radialGradient id="bg" cx=".32" cy=".12" r="1.1"><stop offset="0" stop-color="#f04a52"/><stop offset=".45" stop-color="#d32633"/><stop offset="1" stop-color="#850d19"/></radialGradient>
<radialGradient id="glow" cx=".5" cy=".42" r=".6"><stop offset="0" stop-color="#ff7d78" stop-opacity=".5"/><stop offset="1" stop-color="#ff7d78" stop-opacity="0"/></radialGradient>
<radialGradient id="skin" cx=".34" cy=".2" r=".95"><stop offset="0" stop-color="#fffdf8"/><stop offset=".5" stop-color="#f7ecdd"/><stop offset="1" stop-color="#dcc2ab"/></radialGradient>
<linearGradient id="rim" x1="0" x2="1" y1=".2" y2=".5"><stop offset=".62" stop-color="#d9796c" stop-opacity="0"/><stop offset="1" stop-color="#d9584f" stop-opacity=".5"/></linearGradient>
<linearGradient id="side" x1="0" x2="1"><stop offset="0" stop-color="#4a1512" stop-opacity=".2"/><stop offset=".25" stop-color="#4a1512" stop-opacity="0"/><stop offset=".7" stop-color="#4a1512" stop-opacity="0"/><stop offset="1" stop-color="#4a1512" stop-opacity=".34"/></linearGradient>
<radialGradient id="eye" cx=".4" cy=".25" r=".9"><stop offset="0" stop-color="#3a2a2c"/><stop offset=".5" stop-color="#0d0809"/><stop offset="1" stop-color="#000"/></radialGradient>
<linearGradient id="edge" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".5"/><stop offset=".3" stop-color="#fff" stop-opacity=".06"/><stop offset="1" stop-color="#000" stop-opacity=".25"/></linearGradient>
<filter id="soft" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="26"/></filter>
<filter id="blur" x="-30%" y="-60%" width="160%" height="220%"><feGaussianBlur stdDeviation="18"/></filter>
<filter id="shadow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="30"/></filter>
</defs><g transform="translate({off} {off}) scale({scale})">{inner}</g></svg>'''


class Painter:
    def __enter__(self):
        self.pw = sync_playwright().start()
        self.browser = self.pw.chromium.launch(channel="msedge")
        self.page = self.browser.new_page(viewport={"width": 1024, "height": 1024})
        self.cache = {}
        return self

    def __exit__(self, *_):
        self.browser.close()
        self.pw.stop()

    def big(self, **kw):
        key = tuple(sorted(kw.items()))
        if key not in self.cache:
            self.page.set_content(f'<body style="margin:0;background:transparent">{svg(**kw)}</body>')
            png = self.page.screenshot(omit_background=True)
            self.cache[key] = Image.open(io.BytesIO(png)).convert("RGBA")
        return self.cache[key]

    def icon(self, size, tile="win", scale=1.0, level=None):
        level = level or ("small" if size <= 32 else "mid" if size <= 72 else "full")
        im = self.big(level=level, tile=tile, scale=scale)
        # Premultiplied, so that the see-through corners do not bleed.
        return im.convert("RGBa").resize((size, size), Image.LANCZOS).convert("RGBA") if size != 1024 else im


def png(im):
    b = io.BytesIO()
    im.save(b, "PNG", optimize=True)
    return b.getvalue()


def ico(images):
    """An .ico of PNG layers. The first one is what Tauri gives the window."""
    datas, head, off = [png(i) for i in images], struct.pack("<HHH", 0, 1, len(images)), 6 + 16 * len(images)
    for im, d in zip(images, datas):
        s = im.width % 256
        head += struct.pack("<BBBBHHII", s, s, 0, 0, 1, 32, len(d), off)
        off += len(d)
    return head + b"".join(datas)


def icns(paint):
    kinds = [(b"icp4", 16), (b"icp5", 32), (b"ic11", 32), (b"ic12", 64), (b"ic07", 128), (b"ic13", 256), (b"ic08", 256), (b"ic14", 512), (b"ic09", 512), (b"ic10", 1024)]
    # macOS leaves air around the tile.
    body = b"".join(k + struct.pack(">I", len(d) + 8) + d for k, d in ((k, png(paint(s))) for k, s in kinds))
    return b"icns" + struct.pack(">I", len(body) + 8) + body


def main():
    with Painter() as p:
        if len(sys.argv) > 1:  # A proof sheet to look at.
            sheet = Image.new("RGB", (1760, 1100), "#202124")
            sheet.paste("#eceff3", (0, 760, 1760, 1100))
            big = p.icon(720); sheet.paste(big, (20, 20), big)
            m = p.icon(420, tile=None, level="full"); sheet.paste(m, (780, 20), m)
            m = p.icon(420, tile="mac", scale=.82, level="full"); sheet.paste(m, (1240, 20), m)
            for y in (520, 800):
                x = 780 if y == 520 else 20
                for s in (128, 64, 48, 40, 32, 24, 20, 16):
                    i = p.icon(s); sheet.paste(i, (x, y), i); x += s + 20
                    if y == 800 and s <= 48:
                        z = i.resize((s * 4, s * 4), Image.NEAREST); sheet.paste(z, (x, y), z); x += s * 4 + 20
            sheet.save(sys.argv[1])
            return
        icons = ROOT / "desktop/src-tauri/icons"
        for f in icons.rglob("*.png"):
            w = Image.open(f).width
            if "ios" in f.parts:
                f.write_bytes(png(p.icon(w, tile="square").convert("RGB")))
            elif "foreground" in f.name:
                f.write_bytes(png(p.icon(w, tile=None, scale=.56, level="full" if w > 200 else "mid")))
            elif "round" in f.name:
                f.write_bytes(png(p.icon(w, tile="mac")))
            else:
                f.write_bytes(png(p.icon(w)))
        (icons / "icon.ico").write_bytes(ico([p.icon(s) for s in (32, 16, 20, 24, 40, 48, 64, 96, 128, 256)]))
        (icons / "icon.icns").write_bytes(icns(lambda s: p.icon(s, tile="mac", scale=.82)))
        for name, kw in {"icon": {}, "icon-small": {"level": "small"}}.items():
            (ROOT / f"brand/icon/{name}.svg").write_text(svg(**kw), encoding="utf-8", newline="\n")
        (ROOT / "desktop/public/kremo-ghost.png").write_bytes(png(p.icon(512, tile=None)))
        p.icon(1024).save(ROOT / "brand/kremo.webp", quality=92, method=6)
        for n in ("kremo-icon", "kremo-icon-solo"):
            (ROOT / f"internal/ui/notification/{n}.png").write_bytes(png(p.icon(256)))


main()
