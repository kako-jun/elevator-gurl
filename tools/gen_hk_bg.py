#!/usr/bin/env python3
"""架空香港の夜景・多層背景ドット絵の生成スクリプト (Issue #66 本実装).

kako 指示 (2026-12-30) の反映:
1. ステージ (エレベータのある建物) は描かない。透明 + 床のみ (PlayScene 側)。
   このスクリプトが描くのは遠景だけ。
2. 遠景のビルは量産パターンではなく、昔の SNK の背景美術のように
   1棟1棟 個性のある (形・窓割り・看板・屋上物・色味) 精細なビル群にする。
3. 縦の構成: 下ほど雑居ビル (近くて雑多)、上ほど遠景の高層群と夜空。
4. マスター素材はビル1棟ずつのスプライトにする (描き直しで全体がデグレ
   しないため)。1枚絵への焼き込みはしない。

出力:
- public/assets/bg/sky.png                夜空 (グラデ・星・三日月・山影)
- public/assets/bg/towers/f01-*.png ...   遠景高層 (棟別)
- public/assets/bg/towers/ridge-*.png     稜線の塔 (棟別。パララックス層は far)
- public/assets/bg/buildings/b1-*.png ... 中景の雑居ビル (棟別)
- public/assets/bg/street.png             電線 + 路面の店舗帯
- src/assets/bgLayout.ts                  上記の配置レイアウト (生成物)

解像度は論理サイズそのまま 640x904 (= ビル表示領域 640x(952-48)) で描く。
再生成: python3 tools/gen_hk_bg.py (要 Pillow)
注意: 看板のグリフは Noto Sans CJK Bold の字形に依存する。フォントの
版が変わると PNG が変わりうるため、再生成時は差分を確認すること。
"""
import os
import random
from PIL import Image, ImageDraw, ImageFont

W, H = 640, 904
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
OUT = os.path.join(ROOT, "public", "assets", "bg") + "/"
LAYOUT = os.path.join(ROOT, "src", "assets", "bgLayout.ts")
_FONT_CANDIDATES = [
    os.environ.get("HK_BG_FONT"),
    "/usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/noto-cjk/NotoSansCJK-Bold.ttc",
    "/usr/share/fonts/truetype/noto/NotoSansCJK-Bold.ttc",
]
FONT = next((p for p in _FONT_CANDIDATES if p and os.path.exists(p)), None)
if FONT is None:
    raise SystemExit(
        "Noto Sans CJK Bold が見つかりません。環境変数 HK_BG_FONT でパスを指定してください"
    )

WARM = [(255, 196, 107), (255, 216, 150), (255, 178, 92), (255, 205, 110), (255, 188, 96)]
COOL = [(168, 216, 232), (140, 200, 220), (190, 225, 235)]
NEON = [(255, 47, 136), (25, 227, 208), (255, 110, 60), (255, 84, 112), (255, 190, 60)]

layout = []  # (name, path, layer, x, y, w, h) の描画順リスト
glow_layout = []  # 棟ごとのグローは全棟のファサードより後に描く (隣棟への滲み再現のため)


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def shade(c, dv):
    return (max(0, min(255, c[0] + dv)), max(0, min(255, c[1] + dv)), max(0, min(255, c[2] + dv)))


def font(size):
    return ImageFont.truetype(FONT, size)


def new_layer():
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    return img, ImageDraw.Draw(img)


def register(img, name, rel_path, layer, defer=False):
    """レイヤーを bbox で切り出して PNG 保存し、レイアウトに登録する"""
    bbox = img.getbbox()
    if not bbox:
        raise ValueError(f"empty layer: {name}")
    os.makedirs(os.path.dirname(OUT + rel_path), exist_ok=True)
    img.crop(bbox).save(OUT + rel_path)
    entry = (
        name,
        "/assets/bg/" + rel_path,
        layer,
        bbox[0],
        bbox[1],
        bbox[2] - bbox[0],
        bbox[3] - bbox[1],
    )
    (glow_layout if defer else layout).append(entry)


def neon_v(d, x, y, chars, color, size=22, glow_layer=None):
    """縦書きネオン看板"""
    wch = size + 8
    hgt = (size + 6) * len(chars) + 12
    d.rectangle([x - 3, y - 3, x + wch + 3, y + hgt + 3], fill=shade(color, -150) + (255,))
    d.rectangle([x, y, x + wch, y + hgt], fill=(15, 10, 17, 255))
    d.rectangle([x, y, x + wch, y + hgt], outline=color + (255,), width=2)
    f = font(size)
    for i, ch in enumerate(chars):
        d.text((x + 4, y + 6 + i * (size + 6)), ch, font=f, fill=color + (255,))
    if glow_layer is not None:
        gd = ImageDraw.Draw(glow_layer)
        gd.rectangle([x - 8, y - 8, x + wch + 8, y + hgt + 8], fill=color + (30,))
    return hgt


def neon_h(d, x, y, label, color, size=22, glow_layer=None):
    """横書きネオン看板"""
    sw = len(label) * (size + 2) + 16
    sh = size + 14
    d.rectangle([x, y, x + sw, y + sh], fill=(16, 8, 13, 255))
    d.rectangle([x, y, x + sw, y + sh], outline=color + (255,), width=2)
    d.text((x + 8, y + 5), label, font=font(size), fill=color + (255,))
    if glow_layer is not None:
        gd = ImageDraw.Draw(glow_layer)
        gd.rectangle([x - 6, y - 6, x + sw + 6, y + sh + 6], fill=color + (34,))
    return sw, sh


def facade_texture(d, x0, y0, x1, y1, base, seed, amount=900, dv_range=8):
    rnd = random.Random(seed)
    for _ in range(amount):
        px = rnd.randrange(x0, x1)
        py = rnd.randrange(y0, y1)
        d.point((px, py), fill=shade(base, rnd.randrange(-dv_range, dv_range + 1)) + (255,))
    # 雨だれ
    for _ in range(4):
        px = rnd.randrange(x0 + 4, x1 - 4)
        sy = rnd.randrange(y0 + 10, y0 + 90)
        ln = rnd.randrange(40, 130)
        for py in range(sy, min(sy + ln, y1)):
            d.point((px, py), fill=shade(base, -10) + (255,))


def window(d, wx, wy, ww, wh, c, mullion=True):
    d.rectangle([wx - 1, wy - 1, wx + ww + 1, wy + wh + 1], fill=(9, 10, 16, 255))
    d.rectangle([wx, wy, wx + ww, wy + wh], fill=c + (255,))
    if mullion and c != (0, 0, 0):
        dk = (c[0] * 55 // 100, c[1] * 55 // 100, c[2] * 55 // 100)
        d.line([(wx + ww // 2, wy), (wx + ww // 2, wy + wh)], fill=dk + (255,))
        d.line([(wx, wy + wh // 2), (wx + ww, wy + wh // 2)], fill=dk + (255,))


def pick_window(rnd, warm_bias=0.42, cool_bias=0.52):
    r = rnd.random()
    if r < warm_bias:
        return rnd.choice(WARM)
    if r < cool_bias:
        return rnd.choice(COOL)
    return None  # 消灯


# ─── SKY: 夜空 + 星 + 三日月 + 山影 ──────────────────────────────────
random.seed(20261231)
sky, d = new_layer()
for y in range(H):
    t = y / H
    if t < 0.42:
        c = lerp((5, 5, 22), (17, 15, 48), t / 0.42)
    elif t < 0.62:
        c = lerp((17, 15, 48), (33, 21, 50), (t - 0.42) / 0.2)   # 地平の残光
    else:
        c = lerp((33, 21, 50), (16, 12, 30), (t - 0.62) / 0.38)  # 下は街の峡谷の闇へ
    d.line([(0, y), (W, y)], fill=c + (255,))
for _ in range(170):
    x, y = random.randrange(W), random.randrange(230)
    b = random.choice([70, 100, 140, 180])
    d.point((x, y), fill=(b, b, b + 30, 255))
# 月 (三日月)
mx, my, mr = 508, 52, 20
d.ellipse([mx - mr, my - mr, mx + mr, my + mr], fill=(232, 226, 192, 255))
d.ellipse([mx - mr + 12, my - mr - 8, mx + mr + 13, my + mr - 6], fill=(7, 7, 27, 255))
# 山影
mtn = [(0, 210), (70, 158), (140, 196), (228, 138), (318, 188), (408, 152), (500, 198), (578, 168), (640, 200)]
for i in range(len(mtn) - 1):
    d.line([mtn[i], mtn[i + 1]], fill=(9, 10, 26, 255))
d.polygon(mtn + [(640, 320), (0, 320)], fill=(9, 10, 26, 255))
register(sky, "sky", "sky.png", "far")


# ─── FAR: 高層スカイライン (棟ごとにトップの形を変えた塔の列) ─────────
def far_windows(d, x0, top, x1, ybot, seed, step_x=10, step_y=13, density=0.16, win=(3, 5)):
    rnd = random.Random(seed)
    for wy in range(top + 12, ybot - 8, step_y):
        for wx in range(x0 + 5, x1 - 6, step_x):
            if rnd.random() < density:
                c = rnd.choice(WARM + COOL)
                d.rectangle([wx, wy, wx + win[0], wy + win[1]], fill=c + (255,))


def far_tower(name, x, bw, top, tone, seed, style):
    """遠景高層。1棟ずつレイヤーに描いて棟別スプライトにする"""
    img, d = new_layer()
    x1 = x + bw
    d.rectangle([x, top, x1, 620], fill=tone + (255,))
    cx = (x + x1) // 2
    if style == "spire":
        d.polygon([(x + 4, top), (x1 - 4, top), (cx, top - 34)], fill=tone + (255,))
        d.line([(cx, top - 34), (cx, top - 52)], fill=tone + (255,))
        d.point((cx, top - 54), fill=(255, 70, 70, 255))
    elif style == "stepped":
        d.rectangle([x + 8, top - 16, x1 - 8, top], fill=tone + (255,))
        d.rectangle([x + 16, top - 30, x1 - 16, top - 16], fill=tone + (255,))
        d.line([(cx, top - 30), (cx, top - 44)], fill=tone + (255,))
        d.point((cx, top - 46), fill=(255, 70, 70, 255))
    elif style == "twin":
        d.rectangle([x + 2, top - 20, x + bw // 2 - 3, top], fill=tone + (255,))
        d.rectangle([x + bw // 2 + 3, top - 26, x1 - 2, top], fill=tone + (255,))
        d.point((x + bw // 4, top - 24), fill=(255, 70, 70, 255))
        d.point((x + 3 * bw // 4, top - 30), fill=(255, 70, 70, 255))
    elif style == "slab":
        d.rectangle([x + 3, top - 8, x1 - 3, top], fill=shade(tone, 8) + (255,))
    elif style == "crane":  # 工事中: クレーンと吊り荷
        d.rectangle([x + 6, top - 12, x1 - 6, top], fill=tone + (255,))
        mast = x + 10
        d.line([(mast, top - 12), (mast, top - 66)], fill=tone + (255,))
        d.line([(mast, top - 66), (mast + 74, top - 60)], fill=tone + (255,))
        d.line([(mast, top - 66), (mast - 16, top - 56)], fill=tone + (255,))
        d.line([(mast + 58, top - 61), (mast + 58, top - 30)], fill=tone + (255,))
        d.rectangle([mast + 52, top - 30, mast + 64, top - 20], fill=tone + (255,))
        d.point((mast, top - 68), fill=(255, 70, 70, 255))
    far_windows(d, x, top, x1, 620, seed, density=0.15)
    register(img, name, f"towers/{name}.png", "far")


far_tower("f01-slab", -10, 74, 128, (13, 13, 33), 301, "slab")
far_tower("f02-spire", 58, 56, 84, (12, 12, 30), 302, "spire")
far_tower("f03-stepped", 108, 84, 150, (14, 13, 35), 303, "stepped")
far_tower("f04-twin", 186, 62, 66, (11, 11, 29), 304, "twin")
far_tower("f05-crane", 242, 92, 168, (13, 13, 33), 305, "crane")
far_tower("f06-spire", 328, 58, 96, (12, 12, 31), 306, "spire")
far_tower("f07-slab", 380, 80, 140, (14, 14, 36), 307, "slab")
far_tower("f08-stepped", 454, 64, 74, (11, 11, 29), 308, "stepped")
far_tower("f09-twin", 512, 70, 158, (13, 13, 33), 309, "twin")
far_tower("f10-spire", 576, 76, 110, (12, 12, 30), 310, "spire")


def mid_ridge_tower(name, x, bw, top, tone, seed):
    """稜線 (高層と雑居ビルの間) の塔。棟別スプライト (層は far)"""
    img, d = new_layer()
    x1 = x + bw
    d.rectangle([x, top, x1, 700], fill=tone + (255,))
    if seed % 3 == 0:
        d.rectangle([x + bw // 2 - 6, top - 14, x + bw // 2 + 6, top], fill=tone + (255,))
    far_windows(d, x, top, x1, 700, seed, step_x=12, step_y=15, density=0.2, win=(4, 6))
    register(img, name, f"towers/{name}.png", "far")


mid_ridge_tower("ridge-1", 0, 90, 300, (17, 16, 40), 401)
mid_ridge_tower("ridge-2", 96, 70, 348, (16, 15, 38), 402)
mid_ridge_tower("ridge-3", 430, 84, 316, (17, 16, 40), 403)
mid_ridge_tower("ridge-4", 520, 66, 360, (16, 15, 38), 404)
mid_ridge_tower("ridge-5", 592, 60, 330, (17, 16, 40), 405)

# ─── MID: 雑居ビル群 (棟ごとに専用描画・棟別スプライト) ──────────────


def roof_tank(d, cx, top, base, w=26, h=20):
    d.rectangle([cx - w // 2, top - h, cx + w // 2, top], fill=shade(base, 8) + (255,))
    d.rectangle([cx - w // 2 - 3, top - h - 4, cx + w // 2 + 3, top - h], fill=shade(base, 20) + (255,))
    d.line([(cx - w // 2, top - h // 2), (cx + w // 2, top - h // 2)], fill=shade(base, -8) + (255,))


def roof_hut(d, x, top, base, w=34, h=24, lit=True, seed=1):
    d.rectangle([x, top - h, x + w, top], fill=shade(base, 6) + (255,))
    d.rectangle([x - 2, top - h - 3, x + w + 2, top - h], fill=shade(base, 18) + (255,))
    if lit:
        c = random.Random(seed).choice(WARM)
        window(d, x + w // 2 - 5, top - h + 6, 10, 11, c)


def antenna(d, x, top, h=30, seed=1):
    rnd = random.Random(seed)
    d.line([(x, top), (x, top - h)], fill=(70, 74, 92, 255))
    for i in range(3):
        yy = top - h + 4 + i * 7
        wdt = rnd.randrange(6, 13)
        d.line([(x - wdt, yy), (x + wdt, yy)], fill=(70, 74, 92, 255))


def finish_building(img, glow, name):
    """棟別スプライトとして登録する。

    グロー (看板の光の滲み) は自棟のファサードだけでなく隣の棟にも
    滲むため、ファサードとは別スプライトにし、全棟のファサードの
    後に描画する (glow_layout 経由)。差し替え単位は棟ごとのまま。
    """
    register(img, name, f"buildings/{name}.png", "mid")
    register(glow, name + "-glow", f"buildings/{name}-glow.png", "mid", defer=True)


# B1: 角の唐樓 — 丸みのあるコーナーに縦長の湾曲窓、茶餐廳の縦看板
def b1():
    img, d = new_layer()
    glow, _ = new_layer()
    base = (47, 38, 43)
    x0, x1, top = 0, 102, 478
    d.rectangle([x0, top, x1, H], fill=base + (255,))
    d.rectangle([x0, top, x1, top + 4], fill=shade(base, 18) + (255,))
    facade_texture(d, x0, top, x1, H, base, 11)
    roof_tank(d, 74, top, base)
    antenna(d, 22, top, 34, 12)
    rnd = random.Random(111)
    # コーナーの湾曲窓 (左端の列はアーチ窓)
    for wy in range(top + 26, 800, 56):
        d.rectangle([5, wy - 2, 25, wy + 30], fill=(9, 10, 16, 255))
        c = pick_window(rnd, 0.5, 0.6)
        d.rectangle([7, wy, 23, wy + 28], fill=(c if c else shade(base, 10)) + (255,))
        d.arc([7, wy - 4, 23, wy + 10], 180, 360, fill=(90, 84, 92, 255))
        d.line([(15, wy), (15, wy + 28)], fill=shade(base, -14) + (255,))
    # 通常窓
    for wy in range(top + 26, 796, 56):
        for wx in (38, 66):
            c = pick_window(rnd)
            if c:
                window(d, wx, wy, 15, 19, c)
                if rnd.random() < 0.25:
                    d.rectangle([wx + 2, wy + 22, wx + 12, wy + 27], fill=shade(base, 24) + (255,))
            else:
                d.rectangle([wx, wy, wx + 15, wy + 19], fill=shade(base, 9) + (255,))
    neon_v(d, 66, 560, "茶餐廳", (255, 84, 112), 22, glow)
    finish_building(img, glow, "b1-corner-tonglau")


# B2: 緑タイルの棟 — 細かいタイル目地と小窓の密なリズム、賓館の突出し看板
def b2():
    img, d = new_layer()
    glow, _ = new_layer()
    base = (29, 46, 42)
    x0, x1, top = 98, 206, 428
    d.rectangle([x0, top, x1, H], fill=base + (255,))
    for gx in range(x0, x1, 8):  # タイル目地
        d.line([(gx, top), (gx, H)], fill=shade(base, -5) + (255,))
    for gy in range(top, H, 8):
        d.line([(x0, gy), (x1, gy)], fill=shade(base, -5) + (255,))
    facade_texture(d, x0, top, x1, H, base, 23, amount=500)
    d.rectangle([x0, top, x1, top + 4], fill=shade(base, 16) + (255,))
    roof_hut(d, x0 + 10, top, base, seed=24)
    roof_tank(d, 172, top, base, w=22, h=17)
    rnd = random.Random(222)
    for wy in range(top + 24, 798, 44):
        for wx in range(x0 + 10, x1 - 16, 27):
            c = pick_window(rnd, 0.46, 0.56)
            if c:
                window(d, wx, wy, 12, 14, c)
            else:
                d.rectangle([wx, wy, wx + 12, wy + 14], fill=shade(base, 8) + (255,))
            if rnd.random() < 0.3:  # 室外機
                d.rectangle([wx + 1, wy + 17, wx + 11, wy + 23], fill=shade(base, 26) + (255,))
                d.ellipse([wx + 3, wy + 18, wx + 8, wy + 22], fill=shade(base, -6) + (255,))
    # 突出し看板 (賓館) はこの棟のもの
    sw, _sh = neon_h(d, 98, 560, "賓館", (255, 150, 40), 18, glow)
    d.line([(98 + 4, 560), (98 + 4, 548)], fill=(70, 66, 74, 255))
    d.line([(98 + sw - 4, 560), (98 + sw - 4, 548)], fill=(70, 66, 74, 255))
    finish_building(img, glow, "b2-green-tile")


# B3: 狭い棟 — 室外機だらけ、配管2本、洗濯物、大押の縦看板、影印の突出し看板
def b3():
    img, d = new_layer()
    glow, _ = new_layer()
    base = (37, 39, 55)
    x0, x1, top = 202, 294, 512
    d.rectangle([x0, top, x1, H], fill=base + (255,))
    facade_texture(d, x0, top, x1, H, base, 37)
    d.rectangle([x0, top, x1, top + 4], fill=shade(base, 15) + (255,))
    antenna(d, 262, top, 40, 38)
    antenna(d, 276, top, 26, 39)
    for px in (212, 284):  # 縦配管
        d.line([(px, top), (px, H)], fill=shade(base, -16) + (255,))
        d.line([(px + 2, top), (px + 2, H)], fill=shade(base, 22) + (255,))
        for by in range(top + 30, H - 20, 90):
            d.rectangle([px - 2, by, px + 4, by + 4], fill=shade(base, 10) + (255,))
    rnd = random.Random(333)
    for wy in range(top + 24, 792, 52):
        for wx in (224, 254):
            c = pick_window(rnd, 0.48, 0.58)
            if c:
                window(d, wx, wy, 14, 17, c)
            else:
                d.rectangle([wx, wy, wx + 14, wy + 17], fill=shade(base, 9) + (255,))
            # 室外機はほぼ全窓に (この棟の個性)
            d.rectangle([wx + 1, wy + 20, wx + 13, wy + 27], fill=shade(base, 28) + (255,))
            d.ellipse([wx + 3, wy + 21, wx + 9, wy + 26], fill=shade(base, -4) + (255,))
    # 洗濯物の竿
    ly = 668
    d.line([(216, ly), (282, ly)], fill=(96, 102, 118, 255), width=2)
    cols = [(205, 95, 95), (228, 224, 208), (95, 130, 198), (238, 198, 92)]
    for i, c in enumerate(cols):
        d.rectangle([222 + i * 15, ly + 2, 233 + i * 15, ly + 16], fill=c + (255,))
    neon_v(d, 206, 560, "大押", (25, 227, 208), 22, glow)
    # 突出し看板 (影印) はこの棟のもの
    sw, _sh = neon_h(d, 206, 742, "影印", (168, 216, 232), 18, glow)
    d.line([(206 + 4, 742), (206 + 4, 730)], fill=(70, 66, 74, 255))
    d.line([(206 + sw - 4, 742), (206 + sw - 4, 730)], fill=(70, 66, 74, 255))
    finish_building(img, glow, "b3-narrow-ac")


# B4: 幅広の棟 — 壁面の大きなペンキ広告 (老字號)、屋上の酒店看板と給水塔、涼茶の突出し看板
def b4():
    img, d = new_layer()
    glow, _ = new_layer()
    base = (45, 35, 39)
    x0, x1, top = 290, 426, 452
    d.rectangle([x0, top, x1, H], fill=base + (255,))
    facade_texture(d, x0, top, x1, H, base, 41)
    d.rectangle([x0, top, x1, top + 4], fill=shade(base, 16) + (255,))
    roof_tank(d, 330, top, base, w=30, h=23)
    roof_hut(d, 384, top, base, w=30, h=20, seed=42)
    # 屋上の横書き看板 酒店
    neon_h(d, 306, top - 40, "酒店", (255, 47, 136), 24, glow)
    d.line([(318, top - 12), (318, top)], fill=(60, 56, 66, 255), width=2)
    d.line([(392, top - 12), (392, top)], fill=(60, 56, 66, 255), width=2)
    # 壁面ペンキ広告 (色あせた老字號) — ベタの薄色で描く
    ghost = shade(base, 30)
    d.text((312, 486), "濟生堂", font=font(44), fill=ghost + (255,))
    d.text((316, 540), "祖傳秘方 · 跌打酒", font=font(17), fill=shade(base, 20) + (255,))
    d.rectangle([308, 482, 408, 568], outline=shade(base, 14) + (255,), width=2)
    rnd = random.Random(444)
    for wy in range(top + 148, 796, 58):
        for wx in range(x0 + 14, x1 - 20, 34):
            c = pick_window(rnd)
            if c:
                window(d, wx, wy, 16, 20, c)
                if rnd.random() < 0.16:  # 人影
                    d.rectangle([wx + 4, wy + 10, wx + 11, wy + 20], fill=(c[0] * 38 // 100, c[1] * 38 // 100, c[2] * 38 // 100, 255))
            else:
                d.rectangle([wx, wy, wx + 16, wy + 20], fill=shade(base, 9) + (255,))
    # 突出し看板 (涼茶) はこの棟のもの
    sw, _sh = neon_h(d, 294, 648, "涼茶", (140, 220, 160), 18, glow)
    d.line([(294 + 4, 648), (294 + 4, 636)], fill=(70, 66, 74, 255))
    d.line([(294 + sw - 4, 648), (294 + sw - 4, 636)], fill=(70, 66, 74, 255))
    finish_building(img, glow, "b4-ghost-ad")


# B5: 低い棟 — 丸窓の列と傾斜した屋上増築、麻雀館の縦看板、藥房の突出し看板
def b5():
    img, d = new_layer()
    glow, _ = new_layer()
    base = (41, 34, 48)
    x0, x1, top = 422, 518, 540
    d.rectangle([x0, top, x1, H], fill=base + (255,))
    facade_texture(d, x0, top, x1, H, base, 53)
    # 傾斜屋根の増築部
    d.polygon([(x0 + 8, top), (x0 + 52, top - 26), (x0 + 88, top - 26), (x1, top)], fill=shade(base, 10) + (255,))
    d.line([(x0 + 52, top - 26), (x0 + 88, top - 26)], fill=shade(base, 24) + (255,))
    roof_hut(d, x1 - 34, top, base, w=26, h=18, seed=54)
    rnd = random.Random(555)
    # 丸窓の列
    for wy in range(top + 30, 780, 62):
        c = pick_window(rnd, 0.5, 0.6)
        d.ellipse([x0 + 12, wy, x0 + 30, wy + 18], fill=(9, 10, 16, 255))
        d.ellipse([x0 + 14, wy + 2, x0 + 28, wy + 16], fill=(c if c else shade(base, 10)) + (255,))
        d.line([(x0 + 21, wy + 2), (x0 + 21, wy + 16)], fill=shade(base, -12) + (255,))
    for wy in range(top + 30, 790, 62):
        for wx in (x0 + 44, x0 + 70):
            c = pick_window(rnd)
            if c:
                window(d, wx, wy, 13, 16, c)
            else:
                d.rectangle([wx, wy, wx + 13, wy + 16], fill=shade(base, 9) + (255,))
    neon_v(d, x1 - 34, 600, "麻雀館", (255, 190, 60), 20, glow)
    # 突出し看板 (藥房) はこの棟のもの
    sw, _sh = neon_h(d, 424, 700, "藥房", (255, 84, 112), 18, glow)
    d.line([(424 + 4, 700), (424 + 4, 688)], fill=(70, 66, 74, 255))
    d.line([(424 + sw - 4, 700), (424 + sw - 4, 688)], fill=(70, 66, 74, 255))
    finish_building(img, glow, "b5-round-windows")


# B6: 外階段の棟 — ジグザグの非常階段とバルコニー、アンテナ林
def b6():
    img, d = new_layer()
    glow, _ = new_layer()
    base = (30, 44, 50)
    x0, x1, top = 514, 640, 466
    d.rectangle([x0, top, x1, H], fill=base + (255,))
    facade_texture(d, x0, top, x1, H, base, 67)
    d.rectangle([x0, top, x1, top + 4], fill=shade(base, 16) + (255,))
    for ax, ah, sd in ((536, 36, 61), (560, 48, 62), (592, 30, 63), (616, 42, 64)):
        antenna(d, ax, top, ah, sd)
    roof_tank(d, 552, top, base, w=24, h=18)
    rnd = random.Random(666)
    # バルコニー (左半分): 張り出し + 手すり + 植木/洗濯物
    for wy in range(top + 30, 770, 64):
        for wx in (524, 556):
            c = pick_window(rnd, 0.46, 0.56)
            if c:
                window(d, wx, wy, 14, 18, c)
            else:
                d.rectangle([wx, wy, wx + 14, wy + 18], fill=shade(base, 9) + (255,))
            d.rectangle([wx - 3, wy + 21, wx + 17, wy + 24], fill=shade(base, 20) + (255,))
            for rx in range(wx - 3, wx + 17, 4):
                d.line([(rx, wy + 14), (rx, wy + 21)], fill=shade(base, 20) + (255,))
            if rnd.random() < 0.4:
                d.rectangle([wx + 8, wy + 15, wx + 13, wy + 21], fill=(52, 110, 62, 255))
    # 外付け非常階段 (右半分): 斜行 + 踊り場
    sx0, sx1 = 592, 632
    for i, wy in enumerate(range(top + 44, 780, 74)):
        d.rectangle([sx0 - 4, wy + 30, sx1 + 2, wy + 34], fill=shade(base, 26) + (255,))
        if i % 2 == 0:
            d.line([(sx0, wy + 30), (sx1, wy)], fill=shade(base, 26) + (255,), width=2)
            d.line([(sx0, wy + 24), (sx1, wy - 6)], fill=shade(base, 18) + (255,))
        else:
            d.line([(sx0, wy), (sx1, wy + 30)], fill=shade(base, 26) + (255,), width=2)
            d.line([(sx0, wy - 6), (sx1, wy + 24)], fill=shade(base, 18) + (255,))
        c = pick_window(rnd, 0.4, 0.5)
        if c:
            window(d, 600, wy - 22, 12, 15, c)
    neon_v(d, 518, 620, "同興隆", (255, 110, 60), 20, glow)
    finish_building(img, glow, "b6-fire-stairs")


b1()
b2()
b3()
b4()
b5()
b6()
layout.extend(glow_layout)  # グローは全棟ファサードの後、店舗帯より前

# ─── STREET: たるんだ電線 + 路面の店舗帯 ─────────────────────────────
street, d = new_layer()
glow, gd = new_layer()
for pts in [[(0, 560), (150, 580), (330, 570), (500, 586), (640, 576)],
            [(0, 716), (200, 734), (420, 726), (640, 738)]]:
    for i in range(len(pts) - 1):
        d.line([pts[i], pts[i + 1]], fill=(8, 9, 14, 255), width=2)
d.rectangle([0, H - 76, W, H], fill=(11, 9, 18, 255))
f_shop = font(17)
shops = [(8, 104, (255, 150, 60), "士多"), (124, 88, (255, 70, 110), "茶檔"),
         (224, 92, (255, 196, 107), "藥房"), (328, 112, (60, 220, 200), "大押"),
         (452, 88, (255, 120, 50), "電梯"), (552, 80, (255, 84, 112), "豆腐坊")]
for sx, sw, c, label in shops:
    for i in range(4):
        seg = sw // 4
        d.rectangle([sx + i * seg, H - 76, sx + (i + 1) * seg, H - 66],
                    fill=(c[0] // 3 + 16, c[1] // 3 + 16, c[2] // 3 + 16, 255) if i % 2 == 0
                    else (52, 50, 58, 255))
    d.rectangle([sx, H - 64, sx + sw, H - 6], fill=(c[0] // 4 + 26, c[1] // 4 + 26, c[2] // 4 + 22, 255))
    for lx in range(sx + 10, sx + sw - 4, 18):
        d.line([(lx, H - 60), (lx, H - 10)], fill=(12, 10, 15, 160))
    d.rectangle([sx, H - 92, sx + sw, H - 78], fill=(13, 9, 14, 255))
    d.rectangle([sx, H - 92, sx + sw, H - 78], outline=c + (255,))
    d.text((sx + 6, H - 93), label, font=f_shop, fill=c + (255,))
    gd.rectangle([sx - 4, H - 96, sx + sw + 4, H - 2], fill=c + (24,))
street = Image.alpha_composite(street, glow)
register(street, "street", "street.png", "mid")

# ─── レイアウト TS の生成 ────────────────────────────────────────────
lines = [
    "/**",
    " * 香港夜景背景 (Issue #66) のスプライト配置レイアウト。",
    " *",
    " * tools/gen_hk_bg.py が生成する。手で編集しないこと。",
    " * 素材はビル1棟ずつのスプライト (public/assets/bg/) で、x/y は",
    " * 背景キャンバス (640x904) 上の切り出し原点。",
    " * layer はパララックス層 (far = 遠景 / mid = 中景)。配列順 = 描画順。",
    " */",
    "export interface BgSpriteEntry {",
    "  /** スプライト名 (棟の識別子) */",
    "  name: string",
    "  /** public からのパス */",
    "  path: string",
    "  /** パララックス層 */",
    "  layer: 'far' | 'mid'",
    "  /** 背景キャンバス上の X (切り出し原点) */",
    "  x: number",
    "  /** 背景キャンバス上の Y (切り出し原点) */",
    "  y: number",
    "  /** スプライトの幅 */",
    "  w: number",
    "  /** スプライトの高さ */",
    "  h: number",
    "}",
    "",
    "export const BG_SPRITES: readonly BgSpriteEntry[] = [",
]
for name, path, layer, x, y, w, h in layout:
    one_line = (
        f"  {{ name: '{name}', path: '{path}', layer: '{layer}',"
        f" x: {x}, y: {y}, w: {w}, h: {h} }},"
    )
    if len(one_line) <= 80:  # prettier の printWidth に合わせる
        lines.append(one_line)
    else:
        lines += [
            "  {",
            f"    name: '{name}',",
            f"    path: '{path}',",
            f"    layer: '{layer}',",
            f"    x: {x},",
            f"    y: {y},",
            f"    w: {w},",
            f"    h: {h},",
            "  },",
        ]
lines.append("]")
lines.append("")
os.makedirs(os.path.dirname(LAYOUT), exist_ok=True)
with open(LAYOUT, "w", encoding="utf-8") as f:
    f.write("\n".join(lines))
print(f"generated {len(layout)} sprites + layout")
