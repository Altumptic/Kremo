"""Draws every picture of the Iskro logo that the apps need.

    python brand/icon/make.py            # needs Pillow, fontTools, Playwright and Edge
    python brand/icon/make.py sheet.png  # a proof sheet to look at, nothing else

The logo is brand/icon/source, and nothing here redraws it: the shapes and the
colors of the fox are read from those files.
"""
import io, pathlib, re, struct, sys
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
INK, CREAM, RED = "#0f0f10", "#f2eee8", "#c8202f"
# The names the apps know the icons by, and their files.
ICONS = {"dark": "dark", "light": "cream", "red": "red"}
DEFAULT = "dark"
FONT = TTFont(ROOT / "brand/icon/source/Outfit-SemiBold.woff2")


def source(name):
    """The color of the tile, and the parts of the fox as (path, color)."""
    text = (ROOT / f"brand/icon/source/iskro-icon-{ICONS[name]}.svg").read_text(encoding="utf-8")
    tile = re.search(r'<rect [^>]*fill="(#\w+)"', text)[1]
    return tile, re.findall(r'<path d="([^"]+)" fill="(#\w+)"', text)


def fox(name=DEFAULT):
    parts = "".join(f'<path fill="{c}" stroke="{c}" d="{d}"/>' for d, c in source(name)[1])
    return f'<g transform="translate(0 -2)" stroke-width="24" stroke-linejoin="round">{parts}</g>'


def svg(name=DEFAULT, tile="win", size=None, scale=1.0):
    """tile: win and mac are rounded, square fills its box, None is the fox alone."""
    corner = "" if tile == "square" else ' rx="116"'
    back = "" if tile is None else f'<rect width="512" height="512"{corner} fill="{source(name)[0]}"/>'
    inner = back + fox(name)
    if scale != 1:
        off = 256 * (1 - scale)
        inner = f'<g transform="translate({off:.1f} {off:.1f}) scale({scale})">{inner}</g>'
    box = f' width="{size}" height="{size}"' if size else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg"{box} viewBox="0 0 512 512">{inner}</svg>\n'


def words(text, size, baseline, edges):
    """Text as a path, so that the logo needs no font. edges are where the
    letters begin, as the source picture of the logo sets them."""
    glyphs, names, k = FONT.getGlyphSet(), FONT.getBestCmap(), size / FONT["head"].unitsPerEm
    pen = SVGPathPen(glyphs, ntos=lambda n: f"{n:.1f}".rstrip("0").rstrip("."))
    for c, x in zip(text.replace(" ", ""), edges, strict=True):
        glyph, bounds = glyphs[names[ord(c)]], BoundsPen(glyphs)
        glyph.draw(bounds)
        glyph.draw(TransformPen(pen, (k, 0, 0, -k, x - bounds.bounds[0] * k, baseline)))
    return pen.getCommands()


def logo(color, quiet):
    name = words("Iskro", 252, 400, (617.6, 672.7, 795, 923, 1014.3))
    line = words("AI AGENT·BY ALTUMPTIC", 37, 473, (
        690, 720, 734, 760.8, 791.9, 815, 839.3, 877.9, 901, 921.6, 951.9, 982, 999.4, 1022.9, 1050, 1082.9, 1103.1, 1129, 1138))
    return ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="150 160 1030 322" role="img" aria-label="Iskro, AI agent by Altumptic">'
            f'<g transform="translate(120 120) scale(.7813)">{fox()}</g>'
            f'<path fill="{color}" d="{name}"/><path fill="{RED}" d="M608 452h61v11h-61z"/>'
            f'<path fill="{quiet}" d="{line}"/></svg>\n')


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

    def icon(self, size, name=DEFAULT, tile="win", scale=1.0):
        key = name, tile, scale
        if key not in self.cache:
            self.page.set_content(f'<body style="margin:0;background:transparent">{svg(name, tile, 1024, scale)}</body>')
            shot = self.page.screenshot(omit_background=True)
            self.cache[key] = Image.open(io.BytesIO(shot)).convert("RGBA")
        im = self.cache[key]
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


def proof(p):
    sheet = Image.new("RGB", (1500, 1020), "#202124")
    sheet.paste("#eceff3", (0, 680, 1500, 1020))
    for i, name in enumerate(ICONS):
        big = p.icon(300, name)
        sheet.paste(big, (20 + i * 320, 20), big)
        for y in (350 + i * 105, 700 + i * 105):
            x = 20
            for s in (96, 64, 48, 40, 32, 24, 20, 16):
                small = p.icon(s, name)
                sheet.paste(small, (x, y), small)
                x += s + 16
            for s in (32, 24, 16):
                near = p.icon(s, name).resize((96, 96), Image.NEAREST)
                sheet.paste(near, (x, y), near)
                x += 112
    return sheet


def chart(p, cols, rows):
    """The fox as rows of letters, one per cell: a is the first color of the
    source, b the second and so on, and a dot is empty."""
    colors = list(dict.fromkeys(c.lower() for _, c in source(DEFAULT)[1]))
    rgb = [tuple(int(c[i:i + 2], 16) for i in (1, 3, 5)) for c in colors]
    # What the strokes reach, on the grid of 1024.
    left, top, right, bottom = 108, 132, 916, 896
    im = p.icon(1024, tile=None)
    out = []
    for y in range(rows):
        row = ""
        for x in range(cols):
            cell = im.crop([round(v) for v in (
                left + (right - left) * x / cols, top + (bottom - top) * y / rows,
                left + (right - left) * (x + 1) / cols, top + (bottom - top) * (y + 1) / rows)])
            votes, total = {}, cell.width * cell.height
            for n, (r, g, b, a) in cell.getcolors(total):
                if a > 127:
                    near = min(range(len(rgb)), key=lambda i: sum((u - v) ** 2 for u, v in zip(rgb[i], (r, g, b))))
                    votes[near] = votes.get(near, 0) + n
            full = sum(votes.values()) * 2 >= total
            row += chr(97 + max(votes, key=votes.get)) if full else "."
        out.append(row)
    return out, colors


def charts(p):
    """The stitches of the desktop app and the half blocks of the terminal."""
    rows, colors = chart(p, 46, 44)
    fire, cream = (source(name)[1] for name in ("dark", "red"))
    # A part keeps its letter in both sets of colors.
    pale = {a.lower(): b.lower() for (_, a), (_, b) in zip(fire, cream)}
    letter = {c: chr(97 + i) for i, c in enumerate(colors)}
    out = ["// The fox of the logo. Written by brand/icon/make.py from brand/icon/source.", "",
           "/** Its parts, back to front: the outline and the letter of the color. */",
           "export const FOX_PARTS: [path: string, color: string][] = [",
           *(f'  ["{d}", "{letter[c.lower()]}"],' for d, c in fire),
           "];", "", "export const FOX_FIRE: Record<string, string> = {",
           *(f'  {letter[c]}: "{c}",' for c in colors),
           "};", "", "/** For a red ground. */", "export const FOX_CREAM: Record<string, string> = {",
           *(f'  {letter[c]}: "{pale[c]}",' for c in colors),
           "};", "", "/** As a cross-stitch chart. */", "export const FOX_CHART = [",
           *(f'  "{row}",' for row in rows), "];", ""]
    (ROOT / "desktop/src/lib/fox.ts").write_text("\n".join(out), encoding="utf-8", newline="\n")

    rows, colors = chart(p, 24, 22)
    out = ["// Code generated by brand/icon/make.py. DO NOT EDIT.", "", "package logo", "",
           "// foxPixels is the fox of the logo, one letter per pixel. Two rows of pixels",
           "// make one row of text.", "var foxPixels = [...]string{",
           *(f'\t"{row}",' for row in rows), "}", "",
           "// foxColors are the colors of the letters, from a on.", "var foxColors = [...]string{",
           *(f'\t"{c}",' for c in colors), "}", ""]
    (ROOT / "internal/ui/logo/fox_pixels.go").write_text("\n".join(out), encoding="utf-8", newline="\n")


def installer(p):
    """The pictures of the installer, which takes plain bitmaps only."""
    out = ROOT / "desktop/src-tauri/installer"
    side = Image.new("RGB", (164, 314), INK)
    picture = p.icon(150, tile=None)
    side.paste(picture, (7, 74), picture)
    side.save(out / "sidebar.bmp")
    head = Image.new("RGB", (150, 57), "#ffffff")
    tile = p.icon(44)
    head.paste(tile, (98, 6), tile)
    head.save(out / "header.bmp")


def main():
    with Painter() as p:
        if len(sys.argv) > 1:
            proof(p).save(sys.argv[1])
            return
        icons = ROOT / "desktop/src-tauri/icons"
        for f in icons.rglob("*.png"):
            w = Image.open(f).width
            if "ios" in f.parts:
                f.write_bytes(png(p.icon(w, tile="square").convert("RGB")))
            elif "foreground" in f.name:
                f.write_bytes(png(p.icon(w, tile=None, scale=.62)))
            elif "round" in f.name:
                f.write_bytes(png(p.icon(w, tile="mac")))
            else:
                f.write_bytes(png(p.icon(w)))
        sizes = (32, 16, 20, 24, 40, 48, 64, 96, 128, 256)
        for name in ICONS:
            (icons / f"choice/{name}.ico").write_bytes(ico([p.icon(s, name) for s in sizes]))
        (icons / "icon.ico").write_bytes((icons / f"choice/{DEFAULT}.ico").read_bytes())
        (icons / "icon.icns").write_bytes(icns(lambda s: p.icon(s, tile="mac", scale=.82)))
        installer(p)
        charts(p)
        # Named after the page they are shown on.
        (ROOT / "brand/logo-dark.svg").write_text(logo(CREAM, "#9a948c"), encoding="utf-8", newline="\n")
        (ROOT / "brand/logo-light.svg").write_text(logo(INK, "#6f6a63"), encoding="utf-8", newline="\n")
        (ROOT / "internal/brand/mascot.svg").write_text(svg().rstrip(), encoding="utf-8", newline="\n")
        for n in ("iskro-icon", "iskro-icon-solo"):
            (ROOT / f"internal/ui/notification/{n}.png").write_bytes(png(p.icon(256)))


main()
