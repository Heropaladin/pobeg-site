"""Разрезать картинку с 4 булочками на отдельные значки:
bun-1 Пышка-упружка (верхняя левая), bun-2 Сердечная булочка (верхняя правая),
bun-3 Подтянутая плюшка (нижняя левая), bun-4 Персик в глазури (нижняя правая).
Белый фон делаем прозрачным через flood-fill от краёв (блики внутри булочек не трогаем).
"""
from collections import deque
from PIL import Image

SRC = 'upload/pasted_image_1795171992004.png'
W, H = 1024, 765
QUADS = [
    ('public/buns/bun-1.png', (0, 0, W // 2, H // 2)),
    ('public/buns/bun-2.png', (W // 2, 0, W, H // 2)),
    ('public/buns/bun-3.png', (0, H // 2, W // 2, H)),
    ('public/buns/bun-4.png', (W // 2, H // 2, W, H)),
]
PAD = 12          # отступ после обрезки полей
NEAR_WHITE = 242  # порог "почти белый"


def transparent_background(im: Image.Image) -> Image.Image:
    im = im.convert('RGBA')
    w, h = im.size
    px = im.load()

    def is_bg(x, y):
        r, g, b, _ = px[x, y]
        return r >= NEAR_WHITE and g >= NEAR_WHITE and b >= NEAR_WHITE

    seen = bytearray(w * h)
    q = deque()
    for x in range(w):
        for y in (0, h - 1):
            if is_bg(x, y) and not seen[y * w + x]:
                seen[y * w + x] = 1
                q.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if is_bg(x, y) and not seen[y * w + x]:
                seen[y * w + x] = 1
                q.append((x, y))
    while q:
        x, y = q.popleft()
        px[x, y] = (255, 255, 255, 0)
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and not seen[ny * w + nx] and is_bg(nx, ny):
                seen[ny * w + nx] = 1
                q.append((nx, ny))
    return im


for out, box in QUADS:
    quad = Image.open(SRC).crop(box)
    quad = transparent_background(quad)
    bbox = quad.getbbox()  # непрозрачная область
    if bbox:
        quad = quad.crop(bbox)
    # квадратный холст с прозрачными полями, булочка по центру
    w, h = quad.size
    side = max(w, h) + PAD * 2
    canvas = Image.new('RGBA', (side, side), (0, 0, 0, 0))
    canvas.paste(quad, ((side - w) // 2, (side - h) // 2), quad)
    canvas.save(out)
    print(out, canvas.size)
