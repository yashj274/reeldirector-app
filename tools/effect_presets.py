"""One source for the clip effects (Instagram Edits-style Effects panel).

Run: python tools/effect_presets.py — writes frontend/src/editor/effectsData.ts (app preview)
and backend/effects_data.json (export), so both use the same numbers.

Each effect acts over a span: 'in' (the clip's first moments), 'out' (its last) or 'whole'.
Curves are keys [share of the span 0-1, value], smoothstep between keys (like motion keys):
  zoom:   [share, scale, x, y]  → merged into the clip's motion keys (scale ≥ 1, x/y pan)
  blur:   % of the frame width (Gaussian std dev; CSS blur(px) = gblur sigma)
  bright: brightness multiplier, 0 – 4 (values above 1 flash toward white)
  gray:   0 – 1 black & white amount (CSS grayscale)
  rotate: degrees, clockwise
  fade:   fade to black at the in/out edge (or both for 'whole')
  style:  a per-pixel look for the whole clip (see glTransitions.ts STYLE bodies / render_effects.style_filter)
"""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

SHAKE = [[0, 1.1, 0.03, -0.02], [0.15, 1.1, -0.03, 0.02], [0.3, 1.1, 0.025, 0.03], [0.45, 1.1, -0.02, -0.03],
         [0.6, 1.08, 0.015, 0.01], [0.8, 1.04, -0.008, 0], [1, 1, 0, 0]]
HANDHELD = [[0, 1.06, 0, 0], [0.14, 1.06, 0.008, -0.006], [0.29, 1.06, -0.006, 0.009], [0.43, 1.06, 0.009, 0.004],
            [0.57, 1.06, -0.008, -0.007], [0.71, 1.06, 0.005, 0.008], [0.86, 1.06, -0.007, -0.004], [1, 1.06, 0, 0]]

EFFECTS = [
    # ---- batch 1 (zoom + fades) ----
    {"id": "zoom_in", "label": "Zoom in", "category": "In & out", "icon": "add-circle-outline", "span": "in", "zoom": [[0, 1.35], [1, 1]]},
    {"id": "fade_in", "label": "Fade in", "category": "In & out", "icon": "sunny-outline", "span": "in", "fade": True},
    {"id": "zoom_fade_in", "label": "Zoom fade in", "category": "In & out", "icon": "contract-outline", "span": "in", "zoom": [[0, 1.25], [1, 1]], "fade": True},
    {"id": "punch_in", "label": "Punch in", "category": "In & out", "icon": "flash-outline", "span": "in", "zoom": [[0, 1.6], [0.45, 1.04], [1, 1]]},
    {"id": "zoom_out", "label": "Zoom out", "category": "In & out", "icon": "remove-circle-outline", "span": "out", "zoom": [[0, 1], [1, 1.35]]},
    {"id": "fade_out", "label": "Fade out", "category": "In & out", "icon": "moon-outline", "span": "out", "fade": True},
    {"id": "zoom_fade_out", "label": "Zoom fade out", "category": "In & out", "icon": "expand-outline", "span": "out", "zoom": [[0, 1], [1, 1.25]], "fade": True},
    {"id": "fade_in_out", "label": "Fade in & out", "category": "In & out", "icon": "contrast-outline", "span": "whole", "fade": True},
    {"id": "slow_zoom", "label": "Slow zoom", "category": "Motion", "icon": "scan-outline", "span": "whole", "zoom": [[0, 1], [1, 1.15]]},
    {"id": "slow_zoom_out", "label": "Slow zoom out", "category": "Motion", "icon": "resize-outline", "span": "whole", "zoom": [[0, 1.15], [1, 1]]},
    {"id": "pulse", "label": "Pulse zoom", "category": "Motion", "icon": "pulse-outline", "span": "whole", "zoom": [[0, 1], [0.25, 1.12], [0.5, 1], [0.75, 1.12], [1, 1]]},
    {"id": "push_hold", "label": "Push & hold", "category": "Motion", "icon": "locate-outline", "span": "whole", "zoom": [[0, 1], [0.35, 1.2], [1, 1.2]]},
    # ---- batch 2 (blur, flash, black & white, spin, shake) ----
    {"id": "blur_in", "label": "Blur in", "category": "In & out", "icon": "water-outline", "span": "in", "blur": [[0, 3], [1, 0]]},
    {"id": "blur_out", "label": "Blur out", "category": "In & out", "icon": "water-outline", "span": "out", "blur": [[0, 0], [1, 3]]},
    {"id": "blur_fade_in", "label": "Blur fade in", "category": "In & out", "icon": "cloud-outline", "span": "in", "blur": [[0, 2.5], [1, 0]], "fade": True},
    {"id": "flash_in", "label": "Flash in", "category": "In & out", "icon": "flash-outline", "span": "in", "bright": [[0, 4], [1, 1]]},
    {"id": "flash_out", "label": "Flash out", "category": "In & out", "icon": "flash-outline", "span": "out", "bright": [[0, 1], [1, 4]]},
    {"id": "bw_fade_in", "label": "B&W fade in", "category": "In & out", "icon": "invert-mode-outline", "span": "in", "gray": [[0, 1], [1, 0]]},
    {"id": "spin_in", "label": "Spin in", "category": "In & out", "icon": "sync-outline", "span": "in", "rotate": [[0, -30], [1, 0]], "zoom": [[0, 1.5], [1, 1]]},
    {"id": "super_shake", "label": "Super shake", "category": "In & out", "icon": "phone-portrait-outline", "span": "in", "zoom": SHAKE},
    {"id": "handheld", "label": "Handheld", "category": "Motion", "icon": "hand-left-outline", "span": "whole", "zoom": HANDHELD},
    {"id": "bw_pulse", "label": "B&W pulse", "category": "Motion", "icon": "invert-mode-outline", "span": "whole", "gray": [[0, 0], [0.2, 1], [0.4, 0], [0.6, 1], [0.8, 0], [1, 0]]},
    {"id": "light_pulse", "label": "Light pulse", "category": "Motion", "icon": "bulb-outline", "span": "whole", "bright": [[0, 1], [0.25, 1.5], [0.5, 1], [0.75, 1.5], [1, 1]]},
    {"id": "blur_pulse", "label": "Blur pulse", "category": "Motion", "icon": "aperture-outline", "span": "whole", "blur": [[0, 0], [0.25, 1.2], [0.5, 0], [0.75, 1.2], [1, 0]]},
    # ---- batch 3 (more In & out / Motion from the Edits recordings) ----
    {"id": "slam_in", "label": "Slam in", "category": "In & out", "icon": "arrow-down-circle-outline", "span": "in", "zoom": [[0, 1.8], [0.35, 1], [1, 1]], "bright": [[0, 1.6], [0.35, 1], [1, 1]]},
    {"id": "slam_out", "label": "Slam out", "category": "In & out", "icon": "arrow-up-circle-outline", "span": "out", "zoom": [[0, 1], [0.65, 1], [1, 1.8]], "bright": [[0, 1], [0.65, 1], [1, 1.6]]},
    {"id": "scale_bump_in", "label": "Scale bump in", "category": "In & out", "icon": "radio-button-on-outline", "span": "in", "zoom": [[0, 1], [0.4, 1.15], [1, 1]]},
    {"id": "scale_bump_out", "label": "Scale bump out", "category": "In & out", "icon": "radio-button-off-outline", "span": "out", "zoom": [[0, 1], [0.6, 1.15], [1, 1]]},
    {"id": "steady_in", "label": "Steady in", "category": "In & out", "icon": "enter-outline", "span": "in", "zoom": [[0, 1.1, 0.02, 0.01], [1, 1, 0, 0]]},
    {"id": "steady_out", "label": "Steady out", "category": "In & out", "icon": "exit-outline", "span": "out", "zoom": [[0, 1, 0, 0], [1, 1.1, -0.02, 0.01]]},
    {"id": "bw_fade_out", "label": "B&W fade out", "category": "In & out", "icon": "invert-mode-outline", "span": "out", "gray": [[0, 0], [1, 1]]},
    {"id": "bw_zoom", "label": "B&W zoom", "category": "In & out", "icon": "aperture-outline", "span": "in", "zoom": [[0, 1.3], [1, 1]], "gray": [[0, 1], [1, 0]]},
    {"id": "roll_in", "label": "Roll in", "category": "In & out", "icon": "refresh-circle-outline", "span": "in", "rotate": [[0, 45], [1, 0]], "zoom": [[0, 1.9], [1, 1]]},
    {"id": "zoom_shake", "label": "Zoom shake", "category": "In & out", "icon": "vibrate-outline", "span": "in",
     "zoom": [[0, 1.3, 0.03, -0.02], [0.2, 1.25, -0.03, 0.02], [0.4, 1.18, 0.02, 0.02], [0.6, 1.1, -0.015, -0.01], [1, 1, 0, 0]]},
    {"id": "drift_down", "label": "Drift down", "category": "Motion", "icon": "arrow-down-outline", "span": "whole", "zoom": [[0, 1.12, 0, -0.05], [1, 1.12, 0, 0.05]]},
    {"id": "drift_up", "label": "Drift up", "category": "Motion", "icon": "arrow-up-outline", "span": "whole", "zoom": [[0, 1.12, 0, 0.05], [1, 1.12, 0, -0.05]]},
    {"id": "swerve", "label": "Swerve", "category": "Motion", "icon": "git-compare-outline", "span": "whole", "zoom": [[0, 1.1, -0.04, 0], [0.5, 1.1, 0.04, 0], [1, 1.1, -0.04, 0]]},
    {"id": "tilt", "label": "Tilt", "category": "Motion", "icon": "repeat-outline", "span": "whole", "rotate": [[0, -4], [0.5, 4], [1, -4]], "zoom": [[0, 1.12], [1, 1.12]]},
    {"id": "infinite_rotate", "label": "Infinite rotate", "category": "Motion", "icon": "sync-circle-outline", "span": "whole", "rotate": [[0, 0], [1, 360]], "zoom": [[0, 2.1], [1, 2.1]]},
    {"id": "handheld_zoom", "label": "Handheld zoom", "category": "Motion", "icon": "hand-right-outline", "span": "whole",
     "zoom": [[k[0], round(k[1] + 0.12 * k[0], 3), k[2], k[3]] for k in HANDHELD]},
    {"id": "flashing_lights", "label": "Flashing lights", "category": "Motion", "icon": "flash-outline", "span": "whole",
     "bright": [[0, 1], [0.1, 2.5], [0.2, 1], [0.3, 2.5], [0.4, 1], [0.5, 2.5], [0.6, 1], [0.7, 2.5], [0.8, 1], [1, 1]]},
    {"id": "soft_flicker", "label": "Soft flicker", "category": "Motion", "icon": "bulb-outline", "span": "whole",
     "bright": [[0, 1], [0.1, 0.8], [0.2, 1.1], [0.3, 0.85], [0.45, 1.05], [0.6, 0.8], [0.75, 1.1], [0.9, 0.9], [1, 1]]},
    # ---- Styles: a per-pixel look on the whole clip (preview: GPU shader in glTransitions.ts;
    # export: FFmpeg filters in backend/render_effects.py style_filter) ----
    {"id": "style_rgb_split", "label": "RGB split", "category": "Styles", "icon": "color-filter-outline", "span": "whole", "style": "rgb_split"},
    {"id": "style_mirror", "label": "Mirror", "category": "Styles", "icon": "swap-horizontal-outline", "span": "whole", "style": "mirror"},
    {"id": "style_mirror_v", "label": "Mirror vertical", "category": "Styles", "icon": "swap-vertical-outline", "span": "whole", "style": "mirror_v"},
    {"id": "style_kaleido", "label": "Kaleidoscope", "category": "Styles", "icon": "grid-outline", "span": "whole", "style": "kaleido"},
    {"id": "style_pixelate", "label": "Pixelate", "category": "Styles", "icon": "apps-outline", "span": "whole", "style": "pixelate"},
    {"id": "style_grain", "label": "Film grain", "category": "Styles", "icon": "film-outline", "span": "whole", "style": "grain"},
    {"id": "style_vhs", "label": "VHS", "category": "Styles", "icon": "tv-outline", "span": "whole", "style": "vhs"},
    {"id": "style_prism", "label": "Prism", "category": "Styles", "icon": "prism-outline", "span": "whole", "style": "prism"},
    {"id": "style_light_leak", "label": "Light leak", "category": "Styles", "icon": "sunny-outline", "span": "whole", "style": "light_leak"},
    {"id": "style_noir", "label": "Noir", "category": "Styles", "icon": "contrast-outline", "span": "whole", "style": "noir"},
    {"id": "style_duotone", "label": "Duotone", "category": "Styles", "icon": "color-palette-outline", "span": "whole", "style": "duotone"},
    {"id": "style_posterize", "label": "Posterize", "category": "Styles", "icon": "layers-outline", "span": "whole", "style": "posterize"},
    {"id": "style_invert", "label": "Invert", "category": "Styles", "icon": "invert-mode-outline", "span": "whole", "style": "invert"},
    {"id": "style_glitch", "label": "Glitch", "category": "Styles", "icon": "pulse-outline", "span": "whole", "style": "glitch"},
    {"id": "style_film_burn", "label": "Film burn", "category": "Styles", "icon": "flame-outline", "span": "whole", "style": "film_burn"},
]


def main():
    data = json.dumps(EFFECTS, indent=1)
    (ROOT / "backend/effects_data.json").write_text(data + "\n")
    (ROOT / "frontend/src/editor/effectsData.ts").write_text(
        "// Generated by tools/effect_presets.py — edit that file and run it; the export reads\n"
        "// backend/effects_data.json (the same data).\n"
        f"export const EFFECT_DATA = {data} as const;\n"
    )
    print(len(EFFECTS), "effects")


if __name__ == "__main__":
    main()
