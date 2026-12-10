# ReelDirector editor vs Instagram Edits

Source: the owner's six screen recordings of Edits (9 Dec 2026). Goal: our editor looks and
works like Edits, on the app and the web alike. Status: ✅ done · 🟡 partly · ⬜ to do.

## 1. Main screen layout
| Edits | Ours | Status |
|---|---|---|
| Header: ✕ · "New project ▾" (rename) · resolution chip "4K" · white **Next ›** pill | Back · title · Format icon · Export | ✅ Edits-style header (PR #86): ✕ · title · resolution chip (opens Format) · white **Next ›** pill (opens export) |
| Under preview: ▶ · compare icon · `00:04 / 00:58` centred · undo/redo | Same pieces, plus zoom +/− on web | ✅ |
| Timeline: ruler, tracks with eye (hide) / speaker (mute) icons on the left; main clip filmstrip with "Reel" badge; **+** at the end | Filmstrip, ruler, playhead, + | ✅ Track icons (PR #93): speaker mutes clip sound / audio, eye hides overlays / text — preview and export |
| Layers as coloured bars above the main track: effects orange, text purple, selected bar gets yellow trim handles | ✅ Text purple, overlays blue, audio green, effects orange (PR #73, #76) | ✅ Owner chose our theme colours (pink/white), not Edits yellow |
| Transition square between clips on the filmstrip | Same | ✅ |
| Bottom row, scrolls sideways: Audio, Text, Voice, Links, Captions, Doodles, Filters, … | Audio, Text, Voice, Overlay, Filters, Transitions, Looks (scrolls) | ✅ (owner: no Links, Doodles, Text to speech; auto captions not wanted yet) |

## 2. Selected clip / layer toolbar
Edits (text layer selected): ‹ back · Split · Edit · Text to speech · Copy · Delete · Duplicate · Opacity · …

| Action | Ours |
|---|---|
| Split, Duplicate, Delete, Replace, Speed, Volume, Filter, Motion, Stabilize | ✅ |
| **Opacity** (clip, overlay) | ✅ new: preview + export |
| Opacity for text | ✅ PR #88 (preview + export: letters, box, outline and shadow fade together) |
| Copy / paste style between clips | ✅ PR #88 (clips: filter, adjust, effect, opacity; texts: font, size, colour, style, animations, opacity) |
| Text to speech | ✖ not wanted (owner, 10 Dec) |
| Adjust, Effects | ✅ |
| Freeze frame | ✅ PR #89 (holds the frame under the playhead 2 s, silent; drag edges for length; FFmpeg export) |
| Crop | ✅ PR #90 (zoom + position under the clip's own moves; exported as motion keys) |
| Reverse | ✅ PR #91 (picture + sound; reversed preview copy; export reverses just the used part, a second at a time) |
| Extract audio | ✅ PR #92 (the clip's sound becomes a "Clip sound" item on the audio track; clip goes silent) |

## 3. Transitions panel
Bottom sheet: "Apply to all transitions" radio, ✓; 3-column grid of animated previews; duration
slider (yellow, default 0.5 s).
Edits list: None, Dissolve, Zoom, Fade, Reveal, Flicker, Pan up/down/left/right, Zoom out, Blur,
Shake, Flare, Wipe up, Clock wipe, Circle in/out, Spin, Swirl, Slide up/down/left/right, Slide
bounce, Zoom bounce, Horizontal stretch, Pan around, Oval in/out, Cube, Quick pan, Datamosh,
Scanner horizontal, Blink, Morph, …
Ours: 39 (Dissolve, Black, White, Flash, Blur, Pull in/out, Spin, Whip L/R, Shake, Push ×4,
Wipe L/R, Circle, Stretch V/H + 19 GPU: Zoom blur, Whip blur, Spin blur, Cube, Flip, Light
leak, Film burn, Flare, RGB split, Glitch, VHS, Ripple, Swirl, Wave, Fisheye, Split, Feather,
Clock, Diamond). Apply-to-all ✅.
✅ Added (PR #77): Wipe up, Oval, Blink, Flicker, Zoom bounce, Slide bounce → 45 transitions.
✅ Oval out, Reveal (PR #81) → 47 transitions.
✅ Quick pan, Pan around, Scanner (PR #84 → 50 transitions). ✅ Datamosh, Morph (PR #87 → 52 transitions). ✅ 3-column grid of live tiles (PR #87).

## 4. Effects (clip effects, Edits' biggest feature)
Sheet with search, tabs **For you · In & out · Motion · Styles · Outlines**; tile shows an
adjust (sliders) icon and a bookmark (save) when selected; applied effect appears as an orange
bar on the timeline above the clip (can be trimmed).
Seen: Zoom, Zoom out, Handheld flash, Fade in/out, Blur in/out, Grid collage, Horizontal open,
Infinite rotate, Frame flip, Steady in/out, Light pulse, Flash pulse, Spin, Soft flicker, Blur fade
in/out, Frame tilt, Bounce, Roulette, Exposure stretch, Infinite scale, B&W pulse, Handheld, Stack
collapse, Super shake, Flashing lights, Flash, Pixel in/out, Pulse zoom, Zoom shake, Particles
in/out, Infinite grid, Echo, Zoom bounce, B&W zoom, B&W fade, Prism, Pan around, Push zoom, Roll,
Color shutter, Glitch, Swipe up, Film grain, Slice, Soft mask in/out, Swerve, Handheld zoom, Blur
pulse, White frame, Hue shift, Blackout, Color echo, Flip, Tunnel vision, Color pulse, Drift down,
Path, Displace in, Glitch in, Flare, Color shift, Fisheye, Super cut, Tilt, Grid expand, Dust,
Scale bump in/out, Slam bump in, Slam in/out, Mirror frames, Infinite scale, Stack, Light ray,
Exposure pulse, Color wipe, Crafty, Sparkle, Slow shutter, Focus switch, Grid, Mirror
horizontal/vertical, Kaleidoscope, Rainbow; Outlines: White frame.
✅ Batch 1 (PR #69): clip action **Effects** with In & out and Motion tabs, looping previews,
length slider: Zoom in, Fade in, Zoom fade in, Punch in, Zoom out, Fade out, Zoom fade out,
Fade in & out, Slow zoom, Slow zoom out, Pulse zoom, Push & hold (`frontend/src/editor/effects.ts`).
Zooms become motion keys merged with the clip's keyframes; fades are FFmpeg `fade` to black.
✅ Batch 2 (PR #71): Blur in/out, Blur fade in, Flash in/out, B&W fade in, Spin in, Super shake,
Handheld, B&W pulse, Light pulse, Blur pulse. One data source: `tools/effect_presets.py` →
`frontend/src/editor/effectsData.ts` + `backend/effects_data.json`; per-frame looks in
`effects.ts fxAt` (preview CSS) and `backend/render_effects.py` (sendcmd on rotate /
colorchannelmixer / gblur, constant frame size).
✅ Styles tab (PR #72): RGB split, Mirror, Mirror vertical, Kaleidoscope, Pixelate, Film grain, VHS.
✅ Glitch + Film burn styles (PR #83) → 15 styles.
Preview: GPU shaders (`STYLE_BODIES` in glTransitions.ts) drawn by the web engine over the active
clip; export: FFmpeg filters (`render_effects.style_filter`); `test_fx_parity` renders both and
compares. 31 effects in total.
✅ 6 more styles (PR #80): Prism, Light leak, Noir, Duotone, Posterize, Invert → 13 styles, 37 effects.
✅ Orange effect bar on timeline clips (PR #73).
✅ Batch 3 (PR #94): Slam in/out, Scale bump in/out, Steady in/out, B&W fade out, B&W zoom, Roll in, Zoom shake,
Drift down/up, Swerve, Tilt, Infinite rotate, Handheld zoom, Flashing lights, Soft flicker → 57 effects.

## 5. Colour
| Edits | Ours |
|---|---|
| **Filters**: ~60 named, 3-column grid with live previews, strength | ✅ new: 67 filters (Edits names: Saudade, Cafuné, Oslo, Paris, Jakarta, Toasty, …, BlueHour) in a 3-column grid, preview = export |
| **Adjust** sheet: Adjust · WB · HSL · Style · Wheels (Global/Shadows/Midtones/Highlights) · Curves; "Save adjustment"; Reset | ✅ Adjust tab (PR #67): Brightness, Contrast, Saturation, Warmth, Fade, Reset; preview = export + ✅ Tint, Highlights, Shadows, Vignette, Sharpen (PR #78: GPU grade in the preview, FFmpeg twins, parity-tested) + ✅ HSL tab (PR #79: 8 colours × hue/saturation/lightness; GPU in preview, 3D LUT in export, parity-tested) + ✅ Colour wheels tab (PR #82: shadows / midtones / highlights hue + amount; shader + shared colour LUT) + ✅ Curves tab (PR #85: RGB / red / green / blue, shadows / midtones / highlights points; same LUT) |

## 6. Text editor
Top: "Apply to track" radio · Done. Toolbar: edit ✎ · styles · **Aa** fonts · colour · align ·
size/spacing · animation. Styles tab (presets like SUNDAY MORNING, Doodle art, SLIME TIME, Bronze
medal, FIRST DRAFT, Starry nights, Hot glue, Strictly business, Secret society, Book smart, EPIC
FABLE, Valentine's day, Fuzzy logic) and **Titles** tab (title + subtitle layouts). Fonts tab:
All · Simple · Bold · Retro · Playful + saved/recent; ~100 Google fonts. Vertical size slider on
the left of the preview.
Ours: ✅ 33 fonts (PR #74: +22 from Google Fonts, loaded on demand) in tabs All · Simple · Bold ·
Retro · Playful · Elegant; ✅ 12 one-tap Styles (font + colour + finish: Headline, Sunday, Neon, Retro
pop, Minimal, Boxed, Classic, Bubble, Script, Loud, Magazine, Note); colours, outline/shadow/box,
align, animations, captions. ✅ Titles (PR #75): 8 title + subtitle layouts (Big & small, Classic,
Location, Script, Headline, Magazine, Retro, Neon). ✅ Export uses each text's exact size and colour.
✅ Size slider 2–16% (PR #76). ✅ 10 more fonts (PR #95 → 43): Instrument Serif, Bodoni Moda, Great Vibes, Space Mono,
Press Start 2P, Barlow Condensed, Bowlby One, Kanit, Sora, Kaushan Script. The same PR fixed exports drawing Manrope,
Bricolage, Syne, Baloo and Poppins with Inter (libass needs the file's own family name; a test now checks every font).

## 7. Questions for the owner
1. Links, Doodles, Captions (auto captions were "not wanted yet"), Text to speech: which do you want, and when?
2. Effects are a big build (each needs a preview shader and an export mirror). OK to do them in
   batches of ~20, starting with In & out + Motion?
3. Should the header say **Next** (opens export) like Edits, and show the resolution (1080p) as a chip?
4. Edits uses yellow for the active slider/handles; we use our brand pink. Keep pink?
