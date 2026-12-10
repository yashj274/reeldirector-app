"""Pro transitions for the export, drawn per pixel.

Mirrors frontend/src/editor/glTransitions.ts (the preview's WebGL shaders) line by line:
same coordinates (uv in [0, 1], origin top-left), same formulas, same glitch random
numbers. Images arrive as uint8 RGB frames already fitted to the reel's size.
"""
import math
from typing import Callable, Dict, List

import cv2
import numpy as np

GLITCH_BANDS = 20
STRIP_ROWS = 160
GLITCH_STEPS = 14
TYPES = ("zoom_blur", "whip_blur", "spin_blur", "cube", "flip", "light_leak", "film_burn", "flare",
         "rgb_split", "glitch", "vhs", "ripple", "swirl", "wave", "fisheye", "split", "feather", "clock", "diamond", "datamosh", "morph")


def seeded(seed: int) -> Callable[[], float]:
    """mulberry32, identical to the app's seeded()."""
    state = [seed & 0xFFFFFFFF]

    def imul(a: int, b: int) -> int:
        return (a * b) & 0xFFFFFFFF

    def next_value() -> float:
        state[0] = (state[0] + 0x6D2B79F5) & 0xFFFFFFFF
        t = state[0]
        t = imul(t ^ (t >> 15), t | 1)
        t ^= (t + imul(t ^ (t >> 7), t | 61)) & 0xFFFFFFFF
        return ((t ^ (t >> 14)) & 0xFFFFFFFF) / 4294967296
    return next_value


def glitch_bands(p: float) -> Dict[str, List[float]]:
    p = min(1.0, max(0.0, p))
    step = min(GLITCH_STEPS - 1, math.floor(p * GLITCH_STEPS))
    jumpy, order = seeded(1000 + step * 7919), seeded(42)
    bump = math.sin(math.pi * p)
    offsets, show = [], []
    for _ in range(GLITCH_BANDS):
        r1, r2 = jumpy(), jumpy()
        offsets.append((r2 - 0.5) * 0.32 * bump if r1 > 0.5 else 0.0)
        show.append(1.0 if order() < p else 0.0)
    return {"offsets": offsets, "showB": show}


def _ease(t):
    t = np.clip(t, 0.0, 1.0)
    return np.where(t < 0.5, 4 * t ** 3, 1 - np.power(-2 * t + 2, 3) / 2)


def _bump(t: float) -> float:
    return math.sin(math.pi * min(1.0, max(0.0, t)))


def _smoothstep(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3 - 2 * t)


class Sampler:
    """A(uv) / B(uv): read a frame at normalized coordinates, black outside.

    The frame stays 8-bit and is only turned into floats after sampling, which keeps
    memory low enough for a small server (a 720p float frame is 11 MB; 8-bit is 2.8 MB).
    """

    def __init__(self, image: np.ndarray):
        self.image = np.ascontiguousarray(image)
        self.height, self.width = image.shape[:2]

    def _maps(self, u, v):
        mapx = (np.asarray(u, np.float32) * self.width - 0.5).astype(np.float32)
        mapy = (np.asarray(v, np.float32) * self.height - 0.5).astype(np.float32)
        inside = (u >= 0) & (u <= 1) & (v >= 0) & (v <= 1)
        return mapx, mapy, inside

    def __call__(self, u, v):
        mapx, mapy, inside = self._maps(u, v)
        out = cv2.remap(self.image, mapx, mapy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0))
        out[~inside] = 0
        return out.astype(np.float32) * (1 / 255.0)

    def channel(self, u, v, index: int):
        """One colour channel only (for RGB split effects): a third of the memory."""
        mapx, mapy, inside = self._maps(u, v)
        out = cv2.remap(np.ascontiguousarray(self.image[..., index]), mapx, mapy, cv2.INTER_LINEAR,
                        borderMode=cv2.BORDER_CONSTANT, borderValue=0)
        out[~inside] = 0
        return out.astype(np.float32) * (1 / 255.0)


def _mirror(x):
    return 1 - np.abs(1 - np.mod(x, 2))


def _m(sample):
    """The same sampler with the picture mirrored past its edges (distortions never show black)."""
    return lambda u, v: sample(_mirror(u), _mirror(v))


def _mix(a, b, m):
    m = np.asarray(m, np.float32)
    if m.ndim:
        m = m[..., None]
    return a * (1 - m) + b * m


def _screen(base, light):
    return 1 - (1 - base) * (1 - np.clip(light, 0, 1))


def _split_rgb(sample, u, v, k):
    if hasattr(sample, "channel"):
        return np.stack([sample.channel(u + k, v, 0), sample.channel(u, v, 1), sample.channel(u - k, v, 2)], axis=-1)
    return np.stack([sample(u + k, v)[..., 0], sample(u, v)[..., 1], sample(u - k, v)[..., 2]], axis=-1)


def composite(kind: str, a_rgb: np.ndarray, b_rgb: np.ndarray, p: float) -> np.ndarray:
    """The output frame (uint8 RGB) at progress p."""
    if p <= 0:
        return a_rgb.copy()
    if p >= 1:
        return b_rgb.copy()
    height, width = a_rgb.shape[:2]
    small = kind in ("zoom_blur", "whip_blur", "spin_blur")  # blurry anyway: draw at half size, then scale up
    if small:
        a_img = cv2.resize(a_rgb, (width // 2, height // 2), interpolation=cv2.INTER_AREA)
        b_img = cv2.resize(b_rgb, (width // 2, height // 2), interpolation=cv2.INTER_AREA)
    else:
        a_img, b_img = a_rgb, b_rgb
    h, w = a_img.shape[:2]
    A, B = Sampler(a_img), Sampler(b_img)
    asp = width / height
    e = float(_ease(p))
    b = _bump(p)
    # Every effect is a per-pixel formula, so draw the frame in strips: peak memory is a
    # fraction of drawing it whole (a small server has 512 MB in all).
    out = np.empty((h, w, 3), np.uint8)
    xs = (np.arange(w, dtype=np.float32) + 0.5) / w
    for top in range(0, h, STRIP_ROWS):
        rows = np.arange(top, min(h, top + STRIP_ROWS), dtype=np.float32)
        u, v = np.meshgrid(xs, (rows + 0.5) / h)
        col = _draw(kind, A, B, u, v, p, e, b, asp, height)
        out[top:top + len(rows)] = np.clip(col * 255 + 0.5, 0, 255).astype(np.uint8)
    if small:
        out = cv2.resize(out, (width, height), interpolation=cv2.INTER_LINEAR)
    return out


def _draw(kind, A, B, u, v, p, e, b, asp, H):
    zeros = np.zeros(u.shape + (3,), np.float32)
    if kind == "zoom_blur":
        k, m = 0.3 * b, _smoothstep(0.35, 0.65, p)
        a_sum, b_sum = zeros.copy(), zeros.copy()
        for i in range(8):
            s = 1 - k * i / 8
            if m < 1:
                a_sum += A(0.5 + (u - 0.5) / (1 + 0.6 * e) * s, 0.5 + (v - 0.5) / (1 + 0.6 * e) * s)
            if m > 0:
                b_sum += B(0.5 + (u - 0.5) / (1.6 - 0.6 * e) * s, 0.5 + (v - 0.5) / (1.6 - 0.6 * e) * s)
        return _mix(a_sum / 8, b_sum / 8, m)
    if kind == "whip_blur":
        L, total = 0.22 * b, zeros.copy()
        for i in range(8):
            s = u + e + L * (i / 7 - 0.5)
            total += np.where((s < 1)[..., None], A(s, v), B(s - 1, v))
        return total / 8
    if kind == "spin_blur":
        k, z, m = 0.5 * b, 1 + 1.0 * b, _smoothstep(0.45, 0.55, p)
        qx, qy = (u - 0.5) * asp / z, (v - 0.5) / z
        a_sum, b_sum = zeros.copy(), zeros.copy()
        for i in range(8):
            d = k * i / 8
            for target, sample, theta in ((a_sum, A, -(e * math.pi - d)), (b_sum, B, -((e - 1) * math.pi - d))):
                if (sample is A and m >= 1) or (sample is B and m <= 0):
                    continue
                rx = qx * math.cos(theta) - qy * math.sin(theta)
                ry = qx * math.sin(theta) + qy * math.cos(theta)
                target += _m(sample)(0.5 + rx / asp, 0.5 + ry)
        return _mix(a_sum / 8, b_sum / 8, m)
    if kind == "cube":
        phi, z, d = e * math.pi / 2, 1 + 0.15 * b, 3.0
        dx, dy, dz = (u * 2 - 1) * z, (v * 2 - 1) * z, -d
        cz = 1 + d
        col, best = zeros.copy(), np.full(u.shape, 1e9, np.float32)
        for face, sample in ((0, A), (1, B)):
            al = -phi if face == 0 else math.pi / 2 - phi
            nx, nz = math.sin(al), math.cos(al)
            nd = nx * dx + nz * dz
            with np.errstate(divide="ignore", invalid="ignore"):
                t = (1 - nz * cz) / nd
            px, py, pz = t * dx, t * dy, cz + t * dz
            x = px * math.cos(al) - pz * math.sin(al)
            ok = (nd < 0) & (t > 0) & (t < best) & (np.abs(x) <= 1) & (np.abs(py) <= 1)
            if ok.any():
                shade = 0.6 + 0.4 * math.cos(al)
                drawn = sample(x * 0.5 + 0.5, py * 0.5 + 0.5) * shade
                col = np.where(ok[..., None], drawn, col)
                best = np.where(ok, t, best)
        return col
    if kind == "flip":
        th, z, d = e * math.pi, 1 + 0.25 * b, 3.0
        X, Y = (u * 2 - 1) * z, (v * 2 - 1) * z
        a = th if th < math.pi / 2 else th - math.pi
        den = d * math.cos(a) - X * math.sin(a)
        with np.errstate(divide="ignore", invalid="ignore"):
            x = X * d / den
            f = d / (d + x * math.sin(a))
            y = Y / f
        ok = (den > 0) & (np.abs(x) <= 1) & (np.abs(y) <= 1)
        sample = A if th < math.pi / 2 else B
        drawn = sample(np.nan_to_num(x) * 0.5 + 0.5, np.nan_to_num(y) * 0.5 + 0.5) * (0.65 + 0.35 * abs(math.cos(a)))
        return np.where(ok[..., None], drawn, zeros)
    if kind == "light_leak":
        base = _mix(A(u, v), B(u, v), _smoothstep(0.3, 0.7, p))
        gx, gy = (u - (-0.2 + 1.4 * e)) * asp, v - 0.35
        glow = b * (np.exp(-(gx * gx + gy * gy) / (2 * 0.35 * 0.35)) + 0.25)
        return _screen(base, np.stack([glow * 1.2, glow * 0.55 * 1.2, glow * 0.25 * 1.2], axis=-1))
    if kind == "film_burn":
        base = _mix(A(u, v), B(u, v), _smoothstep(0.45, 0.55, p))
        r = np.sqrt((u * asp) ** 2 + (v - 1) ** 2)
        R = 2.2 * b
        g = (b ** 0.7) * _smoothstep(R, R - 0.6, r)
        g2 = (g * g)[..., None]
        burn = np.array([1.0, 0.45, 0.1], np.float32) * (1 - g2) + g2
        return _screen(base, burn * g[..., None])
    if kind == "flare":
        base = _mix(A(u, v), B(u, v), _smoothstep(0.35, 0.65, p))
        fx = -0.1 + 1.2 * e
        sy, sx = (v - 0.45) / 0.01, (u - fx) * asp / 0.6
        hx, hy = (u - fx) * asp, v - 0.45
        light = (1.5 * np.exp(-sy * sy) * np.exp(-sx * sx) + np.exp(-(hx * hx + hy * hy) / (2 * 0.12 * 0.12))) * b
        return _screen(base, np.stack([light * 0.85, light * 0.9, light], axis=-1))
    if kind == "rgb_split":
        k, m = 0.05 * b, _smoothstep(0.45, 0.55, p)
        uz, vz = 0.5 + (u - 0.5) / (1 + 0.06 * b), 0.5 + (v - 0.5) / (1 + 0.06 * b)
        a = _split_rgb(A, uz, vz, k) if m < 1 else zeros
        c = _split_rgb(B, uz, vz, k) if m > 0 else zeros
        return _mix(a, c, m)
    if kind == "glitch":
        bands = glitch_bands(p)
        band = np.floor(np.clip(v, 0, 0.9999) * GLITCH_BANDS).astype(np.int32)
        off = np.array(bands["offsets"], np.float32)[band]
        show = np.array(bands["showB"], np.float32)[band]
        k = 0.02 * b
        uu = u + off
        return np.where((show > 0.5)[..., None], _split_rgb(B, uu, v, k), _split_rgb(A, uu, v, k))
    if kind == "vhs":
        m = _smoothstep(0.45, 0.55, p)
        bar = p * 2 - math.floor(p * 2)
        in_bar = ((v >= bar) & (v <= bar + 0.08)).astype(np.float32)
        jx = 0.012 * b * np.sin(v * 180 + p * 40) + 0.05 * b * in_bar
        k = 0.006 * b
        col = _mix(_split_rgb(A, u + jx, v, k), _split_rgb(B, u + jx, v, k), m)
        return col * (1 - 0.18 * b * (0.5 + 0.5 * np.sin(v * H * math.pi)))[..., None]
    if kind in ("ripple", "swirl", "fisheye"):
        qx, qy = (u - 0.5) * asp, v - 0.5
        if kind == "swirl":
            qx, qy = qx / (1 + 0.5 * b), qy / (1 + 0.5 * b)
        d = np.sqrt(qx * qx + qy * qy)
        if kind == "ripple":
            dd = np.maximum(d, 1e-4)
            wave = np.sin(dd * 45 - p * 30) * 0.03 * b * (1 - 0.5 * _smoothstep(0.0, 0.9, dd))
            z = 1 + 0.12 * b
            uu, vv = 0.5 + (qx / z + qx / dd * wave) / asp, 0.5 + (qy / z + qy / dd * wave)
            m = _smoothstep(0.3, 0.7, p)
        elif kind == "swirl":
            R = 0.9
            ang = np.where(d < R, 3.0 * b * (1 - d / R) ** 2, 0.0)
            uu = 0.5 + (qx * np.cos(ang) - qy * np.sin(ang)) / asp
            vv = 0.5 + (qx * np.sin(ang) + qy * np.cos(ang))
            m = _smoothstep(0.4, 0.6, p)
        else:
            dm = np.minimum(d, 1.0)
            factor = 1 / (1 + 1.2 * b * 0.5 * (1 - dm * dm))
            uu, vv = 0.5 + qx * factor / asp, 0.5 + qy * factor
            m = _smoothstep(0.4, 0.6, p)
        return _mix(_m(A)(uu, vv), _m(B)(uu, vv), m)
    if kind == "wave":
        uu = u + np.sin(v * 14 + p * 10) * 0.06 * b
        vv = v + np.sin(u * 10 + p * 7) * 0.02 * b
        return _mix(_m(A)(uu, vv), _m(B)(uu, vv), _smoothstep(0.35, 0.65, p))
    if kind == "split":
        i = np.floor(np.clip(u, 0, 0.9999) * 3)
        t = _ease(np.clip((p - i * 0.12) / 0.76, 0, 1))
        down = np.mod(i, 2) < 0.5
        from_b_down = B(u, v + 1 - t)
        from_b_up = B(u, v - (1 - t))
        a = A(u, v)
        col = np.where((down & (v < t))[..., None], from_b_down, a)
        return np.where((~down & (v > 1 - t))[..., None], from_b_up, col)
    if kind == "feather":
        edge = -0.15 + 1.3 * e
        return _mix(A(u, v), B(u, v), 1 - _smoothstep(edge - 0.12, edge + 0.12, (u + v) / 2))
    if kind == "clock":
        ang = np.arctan2(u - 0.5, -(v - 0.5) / asp)
        ang = np.where(ang < 0, ang + 2 * math.pi, ang)
        edge = e * 1.04 - 0.02
        return _mix(A(u, v), B(u, v), 1 - _smoothstep(edge - 0.01, edge + 0.01, ang / (2 * math.pi)))
    if kind == "diamond":
        dd = (np.abs(u - 0.5) * asp + np.abs(v - 0.5)) / (0.5 * asp + 0.5)
        r = e * 1.05
        return _mix(A(u, v), B(u, v), 1 - _smoothstep(r - 0.02, r + 0.02, dd))
    if kind == "datamosh":
        cx, cy = np.floor(u * asp * 24), np.floor(v * 24)
        h1 = np.mod(cx * 0.6180339887 + cy * 0.7548776662, 1.0)
        h2 = np.mod(cx * 0.5698402910 + cy * 0.3247179572, 1.0)
        ou, ov = (h2 - 0.5) * 0.12 * b, (h1 - 0.5) * 0.12 * b
        show_b = p > 0.25 + 0.5 * h1
        return np.where(show_b[..., None], _m(B)(u + ou, v + ov), _m(A)(u + ou, v + ov))
    if kind == "morph":
        ua, va = 0.5 + (u - 0.5) / (1 + 0.08 * e), 0.5 + (v - 0.5) / (1 + 0.08 * e)
        ub, vb = 0.5 + (u - 0.5) / (0.94 + 0.06 * e), 0.5 + (v - 0.5) / (0.94 + 0.06 * e)
        a = _m(A)(ua, va)
        key = 0.15 + 0.7 * (1 - a @ np.array([0.2126, 0.7152, 0.0722], np.float32))
        return _mix(a, _m(B)(ub, vb), _smoothstep(key - 0.15, key + 0.15, e))
    return _mix(A(u, v), B(u, v), e)
