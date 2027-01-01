"""Draws the Kremo logo and icons and writes every size the apps need.

    python brand/icon/make.py            # needs Pillow, Playwright and Edge
    python brand/icon/make.py sheet.png  # a proof sheet to look at, nothing else

The mark is one shape on a tile of three colors. Small sizes get a larger mark
with larger eyes and no diamonds, which would be specks at 16 pixels.
"""
import io, pathlib, struct, sys
from PIL import Image
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[2]
INK, CREAM, RED = "#0f0f10", "#f2eee8", "#c8202f"
# The tile, and the ghost on it. Eyes and diamonds are holes.
ICONS = {"dark": (INK, CREAM), "light": (CREAM, INK), "red": (RED, CREAM)}
DEFAULT = "dark"

BODY = "M208 828V572C208 329 331 160 512 160C578 160 624 172 668 196L768 308C800 396 816 480 816 572V828Z"
# Outfit SemiBold, set by hand.
WORD = "M738.5 420L653.5 317.7L736.3 224L783.7 224L691.4 325.8L691.4 308.2L786.7 420ZM620 420L620 224L657.9 224L657.9 420ZM809 420L809 285.3L845.5 285.3L845.5 420ZM845.5 345.6L831.3 336.1Q833.8 311.3 845.8 296.9Q857.8 282.5 880.4 282.5Q890.1 282.5 897.9 285.8Q905.7 289 912.2 296.2L889.3 322.4Q886.2 319.1 881.9 317.4Q877.6 315.7 872 315.7Q860.3 315.7 852.9 323.1Q845.5 330.5 845.5 345.6ZM985.7 422.8Q964.5 422.8 948.1 413.7Q931.6 404.7 922 388.8Q912.4 372.9 912.4 352.5Q912.4 332.5 921.7 316.7Q931.1 301 947.3 291.6Q963.4 282.3 983.2 282.3Q1002.7 282.3 1017.6 291.1Q1032.6 299.8 1041.1 315Q1049.6 330.2 1049.6 349.5Q1049.6 353.1 1049.2 356.9Q1048.7 360.6 1047.6 365.4L934.4 365.6L934.4 338.3L1030.6 338L1015.8 349.5Q1015.3 337.5 1011.5 329.4Q1007.8 321.3 1000.6 317Q993.5 312.7 983.2 312.7Q972.3 312.7 964.3 317.5Q956.2 322.4 951.9 331.2Q947.5 340 947.5 352Q947.5 364.2 952.1 373.3Q956.7 382.4 965.4 387.2Q974 392.1 985.4 392.1Q995.8 392.1 1004.1 388.6Q1012.5 385.1 1018.6 378.2L1040.1 399.6Q1030.3 411.1 1016.3 416.9Q1002.2 422.8 985.7 422.8ZM1073 420L1073 285.3L1109.5 285.3L1109.5 420ZM1160.8 420L1160.8 340.5Q1160.8 328.8 1153.4 322.3Q1146 315.7 1135.2 315.7Q1127.9 315.7 1122.1 318.7Q1116.2 321.6 1112.9 327.2Q1109.5 332.7 1109.5 340.5L1095.3 333.6Q1095.3 318 1102.1 306.5Q1109 295.1 1120.7 288.8Q1132.4 282.5 1147.2 282.5Q1161.1 282.5 1172.5 288.8Q1184 295.1 1190.7 306.4Q1197.3 317.7 1197.3 333.6L1197.3 420ZM1248.6 420L1248.6 340.5Q1248.6 328.8 1241.3 322.3Q1233.9 315.7 1223 315.7Q1216 315.7 1210 318.7Q1204 321.6 1200.7 327.2Q1197.3 332.7 1197.3 340.5L1176.4 335.5Q1177.6 319.4 1185.1 307.5Q1192.6 295.7 1204.9 289.1Q1217.1 282.5 1232.2 282.5Q1247.3 282.5 1259.2 288.8Q1271.2 295.1 1278.2 306.8Q1285.2 318.5 1285.2 334.7L1285.2 420ZM1379.2 422.8Q1358.9 422.8 1342.6 413.4Q1326.2 404.1 1316.6 388.1Q1307 372 1307 352.3Q1307 332.5 1316.5 316.7Q1326 301 1342.4 291.6Q1358.9 282.3 1378.9 282.3Q1399.6 282.3 1415.9 291.6Q1432.2 301 1441.7 316.7Q1451.1 332.5 1451.1 352.3Q1451.1 372 1441.7 388.1Q1432.2 404.1 1415.9 413.4Q1399.6 422.8 1379.2 422.8ZM1378.9 388.8Q1389.3 388.8 1397.2 384.2Q1405.1 379.6 1409.5 371.3Q1413.8 363.1 1413.8 352.5Q1413.8 341.9 1409.3 333.8Q1404.9 325.8 1397.1 321.2Q1389.3 316.6 1378.9 316.6Q1368.9 316.6 1361.1 321.2Q1353.3 325.8 1348.8 333.8Q1344.4 341.9 1344.4 352.5Q1344.4 363.1 1348.8 371.3Q1353.3 379.6 1361.1 384.2Q1368.9 388.8 1378.9 388.8Z"


def mark(level="full"):
    """The ghost as one path on a grid of 1024, for the even-odd rule."""
    rx, ry, gem = {"full": (42, 62, 36), "mid": (45, 66, 44), "small": (52, 78, 0)}[level]
    eyes = "".join(f"M{x-rx} 444a{rx} {ry} 0 1 0 {2*rx} 0a{rx} {ry} 0 1 0 {-2*rx} 0Z" for x in (422, 602))
    gems = "".join(f"M{x} {740-gem}l{gem} {gem}l{-gem} {gem}l{-gem} {-gem}Z" for x in (392, 512, 632)) if gem else ""
    return BODY + eyes + gems


def svg(name=DEFAULT, level="full", tile="win", size=None, scale=1.0):
    """tile: win and mac are rounded, square fills its box, None is the ghost alone."""
    ground, ghost = ICONS[name]
    k = {"full": 1, "mid": 1.06, "small": 1.14}[level]
    back = "" if tile is None else f'<rect width="1024" height="1024"{"" if tile == "square" else " rx=%s232%s" % (chr(34), chr(34))} fill="{ground}"/>'
    # Small marks sit in the middle, the large one a little above it.
    move = "" if k == 1 else f' transform="translate({512-512*k:.1f} {512-500*k:.1f}) scale({k})"'
    off = 512 * (1 - scale)
    inner = f'{back}<path{move} fill="{ghost}" fill-rule="evenodd" d="{mark(level)}"/>'
    if scale != 1:
        inner = f'<g transform="translate({off:.1f} {off:.1f}) scale({scale})">{inner}</g>'
    box = f' width="{size}" height="{size}"' if size else ""
    return f'<svg xmlns="http://www.w3.org/2000/svg"{box} viewBox="0 0 1024 1024">{inner}</svg>\n'


def logo(color):
    k = 249.3 / 608
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="199 130 1270 306" role="img" aria-label="Kremo" fill="{color}">'
            f'<path transform="translate({215.2-208*k:.2f} {145.5-160*k:.2f}) scale({k:.4f})" fill-rule="evenodd" d="{mark()}"/>'
            f'<path d="{WORD}"/></svg>\n')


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
            self.page.set_content(f'<body style="margin:0;background:transparent">{svg(size=1024, **kw)}</body>')
            png = self.page.screenshot(omit_background=True)
            self.cache[key] = Image.open(io.BytesIO(png)).convert("RGBA")
        return self.cache[key]

    def icon(self, size, name=DEFAULT, tile="win", scale=1.0, level=None):
        level = level or ("small" if size <= 24 else "mid" if size <= 48 else "full")
        im = self.big(name=name, level=level, tile=tile, scale=scale)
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


def installer(p):
    """The pictures of the installer, which takes plain bitmaps only."""
    out = ROOT / "desktop/src-tauri/installer"
    out.mkdir(exist_ok=True)
    side = Image.new("RGB", (164, 314), INK)
    ghost = p.icon(150, tile=None, level="full")
    side.paste(ghost, (7, 74), ghost)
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
                f.write_bytes(png(p.icon(w, tile=None, scale=.62, level="full")))
            elif "round" in f.name:
                f.write_bytes(png(p.icon(w, tile="mac")))
            else:
                f.write_bytes(png(p.icon(w)))
        sizes = (32, 16, 20, 24, 40, 48, 64, 96, 128, 256)
        (icons / "choice").mkdir(exist_ok=True)
        for name in ICONS:
            (icons / f"choice/{name}.ico").write_bytes(ico([p.icon(s, name) for s in sizes]))
            (ROOT / f"brand/icon/{name}.svg").write_text(svg(name), encoding="utf-8", newline="\n")
        (icons / "icon.ico").write_bytes((icons / f"choice/{DEFAULT}.ico").read_bytes())
        (icons / "icon.icns").write_bytes(icns(lambda s: p.icon(s, tile="mac", scale=.82)))
        installer(p)
        # Named after the page they are shown on.
        (ROOT / "brand/logo-dark.svg").write_text(logo(CREAM), encoding="utf-8", newline="\n")
        (ROOT / "brand/logo-light.svg").write_text(logo(INK), encoding="utf-8", newline="\n")
        (ROOT / "internal/brand/mascot.svg").write_text(svg().rstrip(), encoding="utf-8", newline="\n")
        for n in ("kremo-icon", "kremo-icon-solo"):
            (ROOT / f"internal/ui/notification/{n}.png").write_bytes(png(p.icon(256)))


main()
