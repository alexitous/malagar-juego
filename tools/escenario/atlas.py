"""Rótulos, cortinas, estandartes y farolillos pintados (caligrafía con fuentes OFL) -> dos atlas y su tabla de recortes."""
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops
import numpy as np, json, random
D = '/root/malagar-3d/calle/'; OUT = '/root/malagar-juego/public/calle/'
random.seed(5); rng = np.random.default_rng(5)
BRUSH = D + 'fonts/YujiBoku-Regular.ttf'; MIN = D + 'fonts/ShipporiMincho-ExtraBold.ttf'
def noise(w, h, amp, blur=1.2, scale=1):
    a = rng.normal(0, amp, (max(1, h // scale), max(1, w // scale))).astype(np.float32)
    im = Image.fromarray(np.clip(a + 128, 0, 255).astype('uint8')).resize((w, h), Image.BICUBIC).filter(ImageFilter.GaussianBlur(blur))
    return np.asarray(im, np.float32) - 128
def tint(w, h, col, amp=10, grain=None):
    a = np.ones((h, w, 3), np.float32) * np.array(col, np.float32)
    n = noise(w, h, amp, 1.5, 4) + noise(w, h, amp * 0.5, 0.6)
    if grain == 'v': n = n + np.repeat(noise(w, 1, amp * 1.6, 0.4), h, 0)
    if grain == 'h': n = n + np.repeat(noise(1, h, amp * 1.6, 0.4), w, 1)
    return Image.fromarray(np.clip(a + n[..., None], 0, 255).astype('uint8'))
def vtext(im, txt, font, fill, box, pad=0.1, worn=0.0):
    """Texto vertical (un carácter bajo otro) centrado en box=(x0,y0,x1,y1)."""
    x0, y0, x1, y1 = box; w, h = x1 - x0, y1 - y0; n = len(txt)
    size = int(min(w * (1 - 2 * pad), h * (1 - 2 * pad) / n) * 0.98)
    f = ImageFont.truetype(font, size); layer = Image.new('L', im.size, 0); d = ImageDraw.Draw(layer)
    step = h * (1 - 2 * pad) / n
    for i, ch in enumerate(txt):
        d.text((x0 + w / 2, y0 + h * pad + step * (i + 0.5)), ch, font=f, fill=255, anchor='mm')
    if worn: layer = ImageChops.multiply(layer, Image.fromarray(np.clip(255 - np.clip(noise(*im.size, 90, 1.0, 3) - 30, 0, 255) * worn * 3, 0, 255).astype('uint8')))
    im.paste(Image.new('RGB', im.size, fill), (0, 0), layer)
def htext(im, txt, font, fill, box, pad=0.12, worn=0.0, rtl=True):
    x0, y0, x1, y1 = box; w, h = x1 - x0, y1 - y0; n = len(txt); t = txt[::-1] if rtl else txt
    size = int(min(h * (1 - 2 * pad), w * (1 - 2 * pad) / n) * 0.98)
    f = ImageFont.truetype(font, size); layer = Image.new('L', im.size, 0); d = ImageDraw.Draw(layer)
    step = w * (1 - 2 * pad) / n
    for i, ch in enumerate(t): d.text((x0 + w * pad + step * (i + 0.5), y0 + h / 2), ch, font=f, fill=255, anchor='mm')
    im.paste(Image.new('RGB', im.size, fill), (0, 0), layer)
cells = {}
def put(atlas, name, im, x, y):
    atlas.paste(im, (x, y)); W, H = atlas.size
    cells[name] = [x / W, y / H, (x + im.width) / W, (y + im.height) / H]

# ---------------- atlas iluminado: rótulos, cortinas, estandartes, persiana ----------------
A = Image.new('RGB', (1024, 1024), (30, 22, 16))
for i, (txt, wood, ink) in enumerate([('酒', (46, 30, 20), (214, 178, 96)), ('茶', (70, 48, 30), (20, 16, 12)), ('宿', (38, 26, 20), (226, 214, 190)), ('蕎麦', (84, 60, 38), (22, 16, 12)), ('薬', (40, 28, 20), (198, 60, 40)), ('味噌', (60, 40, 26), (226, 214, 190))]):
    im = tint(128, 384, wood, 9, 'v'); d = ImageDraw.Draw(im)
    d.rectangle((0, 0, 127, 383), outline=(18, 12, 8), width=5); d.rectangle((7, 7, 120, 376), outline=tuple(int(c * 0.6) for c in wood), width=2)
    vtext(im, txt, BRUSH, ink, (10, 14, 118, 370), 0.06, worn=0.5); put(A, f'kanban{i}', im, i * 128, 0)
for i, (txt, bg, ink) in enumerate([('祭', (214, 206, 190), (160, 30, 24)), ('団子', (176, 40, 30), (236, 228, 210)), ('蕎麦', (36, 52, 104), (236, 228, 210)), ('大売出し', (214, 206, 190), (24, 20, 18))]):
    im = tint(96, 448, bg, 7); d = ImageDraw.Draw(im)
    d.rectangle((0, 0, 95, 22), fill=tuple(int(c * 0.55) for c in bg)); d.rectangle((0, 426, 95, 447), fill=tuple(int(c * 0.55) for c in bg))
    vtext(im, txt, BRUSH, ink, (4, 30, 92, 420), 0.03); put(A, f'nobori{i}', im, 768 + (i % 2) * 96 if i < 2 else (i - 2) * 96, 0 if i < 2 else 384)
for i, (txt, bg, ink) in enumerate([('酒', (28, 40, 86), (232, 226, 210)), ('茶', (104, 44, 30), (236, 226, 200)), ('ゆ', (30, 44, 92), (232, 226, 210)), ('◯', (214, 204, 184), (30, 40, 84))]):
    im = tint(320, 224, bg, 7, 'v'); d = ImageDraw.Draw(im)
    d.rectangle((0, 0, 319, 16), fill=tuple(int(c * 0.7) for c in bg))
    if txt == '◯': d.ellipse((110, 62, 210, 162), outline=ink, width=12); d.rectangle((150, 96, 170, 128), fill=ink)
    else: htext(im, txt, BRUSH if txt != 'ゆ' else MIN, ink, (60, 30, 260, 200), 0.02)
    for k in (1, 2): d.line((k * 320 // 3, 70, k * 320 // 3, 224), fill=tuple(int(c * 0.35) for c in bg), width=3)
    a = np.asarray(im, np.float32); a *= (1 - 0.25 * np.linspace(0, 1, 224)[:, None, None] ** 2); im = Image.fromarray(a.astype('uint8'))
    put(A, f'noren{i}', im, 384 + (i % 2) * 320, 384 + (i // 2) * 224)
for i, (txt, wood, ink) in enumerate([('酒屋', (52, 34, 22), (218, 184, 104)), ('茶屋', (96, 70, 44), (22, 16, 12))]):
    im = tint(384, 160, wood, 9, 'h'); d = ImageDraw.Draw(im)
    d.rectangle((0, 0, 383, 159), outline=(18, 12, 8), width=6); htext(im, txt, BRUSH, ink, (16, 10, 368, 150), 0.06); put(A, f'rotulo{i}', im, i * 384, 832)
im = tint(256, 192, (150, 124, 78), 6, 'h'); d = ImageDraw.Draw(im)
for y in range(0, 192, 4): d.line((0, y, 255, y), fill=(84, 66, 40), width=1)
for x in (40, 128, 216): d.line((x, 0, x, 191), fill=(60, 44, 28), width=3)
d.rectangle((0, 0, 255, 8), fill=(50, 36, 24)); put(A, 'sudare', im, 768, 832)
im = tint(192, 384, (60, 44, 30), 8, 'v'); put(A, 'liso', im, 192, 384)       # madera lisa para cantos
A.save(OUT + 'rotulos.webp', quality=92)

# ---------------- atlas emisivo: farolillos y farolas ----------------
E = Image.new('RGB', (1024, 512), (0, 0, 0))
def lantern(base, ink, txt, w=256, h=256, ribs=11, font=BRUSH):
    a = np.ones((h, w, 3), np.float32) * np.array(base, np.float32)
    v = np.abs(np.linspace(-1, 1, h))[:, None, None]; a *= (1 - 0.5 * v ** 2.2)                 # más luz en el centro (la vela)
    y = np.arange(h)[:, None, None]; a *= 1 - 0.2 * (np.abs(((y % (h / ribs)) / (h / ribs)) - 0.5) < 0.09)   # aros de bambú
    a += noise(w, h, 6, 1.0, 2)[..., None]
    im = Image.fromarray(np.clip(a, 0, 255).astype('uint8'))
    if txt:
        for cx in (0.25, 0.75): vtext(im, txt, font, ink, (int(w * (cx - 0.2)), int(h * 0.12), int(w * (cx + 0.2)), int(h * 0.88)), 0.02)
    return im
put(E, 'farol0', lantern((255, 214, 150), (24, 16, 12), '酒'), 0, 0)
put(E, 'farol1', lantern((255, 214, 150), (150, 24, 18), '祭'), 256, 0)
put(E, 'farol2', lantern((255, 70, 36), (20, 10, 8), '酒'), 512, 0)
put(E, 'farol3', lantern((255, 78, 40), (20, 10, 8), '居酒屋'), 768, 0)
put(E, 'farol4', lantern((255, 220, 160), (30, 20, 14), '御神燈'), 0, 256)
im = lantern((255, 208, 140), None, '', ribs=1); d = ImageDraw.Draw(im)                          # farola andon: papel con retícula
for x in (0, 85, 170, 250): d.rectangle((x, 0, x + 5, 255), fill=(34, 22, 14))
for y in (0, 84, 168, 250): d.rectangle((0, y, 255, y + 5), fill=(34, 22, 14))
put(E, 'andon', im, 256, 256)
im = lantern((255, 226, 170), (170, 30, 22), '', ribs=9); d = ImageDraw.Draw(im)                # farolillo de fiesta con franjas rojas
d.rectangle((0, 0, 255, 34), fill=(190, 34, 24)); d.rectangle((0, 221, 255, 255), fill=(190, 34, 24)); put(E, 'fiesta', im, 512, 256)
put(E, 'brasa', lantern((255, 190, 110), None, '', ribs=1), 768, 256)
E.save(OUT + 'faroles.webp', quality=92)
json.dump(cells, open(D + 'atlas.json', 'w'))
Image.fromarray(np.concatenate([np.asarray(A), np.pad(np.asarray(E), ((0, 512), (0, 0), (0, 0)))], 1)).save(D + 'atlas_prev.png')
