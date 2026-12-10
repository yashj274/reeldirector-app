"""Apply the web preview's CSS filter operations in RGB when exporting."""
import math
from pathlib import Path
import re

# These values mirror FILTERS in the editor; a regression test checks them together.
CSS_FILTERS = {
    'warm': 'sepia(0.16) saturate(1.12)',
    'cool': 'hue-rotate(9deg) saturate(1.06)',
    'mono': 'grayscale(1) contrast(1.04)',
    'vivid': 'saturate(1.22) contrast(1.08)',
    'vintage': 'sepia(0.24) saturate(0.8) contrast(0.92)',
    'soft': 'saturate(0.92) contrast(0.92)',
    'film': 'sepia(0.12) saturate(0.88) contrast(0.96)',
    'saudade': 'brightness(1.02) contrast(0.9) saturate(0.82) sepia(0.14)',
    'cafune': 'brightness(1.03) contrast(0.94) saturate(0.9) sepia(0.2)',
    'borogodo': 'contrast(1.06) saturate(1.15) sepia(0.1) hue-rotate(356deg)',
    'simple': 'brightness(1.02) contrast(1.03) saturate(1.04)',
    'boost': 'brightness(1.02) contrast(1.12) saturate(1.25)',
    'oslo': 'brightness(1.04) contrast(0.95) saturate(0.82) hue-rotate(8deg)',
    'paris': 'brightness(1.05) contrast(0.94) saturate(0.95) sepia(0.1) hue-rotate(354deg)',
    'jakarta': 'contrast(1.05) saturate(1.12) sepia(0.18) hue-rotate(356deg)',
    'toasty': 'contrast(1.04) saturate(1.05) sepia(0.3) hue-rotate(354deg)',
    'subtle': 'brightness(1.01) contrast(0.98) saturate(0.96) sepia(0.04)',
    'light': 'brightness(1.1) contrast(0.92) saturate(0.96)',
    'fresh': 'brightness(1.05) contrast(1.02) saturate(1.12) hue-rotate(6deg)',
    'lively': 'brightness(1.03) contrast(1.08) saturate(1.3) sepia(0.04)',
    'crisp': 'brightness(1.02) contrast(1.15) saturate(1.06)',
    'fade': 'brightness(1.06) contrast(0.82) saturate(0.85) sepia(0.05)',
    'new_york': 'brightness(0.98) contrast(1.1) saturate(0.8) sepia(0.05) hue-rotate(4deg)',
    'cinematic_teal': 'brightness(0.97) contrast(1.12) saturate(0.9) sepia(0.06) hue-rotate(10deg)',
    'shade': 'brightness(0.9) contrast(1.06) saturate(0.92)',
    'summer': 'brightness(1.06) contrast(1.02) saturate(1.15) sepia(0.18) hue-rotate(356deg)',
    'latte': 'brightness(1.04) contrast(0.9) saturate(0.8) sepia(0.28)',
    'spring': 'brightness(1.06) contrast(0.98) saturate(1.1) sepia(0.05) hue-rotate(10deg)',
    'antique': 'contrast(0.9) saturate(0.7) sepia(0.4)',
    'wash': 'brightness(1.08) contrast(0.8) saturate(0.75) sepia(0.08)',
    'euphoria': 'brightness(1.02) contrast(1.05) saturate(1.25) hue-rotate(348deg)',
    'autumn': 'brightness(0.98) contrast(1.05) saturate(1.08) sepia(0.32) hue-rotate(350deg)',
    'disposable': 'brightness(1.04) contrast(1.1) saturate(1.08) sepia(0.16) hue-rotate(352deg)',
    'lounge': 'brightness(0.96) contrast(0.96) saturate(0.9) sepia(0.2) hue-rotate(356deg)',
    'simple_cool': 'brightness(1.02) contrast(1.02) hue-rotate(12deg)',
    'fade_cool': 'brightness(1.06) contrast(0.84) saturate(0.82) hue-rotate(14deg)',
    'boost_cool': 'brightness(1.02) contrast(1.12) saturate(1.2) hue-rotate(14deg)',
    'frosty': 'brightness(1.1) contrast(0.9) saturate(0.7) hue-rotate(18deg)',
    'indigo': 'brightness(0.96) contrast(1.05) saturate(1.1) hue-rotate(28deg)',
    'stargirl': 'brightness(1.04) saturate(1.2) hue-rotate(40deg)',
    'denim': 'brightness(0.98) contrast(1.02) saturate(0.85) hue-rotate(20deg)',
    'simple_warm': 'brightness(1.02) contrast(1.02) saturate(1.04) sepia(0.14)',
    'boost_warm': 'brightness(1.02) contrast(1.12) saturate(1.2) sepia(0.18)',
    'fade_warm': 'brightness(1.06) contrast(0.84) saturate(0.85) sepia(0.2)',
    'los_angeles': 'brightness(1.05) contrast(1.04) saturate(1.12) sepia(0.22) hue-rotate(354deg)',
    'abu_dhabi': 'brightness(1.03) contrast(1.02) saturate(0.95) sepia(0.3) hue-rotate(358deg)',
    'vintage_warm': 'contrast(0.9) saturate(0.85) sepia(0.38) hue-rotate(354deg)',
    'butter': 'brightness(1.06) contrast(0.94) sepia(0.26) hue-rotate(350deg)',
    'lemon': 'brightness(1.05) saturate(1.12) sepia(0.12) hue-rotate(346deg)',
    'amber': 'contrast(1.06) saturate(1.1) sepia(0.42) hue-rotate(350deg)',
    'soft_light': 'brightness(1.12) contrast(0.86) saturate(0.9) sepia(0.04)',
    'buenos_aires': 'brightness(1.02) contrast(1.04) saturate(0.9) sepia(0.14) hue-rotate(6deg)',
    'cairo': 'brightness(1.02) contrast(1.06) saturate(1.02) sepia(0.34) hue-rotate(356deg)',
    'jaipur': 'brightness(1.02) contrast(1.08) saturate(1.2) sepia(0.24) hue-rotate(348deg)',
    'melbourne': 'brightness(1.04) contrast(0.96) saturate(0.9) hue-rotate(10deg)',
    'lagos': 'contrast(1.1) saturate(1.18) sepia(0.12) hue-rotate(354deg)',
    'overexposed': 'brightness(1.22) contrast(0.88) saturate(0.9)',
    'glow': 'brightness(1.1) contrast(0.9) saturate(1.08) sepia(0.1) hue-rotate(356deg)',
    'midnight': 'brightness(0.85) contrast(1.12) saturate(0.85) hue-rotate(16deg)',
    'dusk': 'brightness(0.92) contrast(1.02) saturate(0.95) sepia(0.18) hue-rotate(14deg)',
    'honey': 'brightness(1.03) contrast(1.02) saturate(1.05) sepia(0.36) hue-rotate(352deg)',
    'blush': 'brightness(1.05) contrast(0.96) sepia(0.1) hue-rotate(342deg)',
    'sunset': 'contrast(1.06) saturate(1.15) sepia(0.3) hue-rotate(344deg)',
    'dandelion': 'brightness(1.06) contrast(0.98) saturate(1.1) sepia(0.2) hue-rotate(342deg)',
    'blue_hour': 'brightness(0.95) contrast(1.04) saturate(0.95) hue-rotate(24deg)',
    'noir': 'brightness(0.95) contrast(1.25) grayscale(1)',
    'silver': 'brightness(1.06) contrast(0.9) grayscale(1)',
    'cinematic': 'contrast(1.08) saturate(0.9)',
    'luxury': 'contrast(1.08) saturate(0.94)',
    'editorial': 'contrast(1.06) saturate(0.86)',
    'action': 'contrast(1.12) saturate(1.12)',
    'fast_pace': 'contrast(1.08) saturate(1.12)',
    'minimal': 'saturate(0.85)',
}


def brightness(value):
    expression = f"clip(val*{value:.5f},0,255)"
    return 'lutrgb=' + ':'.join(f"{channel}='{expression}'" for channel in 'rgb')


def ffmpeg_filter(css):
    operations = ['format=rgb24']
    identity = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
    for name, value in re.findall(r'([a-z-]+)\(([0-9.]+)(?:deg)?\)', css):
        amount = float(value)
        if name == 'brightness':
            operations.append(brightness(amount))
            continue
        if name == 'contrast':
            expression = f"clip((val-127.5)*{amount:.5f}+127.5,0,255)"
            operations.append('lutrgb=' + ':'.join(f"{channel}='{expression}'" for channel in 'rgb'))
            continue
        if name in {'sepia', 'grayscale'}:
            target = ([[.393, .769, .189], [.349, .686, .168], [.272, .534, .131]] if name == 'sepia'
                      else [[.2126, .7152, .0722]] * 3)
            matrix = [[identity[i][j] * (1-amount) + target[i][j] * amount for j in range(3)] for i in range(3)]
        elif name == 'saturate':
            luma = [.213, .715, .072]
            matrix = [[luma[j]*(1-amount) + identity[i][j]*amount for j in range(3)] for i in range(3)]
        elif name == 'hue-rotate':
            c, s = math.cos(math.radians(amount)), math.sin(math.radians(amount))
            matrix = [[.213+.787*c-.213*s, .715-.715*c-.715*s, .072-.072*c+.928*s],
                      [.213-.213*c+.143*s, .715+.285*c+.140*s, .072-.072*c-.283*s],
                      [.213-.213*c-.787*s, .715-.715*c+.715*s, .072+.928*c+.072*s]]
        else:
            raise ValueError(f'Unsupported preview filter: {name}')
        operations.append('colorchannelmixer=' + ':'.join(
            f'{a}{b}={matrix[i][j]:.5f}' for i,a in enumerate('rgb') for j,b in enumerate('rgb')
        ))
    return ','.join(operations)


FILTERS = {name: ffmpeg_filter(css) for name, css in CSS_FILTERS.items()}
FILTERS['original'] = ''


# The value of each operation that leaves the picture unchanged (frontend looks.ts NEUTRAL).
NEUTRAL = {'saturate': 1.0, 'contrast': 1.0, 'brightness': 1.0, 'sepia': 0.0, 'grayscale': 0.0, 'hue-rotate': 0.0}


def scaled_css(css, intensity):
    """A CSS filter at `intensity` (0-1), exactly as frontend `scaleCss` computes it."""
    k = max(0.0, min(1.0, float(intensity)))
    if k >= 1:
        return css

    def scale(match):
        name, value, unit = match.group(1), float(match.group(2)), match.group(3) or ''
        neutral = NEUTRAL.get(name, 0.0)
        scaled = round(neutral + (value - neutral) * k, 4)
        return f'{name}({scaled:g}{unit})'
    return re.sub(r'([a-z-]+)\(([0-9.]+)(deg)?\)', scale, css)


def filter_for(name, intensity=1.0):
    """FFmpeg filter for a preset at an intensity, or '' for none."""
    css = CSS_FILTERS.get(name or '')
    if not css or float(intensity) <= 0:
        return ''
    return FILTERS[name] if float(intensity) >= 1 else ffmpeg_filter(scaled_css(css, intensity))


# ---------------- Adjust (per clip; the app's editor/looks.ts adjustCss is the twin) ----------------
ADJUST_KEYS = ('contrast', 'saturation', 'warmth', 'fade')


def _num(value):
    text = f"{value:.3f}".rstrip('0').rstrip('.')
    return text if text not in ('', '-0') else '0'


def adjust_css(adjust):
    """CSS filter ops for the Adjust sliders (-100…100; fade 0…100), '' when neutral."""
    if not isinstance(adjust, dict):
        return ''
    def value(key, low=-100):
        try:
            number = float(adjust.get(key) or 0)
        except (TypeError, ValueError):
            return 0.0
        return max(low, min(100, number)) / 100 if number == number else 0.0
    contrast, saturation, warmth, fade = value('contrast'), value('saturation'), value('warmth'), value('fade', 0)
    ops = []
    if contrast:
        ops.append(f"contrast({_num(1 + contrast * 0.5)})")
    if saturation:
        ops.append(f"saturate({_num(1 + saturation)})")
    if warmth > 0:
        ops.append(f"sepia({_num(warmth * 0.35)})")
    elif warmth < 0:
        ops.append(f"hue-rotate({_num(-warmth * 14)}deg)")
    if fade:
        ops.append(f"contrast({_num(1 - fade * 0.35)}) brightness({_num(1 + fade * 0.08)})")
    return ' '.join(ops)


def adjust_filter(adjust):
    css = adjust_css(adjust)
    return ffmpeg_filter(css) if css else ''


# ---------------- Adjust drawn per pixel: tint, highlights, shadows, vignette, sharpen ----------------
# Twins of grade() / style_none in frontend/src/editor/glTransitions.ts (values from looks.ts gradeValues).
GRADE_KEYS = ('tint', 'highlights', 'shadows', 'vignette', 'sharpen')
ADJUST_KEYS = ADJUST_KEYS + GRADE_KEYS


def grade_values(adjust):
    if not isinstance(adjust, dict):
        return [0.0] * 5
    out = []
    for key in GRADE_KEYS:
        try:
            number = float(adjust.get(key) or 0)
        except (TypeError, ValueError):
            number = 0.0
        low = 0 if key in ('vignette', 'sharpen') else -100
        out.append(max(low, min(100, number)) / 100 if number == number else 0.0)
    return out


def vignette_mask(width, height, amount):
    """uint8 mask (255 = untouched), the shader's 1 - v * smoothstep(0.35, 1, d) at pixel centres."""
    import numpy as np
    asp = width / height
    ys, xs = np.mgrid[0:height, 0:width]
    u = ((xs + 0.5) / width - 0.5) * asp
    v = (ys + 0.5) / height - 0.5
    d = np.sqrt(u * u + v * v) / math.hypot(asp * 0.5, 0.5)
    t = np.clip((d - 0.35) / 0.65, 0, 1)
    smooth = t * t * (3 - 2 * t)
    return np.round(255 * (1 - amount * smooth)).astype(np.uint8)


def grade_filter(adjust, width, height, mask_path):
    """Filtergraph text (one input, one output) for the GPU-drawn Adjust sliders, or ''."""
    tint, highlights, shadows, vignette, sharpen = grade_values(adjust)
    hsl = hsl_values(adjust.get('hsl') if isinstance(adjust, dict) else None)
    wheels = wheel_values(adjust.get('wheels') if isinstance(adjust, dict) else None)
    curves = curve_values(adjust.get('curves') if isinstance(adjust, dict) else None)
    parts = []
    if sharpen > 0:
        # Before the colour work, as the preview sharpens the clip it samples.
        parts.append(f"unsharp=lx=3:ly=3:la={sharpen * 1.5:.4f}:cx=3:cy=3:ca={sharpen * 1.5:.4f}")
    if hsl or wheels or curves:  # first in grade(), like the shader: HSL, colour wheels, curves
        parts += ['format=rgb24', colour_lut(hsl, wheels, Path(mask_path).with_suffix('.colour.cube'), curves=curves)]
    if tint:
        parts += ['format=rgb24', f"colorchannelmixer=rr={1 + 0.08 * tint:.5f}:gg={1 - 0.12 * tint:.5f}:bb={1 + 0.08 * tint:.5f}"]
    if highlights or shadows:
        x = 'val/255'
        curve = f"clip(255*({x}+{shadows * 0.35:.5f}*{x}*(1-{x})*(1-{x})+{highlights * 0.35:.5f}*{x}*{x}*(1-{x})),0,255)"
        parts += ['format=rgb24', 'lutrgb=' + ':'.join(f"{c}='{curve}'" for c in 'rgb')]
    chain = ','.join(parts)
    if vignette > 0:
        import cv2
        cv2.imwrite(str(mask_path), vignette_mask(width, height, vignette))
        path = str(mask_path).replace('\\', '/').replace(':', '\\:').replace("'", "\\'")
        chain = (chain + ',' if chain else '') + (
            f"format=rgb24[gm];movie='{path}',format=rgb24[gv];[gm][gv]blend=all_mode=multiply")
    return chain


# ---------------- Adjust → HSL (per-colour hue / saturation / lightness) ----------------
# Twin of hslAdjust() in glTransitions.ts, baked into a 3D LUT for FFmpeg's lut3d.
HSL_COLORS = ('red', 'orange', 'yellow', 'green', 'aqua', 'blue', 'purple', 'magenta')
HSL_CENTRES = (0, 30, 60, 120, 180, 225, 270, 315)


def hsl_values(hsl):
    """24 numbers (-1 – 1) in the shader's order, or None when nothing changes."""
    if not isinstance(hsl, dict):
        return None
    out = []
    for color in HSL_COLORS:
        entry = hsl.get(color) if isinstance(hsl.get(color), (list, tuple)) else [0, 0, 0]
        for k in range(3):
            try:
                n = float(entry[k]) if k < len(entry) else 0.0
            except (TypeError, ValueError):
                n = 0.0
            out.append(max(-100.0, min(100.0, n)) / 100 if n == n else 0.0)
    return out if any(out) else None


def hsl_apply(rgb, values):
    """rgb: float array (..., 3) in 0-1. The shader's maths, vectorised."""
    import numpy as np
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    mx, mn = np.maximum(r, np.maximum(g, b)), np.minimum(r, np.minimum(g, b))
    l = (mx + mn) / 2
    d = mx - mn
    grey = d < 1e-5
    safe = np.where(grey, 1, d)
    s = np.where(l > 0.5, d / np.where(grey, 1, 2 - mx - mn), d / np.where(grey, 1, mx + mn))
    h = np.where(mx == r, (g - b) / safe + np.where(g < b, 6, 0), np.where(mx == g, (b - r) / safe + 2, (r - g) / safe + 4)) / 6
    h, s = np.where(grey, 0, h), np.where(grey, 0, s)
    dh = np.zeros_like(h); ds = np.zeros_like(h); dl = np.zeros_like(h)
    for i, centre in enumerate(HSL_CENTRES):
        dist = np.abs(np.mod(h * 360 - centre + 540, 360) - 180)
        w = np.clip(1 - dist / 45, 0, 1)
        dh += w * values[i * 3]; ds += w * values[i * 3 + 1]; dl += w * values[i * 3 + 2]
    h2 = np.mod(h + dh * 30 / 360, 1)
    s2 = np.clip(s * (1 + ds), 0, 1)
    l2 = np.clip(l + dl * 0.25 * s, 0, 1)
    q = np.where(l2 < 0.5, l2 * (1 + s2), l2 + s2 - l2 * s2)
    p = 2 * l2 - q

    def channel(t):
        t = np.mod(t, 1)
        return np.where(t < 1 / 6, p + (q - p) * 6 * t, np.where(t < 0.5, q, np.where(t < 2 / 3, p + (q - p) * (2 / 3 - t) * 6, p)))
    out = np.stack([channel(h2 + 1 / 3), channel(h2), channel(h2 - 1 / 3)], axis=-1)
    out = np.where((s2 < 1e-5)[..., None], l2[..., None], out)
    return np.where(grey[..., None], rgb, out)  # greys are untouched (as the shader: sat 0 → no change)


WHEEL_NAMES = ('shadows', 'midtones', 'highlights')


def wheel_values(wheels):
    """[hue 0-1, amount 0-1] × 3, or None. Twin of wheelValues() in looks.ts."""
    if not isinstance(wheels, dict):
        return None
    out = []
    for name in WHEEL_NAMES:
        entry = wheels.get(name) if isinstance(wheels.get(name), (list, tuple)) else [0, 0]
        try:
            hue, amount = float(entry[0]), float(entry[1])
        except (TypeError, ValueError, IndexError):
            hue, amount = 0.0, 0.0
        out += [(hue % 360) / 360 if hue == hue else 0.0, max(0.0, min(100.0, amount)) / 100 if amount == amount else 0.0]
    return out if any(out[1::2]) else None


def wheels_apply(rgb, values):
    """Twin of wheels() in glTransitions.ts."""
    import numpy as np
    l = rgb @ np.array([0.2126, 0.7152, 0.0722])
    weights = [(1 - l) ** 2, 1 - (2 * l - 1) ** 2, l ** 2]
    out = rgb.copy()
    for i in range(3):
        hue, amount = values[i * 2], values[i * 2 + 1]
        if not amount:
            continue
        h6 = hue * 6
        rgb_hue = np.clip(np.array([abs(h6 - 3) - 1, 2 - abs(h6 - 2), 2 - abs(h6 - 4)]), 0, 1)  # hsl(h, 1, 0.5)
        offset = rgb_hue - rgb_hue.mean()
        out = out + 0.3 * (weights[i] * amount)[..., None] * offset
    return np.clip(out, 0, 1)


CURVE_CHANNELS = ('rgb', 'red', 'green', 'blue')


def curve_values(curves):
    """12 offsets (-0.25 – 0.25) in the shader's order, or None. Twin of curveValues() in looks.ts."""
    if not isinstance(curves, dict):
        return None
    out = []
    for name in CURVE_CHANNELS:
        entry = curves.get(name) if isinstance(curves.get(name), (list, tuple)) else [0, 0, 0]
        for k in range(3):
            try:
                n = float(entry[k]) if k < len(entry) else 0.0
            except (TypeError, ValueError):
                n = 0.0
            out.append(max(-100.0, min(100.0, n)) / 100 * 0.25 if n == n else 0.0)
    return out if any(out) else None


def curve_at(x, d0, d1, d2):
    """Twin of curveAt() in glTransitions.ts (vectorised): Catmull-Rom through 5 points."""
    import numpy as np
    y = [0.0, 0.25 + d0, 0.5 + d1, 0.75 + d2, 1.0]
    m = [y[1] - y[0]] + [(y[k + 1] - y[k - 1]) / 2 for k in (1, 2, 3)] + [y[4] - y[3]]
    s = np.clip(x, 0, 1) * 4
    i = np.minimum(np.floor(s), 3).astype(int)
    t = s - i
    ya, yb = np.take(y, i), np.take(y, i + 1)
    ma, mb = np.take(m, i), np.take(m, i + 1)
    t2, t3 = t * t, t * t * t
    return np.clip((2 * t3 - 3 * t2 + 1) * ya + (t3 - 2 * t2 + t) * ma + (-2 * t3 + 3 * t2) * yb + (t3 - t2) * mb, 0, 1)


def curves_apply(rgb, values):
    """Twin of curves() in glTransitions.ts: the RGB curve on every channel, then each channel's own."""
    import numpy as np
    out = np.stack([curve_at(rgb[..., k], *values[0:3]) for k in range(3)], axis=-1)
    return np.stack([curve_at(out[..., k], *values[3 + 3 * k:6 + 3 * k]) for k in range(3)], axis=-1)


def colour_lut(hsl, wheels, path, size=33, curves=None):
    """Write a .cube 3D LUT for HSL, colour wheels, then curves (any may be None); returns lut3d text."""
    import numpy as np
    steps = np.linspace(0, 1, size)
    b, g, r = np.meshgrid(steps, steps, steps, indexing='ij')  # .cube order: red changes fastest
    table = np.stack([r, g, b], axis=-1).reshape(-1, 3)
    if hsl:
        table = hsl_apply(table, hsl)
    if wheels:
        table = wheels_apply(table, wheels)
    if curves:
        table = curves_apply(table, curves)
    lines = [f'LUT_3D_SIZE {size}'] + [f'{x:.6f} {y:.6f} {z:.6f}' for x, y, z in table]
    Path(path).write_text('\n'.join(lines) + '\n')
    escaped = str(path).replace('\\', '/').replace(':', '\\:').replace("'", "\\'")
    return f"lut3d=file='{escaped}':interp=tetrahedral"


def hsl_lut(values, path, size=33):
    """Write a .cube 3D LUT for the HSL values; returns the lut3d filter text."""
    import numpy as np
    steps = np.linspace(0, 1, size)
    b, g, r = np.meshgrid(steps, steps, steps, indexing='ij')  # .cube order: red changes fastest
    table = hsl_apply(np.stack([r, g, b], axis=-1).reshape(-1, 3), values)
    lines = [f'LUT_3D_SIZE {size}'] + [f'{x:.6f} {y:.6f} {z:.6f}' for x, y, z in table]
    Path(path).write_text('\n'.join(lines) + '\n')
    escaped = str(path).replace('\\', '/').replace(':', '\\:').replace("'", "\\'")
    return f"lut3d=file='{escaped}':interp=tetrahedral"
