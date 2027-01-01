"""Build the surface maps in public/textures/surfaces.

Every map is a seamless 2:1 equirectangular image, which is what a sphere's UVs
expect. A photograph of a star or planet cannot be used here: wrapping it round
a sphere stretches its black background across most of the surface.

Needs numpy and Pillow. Run from the project root:
    python3 scripts/generate_surface_textures.py
"""
from pathlib import Path

import numpy as np
from PIL import Image

W, H = 1024, 512
ROOT = Path(__file__).resolve().parent.parent / "public" / "textures"
OUT = ROOT / "surfaces"

lon = (np.arange(W) + 0.5) / W * 2 * np.pi
lat = np.pi / 2 - (np.arange(H) + 0.5) / H * np.pi
LON, LAT = np.meshgrid(lon, lat)
# Noise is sampled in 3D on the sphere, so there is no seam and no pole pinch.
P = np.stack([np.cos(LAT) * np.cos(LON), np.sin(LAT), np.cos(LAT) * np.sin(LON)], -1)


def perlin(p, seed):
    rng = np.random.default_rng(seed)
    perm = np.tile(rng.permutation(256), 3)
    grad = rng.normal(size=(256, 3))
    grad /= np.linalg.norm(grad, axis=1, keepdims=True)
    cell = np.floor(p).astype(int)
    f = p - cell
    cell &= 255
    u = f * f * f * (f * (f * 6 - 15) + 10)
    total = np.zeros(p.shape[:-1])
    for corner in np.ndindex(2, 2, 2):
        c = np.array(corner)
        h = perm[perm[perm[cell[..., 0] + c[0]] + cell[..., 1] + c[1]] + cell[..., 2] + c[2]]
        weight = np.prod(np.where(c == 1, u, 1 - u), axis=-1)
        total += weight * np.sum(grad[h] * (f - c), axis=-1)
    return total * 1.6


def fbm(p, freq, octaves, seed, ridged=False):
    total, amp, norm = 0, 1, 0
    for i in range(octaves):
        n = perlin(p * freq * 2**i + 17.3 * i, seed + i)
        total = total + amp * (1 - 2 * np.abs(n) if ridged else n)
        norm += amp
        amp *= 0.5
    return total / norm


def warp(p, freq, amount, seed):
    return p + amount * np.stack([fbm(p, freq, 3, seed + 50 * i) for i in range(3)], -1)


def unit(x, low=1, high=99):
    """Stretch to 0..1 between two percentiles."""
    a, b = np.percentile(x, [low, high])
    return np.clip((x - a) / (b - a), 0, 1)


def ramp(x, *stops):
    at = [s[0] for s in stops]
    colors = np.array([[int(s[1][i : i + 2], 16) for i in (1, 3, 5)] for s in stops], float)
    return np.stack([np.interp(x, at, colors[:, i]) for i in range(3)], -1)


def mix(a, b, t):
    return a * (1 - t[..., None]) + np.asarray(b, float) * t[..., None]


def save(name, rgb):
    Image.fromarray(np.clip(rgb, 0, 255).astype(np.uint8)).save(OUT / f"{name}.jpg", quality=88)
    print(name)


def grey(x):
    return np.repeat((x * 255)[..., None], 3, -1)


def star():
    # Neutral copy of the Sun map, so each star can be tinted its own color.
    sun = np.asarray(Image.open(ROOT / "sun.jpg").convert("L").resize((W, H), Image.LANCZOS), float)
    return grey(0.66 + 0.34 * unit(sun))


def red_giant():
    # A few huge convection cells, unlike the Sun's fine granulation.
    q = warp(P, 2.2, 0.35, 11)
    cells = unit(0.65 * fbm(q, 2.6, 5, 21) + 0.35 * fbm(q, 5, 4, 31, ridged=True))
    return ramp(cells, (0, "#8f1f0a"), (0.35, "#cf3d12"), (0.7, "#f4742a"), (1, "#ffc06a"))


def red_supergiant():
    q = warp(P, 1.3, 0.55, 41)
    cells = unit(0.75 * fbm(q, 1.5, 6, 51) + 0.25 * fbm(q, 6, 4, 61, ridged=True))
    return ramp(cells, (0, "#5f0d06"), (0.4, "#b02a0d"), (0.75, "#ea5a1c"), (1, "#ffb765"))


def white_dwarf():
    return grey(0.84 + 0.16 * unit(fbm(warp(P, 3, 0.2, 71), 4, 5, 81)))


def neutron_star():
    caps = np.exp(-(((np.pi / 2 - np.abs(LAT)) / 0.38) ** 2))
    return grey(np.clip(0.7 + 0.12 * unit(fbm(P, 7, 5, 91)) + 0.3 * caps, 0, 1))


def magnetar():
    cracks = unit(fbm(warp(P, 3, 0.25, 101), 3.5, 4, 111, ridged=True)) ** 3
    return grey(0.55 + 0.45 * cracks)


def banded(seed, turbulence, bands):
    q = warp(P, 3, turbulence, seed)
    return unit(perlin(np.stack([q[..., 1] * bands] * 3, -1) * [1, 0.37, 0.71], seed + 5)
                + 0.35 * fbm(P * [1, 6, 1], 4, 5, seed + 9))


def brown_dwarf():
    b = banded(121, 0.10, 7)
    return ramp(b, (0, "#3a0f12"), (0.4, "#742a1f"), (0.75, "#b0522c"), (1, "#e39a55"))


def planet():
    # A temperate world that is clearly not Earth.
    height = fbm(warp(P, 1.6, 0.35, 131), 1.7, 7, 141)
    sea = np.percentile(height, 58)
    land = np.clip((height - sea) / (height.max() - sea), 0, 1)
    depth = np.clip((sea - height) / (sea - height.min()), 0, 1)
    ocean = ramp(depth, (0, "#3f8f9b"), (0.12, "#1f6079"), (1, "#0d2c4a"))
    ground = ramp(land, (0, "#8b8a58"), (0.15, "#66733f"), (0.45, "#8f7147"), (0.75, "#a5937c"), (1, "#e6e2da"))
    rgb = np.where((height > sea)[..., None], ground, ocean)
    ice = np.clip((np.abs(LAT) + 0.16 * fbm(P, 4, 5, 151) - 1.18) / 0.07, 0, 1)
    rgb = mix(rgb, [236, 242, 246], ice)
    clouds = np.clip((fbm(warp(P * [1, 1.7, 1], 2, 0.5, 161), 2.6, 6, 171) - 0.06) / 0.3, 0, 1)
    return mix(rgb, [245, 248, 250], 0.85 * clouds)


def comet():
    rough = unit(0.6 * fbm(P, 3, 7, 181) + 0.4 * fbm(P, 7, 5, 191, ridged=True))
    rgb = ramp(rough, (0, "#2b2622"), (0.5, "#5d554d"), (1, "#a79f95"))
    frost = np.clip((fbm(P, 4, 6, 201) - 0.18) / 0.12, 0, 1)
    return mix(rgb, [214, 228, 234], 0.8 * frost)


def molten():
    cracks = unit(fbm(warp(P, 2, 0.3, 211), 2.4, 6, 221, ridged=True), 20, 99.5) ** 2.2
    return ramp(cracks, (0, "#241a18"), (0.3, "#4a2219"), (0.55, "#b23a12"), (0.8, "#f5832a"), (1, "#ffdd8a"))


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for build in (star, red_giant, red_supergiant, white_dwarf, neutron_star,
                  magnetar, brown_dwarf, planet, comet, molten):
        save(build.__name__.replace("_", "-"), build())
