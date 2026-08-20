"""Generate the procedural PBR textures the world uses.

Everything is tileable: noise is built on a periodic lattice and normal maps are
derived from the same height field with wrapped gradients. Run from anywhere:

    python tools/make-textures.py
"""
import os
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'assets', 'gen')
os.makedirs(OUT, exist_ok=True)
rng = np.random.default_rng(20260820)


def smooth(t):
    return t * t * (3 - 2 * t)


def periodic_value_noise(size, freq, seed):
    """Value noise on a freq x freq lattice that wraps at the texture edge."""
    g = np.random.default_rng(seed).random((freq, freq))
    xs = np.linspace(0, freq, size, endpoint=False)
    xi = np.floor(xs).astype(int)
    xf = smooth(xs - xi)[None, :]
    yi = xi[:, None]
    yf = smooth(xs - np.floor(xs))[:, None]
    x0, x1 = xi % freq, (xi + 1) % freq
    y0, y1 = yi % freq, (yi + 1) % freq
    a = g[y0, x0]
    b = g[y0, x1]
    c = g[y1, x0]
    d = g[y1, x1]
    return (a + (b - a) * xf) * (1 - yf) + (c + (d - c) * xf) * yf


def fbm(size, base_freq, octaves, seed, gain=0.5):
    out = np.zeros((size, size))
    amp, norm, freq = 1.0, 0.0, base_freq
    for o in range(octaves):
        out += periodic_value_noise(size, freq, seed + o * 101) * amp
        norm += amp
        amp *= gain
        freq *= 2
    return out / norm


def to_normal(height, strength=2.0):
    gx = np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)
    gy = np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)
    nx, ny, nz = -gx * strength, -gy * strength, np.ones_like(height)
    length = np.sqrt(nx ** 2 + ny ** 2 + nz ** 2)
    rgb = np.stack([nx / length, ny / length, nz / length], axis=-1)
    return Image.fromarray(np.uint8((rgb * 0.5 + 0.5) * 255))


def save(img, name, quality=92):
    path = os.path.join(OUT, name)
    if name.lower().endswith('.png'):
        img.save(path, optimize=True)
    else:
        img.convert('RGB').save(path, quality=quality, optimize=True)
    print('wrote', os.path.relpath(path), img.size)


def water_normals(size=512):
    """Overlapping wave trains, so the surface animates without obvious tiling."""
    yy, xx = np.mgrid[0:size, 0:size] / size * 2 * np.pi
    h = np.zeros((size, size))
    for k, (fx, fy, amp) in enumerate([(3, 1, 1.0), (1, 4, 0.8), (5, 3, 0.45),
                                       (7, 2, 0.3), (2, 8, 0.22), (11, 6, 0.12)]):
        h += np.sin(xx * fx + yy * fy + k * 1.7) * amp
    h += fbm(size, 8, 4, 7) * 1.2
    h = (h - h.min()) / (h.max() - h.min())
    save(to_normal(h, strength=6.0), 'water_normal.jpg')


def bark(size=1024):
    """Vertical fibres with knots: stretched noise plus a few darker rings."""
    fibre = fbm(size, 4, 5, 11)
    stretched = np.repeat(fbm(size, 64, 4, 13)[:, :1], size, axis=1)
    stretched = (stretched + fbm(size, 96, 3, 17) * 0.35)
    h = fibre * 0.35 + stretched * 0.65
    cracks = np.clip(1 - np.abs(fbm(size, 12, 4, 19) - 0.5) * 6, 0, 1) ** 2
    h = np.clip(h - cracks * 0.45, 0, 1)

    light = np.array([124, 96, 68], float)
    dark = np.array([54, 38, 26], float)
    rgb = dark + (light - dark) * h[..., None]
    rgb *= (0.85 + 0.3 * fbm(size, 24, 3, 23))[..., None]
    save(Image.fromarray(np.uint8(np.clip(rgb, 0, 255))), 'bark_color.jpg')
    save(to_normal(h, strength=3.5), 'bark_normal.jpg')
    rough = np.uint8(np.clip(190 + h * 50, 0, 255))
    save(Image.fromarray(np.stack([rough] * 3, -1)), 'bark_roughness.jpg')


def leaf_card(size=1024, count=190):
    """A cluster of individual leaves on transparent background, for foliage cards."""
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    for i in range(count):
        leaf_w = int(size * (0.055 + rng.random() * 0.05))
        leaf_h = int(leaf_w * (1.7 + rng.random() * 0.8))
        tone = rng.random()
        colour = (
            int(52 + tone * 70 + rng.normal(0, 8)),
            int(96 + tone * 92 + rng.normal(0, 10)),
            int(34 + tone * 46 + rng.normal(0, 6)),
        )
        leaf = Image.new('RGBA', (leaf_w, leaf_h), (0, 0, 0, 0))
        d = ImageDraw.Draw(leaf)
        d.polygon([
            (leaf_w * 0.5, 0), (leaf_w * 0.95, leaf_h * 0.3),
            (leaf_w * 0.72, leaf_h * 0.85), (leaf_w * 0.5, leaf_h),
            (leaf_w * 0.28, leaf_h * 0.85), (leaf_w * 0.05, leaf_h * 0.3),
        ], fill=colour + (255,))
        d.line([(leaf_w * 0.5, leaf_h * 0.05), (leaf_w * 0.5, leaf_h * 0.95)],
               fill=(max(colour[0] - 22, 0), max(colour[1] - 26, 0), max(colour[2] - 14, 0), 255),
               width=max(1, leaf_w // 22))
        leaf = leaf.rotate(rng.random() * 360, resample=Image.BICUBIC, expand=True)
        img.alpha_composite(leaf, (int(rng.random() * size) - leaf.width // 2,
                                   int(rng.random() * size) - leaf.height // 2))
    # wrap edges so the card tiles if reused
    img.alpha_composite(img.crop((0, 0, size, size)).transform(
        (size, size), Image.AFFINE, (1, 0, size // 2, 0, 1, size // 2)))
    save(img.filter(ImageFilter.SMOOTH), 'leaves.png')


def ground(size=1024):
    """Meadow ground: grass clumps, patches of dry earth, small pebbles."""
    grass = fbm(size, 32, 5, 31)
    clumps = fbm(size, 8, 4, 37)
    pebbles = np.clip(fbm(size, 128, 2, 41) - 0.62, 0, 1) * 3

    green_dark = np.array([46, 66, 30], float)
    green_light = np.array([104, 132, 58], float)
    earth = np.array([104, 86, 62], float)
    rgb = green_dark + (green_light - green_dark) * grass[..., None]
    dry = np.clip((clumps - 0.55) * 3.2, 0, 1)[..., None]
    rgb = rgb * (1 - dry) + earth * dry
    rgb = rgb * (1 - pebbles[..., None] * 0.6) + np.array([132, 128, 120]) * pebbles[..., None] * 0.6
    save(Image.fromarray(np.uint8(np.clip(rgb, 0, 255))), 'ground_color.jpg')
    save(to_normal(grass * 0.6 + pebbles * 0.8, strength=2.2), 'ground_normal.jpg')


def rock(size=1024):
    h = fbm(size, 6, 6, 53)
    strata = np.sin(np.mgrid[0:size, 0:size][0] / size * np.pi * 14 + h * 6) * 0.5 + 0.5
    h = np.clip(h * 0.75 + strata * 0.25, 0, 1)
    base = np.array([96, 92, 86], float)
    rgb = base * (0.55 + 0.75 * h)[..., None]
    save(Image.fromarray(np.uint8(np.clip(rgb, 0, 255))), 'rock_color.jpg')
    save(to_normal(h, strength=4.0), 'rock_normal.jpg')


if __name__ == '__main__':
    water_normals()
    bark()
    leaf_card()
    ground()
    rock()
