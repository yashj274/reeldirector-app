"""One source for the clip filter presets (Instagram Edits-style names).

Run: python tools/filter_presets.py  — rewrites the CSS_FILTERS / CLIP_FILTERS blocks in
frontend/src/editor/looks.ts and backend/render_filters.py so preview and export match.
Each recipe: brightness, contrast, saturate, sepia (warmth), grayscale, hue-rotate (deg).
"""
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

# name: (label, brightness, contrast, saturate, sepia, grayscale, hue)
PRESETS = {
    # the original eight (kept so existing projects look the same)
    "warm": ("Warm", 1, 1, 1.12, .16, 0, 0), "cool": ("Cool", 1, 1, 1.06, 0, 0, 9),
    "mono": ("B&W", 1, 1.04, 1, 0, 1, 0), "vivid": ("Vivid", 1, 1.08, 1.22, 0, 0, 0),
    "vintage": ("Vintage", 1, .92, .8, .24, 0, 0), "soft": ("Soft", 1, .92, .92, 0, 0, 0),
    "film": ("Film", 1, .96, .88, .12, 0, 0),
    # Edits-style library
    "saudade": ("Saudade", 1.02, .9, .82, .14, 0, 0), "cafune": ("Cafuné", 1.03, .94, .9, .2, 0, 0),
    "borogodo": ("Borogodó", 1, 1.06, 1.15, .1, 0, -4), "simple": ("Simple", 1.02, 1.03, 1.04, 0, 0, 0),
    "boost": ("Boost", 1.02, 1.12, 1.25, 0, 0, 0), "oslo": ("Oslo", 1.04, .95, .82, 0, 0, 8),
    "paris": ("Paris", 1.05, .94, .95, .1, 0, -6), "jakarta": ("Jakarta", 1, 1.05, 1.12, .18, 0, -4),
    "toasty": ("Toasty", 1, 1.04, 1.05, .3, 0, -6), "subtle": ("Subtle", 1.01, .98, .96, .04, 0, 0),
    "light": ("Light", 1.1, .92, .96, 0, 0, 0), "fresh": ("Fresh", 1.05, 1.02, 1.12, 0, 0, 6),
    "lively": ("Lively", 1.03, 1.08, 1.3, .04, 0, 0), "crisp": ("Crisp", 1.02, 1.15, 1.06, 0, 0, 0),
    "fade": ("Fade", 1.06, .82, .85, .05, 0, 0), "new_york": ("New York", .98, 1.1, .8, .05, 0, 4),
    "cinematic_teal": ("Cinematic", .97, 1.12, .9, .06, 0, 10), "shade": ("Shade", .9, 1.06, .92, 0, 0, 0),
    "summer": ("Summer", 1.06, 1.02, 1.15, .18, 0, -4), "latte": ("Latte", 1.04, .9, .8, .28, 0, 0),
    "spring": ("Spring", 1.06, .98, 1.1, .05, 0, 10), "antique": ("Antique", 1, .9, .7, .4, 0, 0),
    "wash": ("Wash", 1.08, .8, .75, .08, 0, 0), "euphoria": ("Euphoria", 1.02, 1.05, 1.25, 0, 0, -12),
    "autumn": ("Autumn", .98, 1.05, 1.08, .32, 0, -10), "disposable": ("Disposable", 1.04, 1.1, 1.08, .16, 0, -8),
    "lounge": ("Lounge", .96, .96, .9, .2, 0, -4), "simple_cool": ("Simple cool", 1.02, 1.02, 1, 0, 0, 12),
    "fade_cool": ("Fade cool", 1.06, .84, .82, 0, 0, 14), "boost_cool": ("Boost cool", 1.02, 1.12, 1.2, 0, 0, 14),
    "frosty": ("Frosty", 1.1, .9, .7, 0, 0, 18), "indigo": ("Indigo", .96, 1.05, 1.1, 0, 0, 28),
    "stargirl": ("Stargirl", 1.04, 1, 1.2, 0, 0, 40), "denim": ("Denim", .98, 1.02, .85, 0, 0, 20),
    "simple_warm": ("Simple warm", 1.02, 1.02, 1.04, .14, 0, 0), "boost_warm": ("Boost warm", 1.02, 1.12, 1.2, .18, 0, 0),
    "fade_warm": ("Fade warm", 1.06, .84, .85, .2, 0, 0), "los_angeles": ("Los Angeles", 1.05, 1.04, 1.12, .22, 0, -6),
    "abu_dhabi": ("Abu Dhabi", 1.03, 1.02, .95, .3, 0, -2), "vintage_warm": ("Vintage warm", 1, .9, .85, .38, 0, -6),
    "butter": ("Butter", 1.06, .94, 1, .26, 0, -10), "lemon": ("Lemon", 1.05, 1, 1.12, .12, 0, -14),
    "amber": ("Amber", 1, 1.06, 1.1, .42, 0, -10), "soft_light": ("Soft light", 1.12, .86, .9, .04, 0, 0),
    "buenos_aires": ("Buenos Aires", 1.02, 1.04, .9, .14, 0, 6), "cairo": ("Cairo", 1.02, 1.06, 1.02, .34, 0, -4),
    "jaipur": ("Jaipur", 1.02, 1.08, 1.2, .24, 0, -12), "melbourne": ("Melbourne", 1.04, .96, .9, 0, 0, 10),
    "lagos": ("Lagos", 1, 1.1, 1.18, .12, 0, -6), "overexposed": ("Overexposed", 1.22, .88, .9, 0, 0, 0),
    "glow": ("Glow", 1.1, .9, 1.08, .1, 0, -4), "midnight": ("Midnight", .85, 1.12, .85, 0, 0, 16),
    "dusk": ("Dusk", .92, 1.02, .95, .18, 0, 14), "honey": ("Honey", 1.03, 1.02, 1.05, .36, 0, -8),
    "blush": ("Blush", 1.05, .96, 1, .1, 0, -18), "sunset": ("Sunset", 1, 1.06, 1.15, .3, 0, -16),
    "dandelion": ("Dandelion", 1.06, .98, 1.1, .2, 0, -18), "blue_hour": ("BlueHour", .95, 1.04, .95, 0, 0, 24),
    "noir": ("Noir", .95, 1.25, 1, 0, 1, 0), "silver": ("Silver", 1.06, .9, 1, 0, 1, 0),
}


# The first filters keep their exact CSS so existing projects look the same.
LEGACY = {
    'warm': 'sepia(0.16) saturate(1.12)', 'cool': 'hue-rotate(9deg) saturate(1.06)',
    'mono': 'grayscale(1) contrast(1.04)', 'vivid': 'saturate(1.22) contrast(1.08)',
    'vintage': 'sepia(0.24) saturate(0.8) contrast(0.92)', 'soft': 'saturate(0.92) contrast(0.92)',
    'film': 'sepia(0.12) saturate(0.88) contrast(0.96)',
}


def css(recipe):
    _label, b, c, s, p, g, h = recipe
    parts = []
    if b != 1: parts.append(f"brightness({b:g})")
    if c != 1: parts.append(f"contrast({c:g})")
    if s != 1: parts.append(f"saturate({s:g})")
    if p: parts.append(f"sepia({p:g})")
    if g: parts.append(f"grayscale({g:g})")
    if h: parts.append(f"hue-rotate({h % 360:g}deg)")
    return " ".join(parts)


def replace_block(path, start, end, body):
    text = path.read_text()
    pattern = re.compile(re.escape(start) + r".*?" + re.escape(end), re.S)
    if not pattern.search(text):
        raise SystemExit(f"markers not found in {path}")
    path.write_text(pattern.sub(lambda _m: start + body + end, text, count=1))


def main():
    looks_reel = {  # whole-reel looks stay as before
        'cinematic': 'contrast(1.08) saturate(0.9)', 'luxury': 'contrast(1.08) saturate(0.94)',
        'editorial': 'contrast(1.06) saturate(0.86)', 'action': 'contrast(1.12) saturate(1.12)',
        'fast_pace': 'contrast(1.08) saturate(1.12)', 'minimal': 'saturate(0.85)',
    }
    all_css = {name: LEGACY.get(name) or css(r) for name, r in PRESETS.items()} | looks_reel
    ts_css = "\n" + "\n".join(f"  {k}: '{v}'," for k, v in all_css.items()) + "\n"
    ts_list = "\n  ['original', 'Original'],\n" + "\n".join(f"  ['{k}', '{r[0]}']," for k, r in PRESETS.items()) + "\n"
    py_css = "\n" + "\n".join(f"    '{k}': '{v}'," for k, v in all_css.items()) + "\n"
    looks = ROOT / "frontend/src/editor/looks.ts"
    replace_block(looks, "export const CSS_FILTERS: Record<string, string> = {", "};", ts_css)
    replace_block(looks, "export const CLIP_FILTERS: [string, string][] = [", "];", ts_list)
    replace_block(ROOT / "backend/render_filters.py", "CSS_FILTERS = {", "}\n", py_css)
    print(len(PRESETS), "clip filters")


if __name__ == "__main__":
    main()
