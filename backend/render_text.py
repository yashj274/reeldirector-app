"""Font files and timed title subtitles for FFmpeg/libass."""
import struct
import textwrap
from pathlib import Path

FONT_DIR = Path(__file__).parent / 'assets' / 'fonts' / 'editor'
# family = the font file's own family name (name ID 1), which libass matches; an
# ExtraBold file is its own family ('Manrope ExtraBold'), or libass falls back to Inter.
FONTS = {
    'inter': ('Inter', 'Inter_700Bold.ttf', True),
    'montserrat': ('Montserrat', 'Montserrat_700Bold.ttf', True),
    'space-grotesk': ('Space Grotesk', 'SpaceGrotesk_700Bold.ttf', True),
    'bebas': ('Bebas Neue', 'BebasNeue_400Regular.ttf', False),
    'anton': ('Anton', 'Anton_400Regular.ttf', False),
    'archivo-black': ('Archivo Black', 'ArchivoBlack_400Regular.ttf', False),
    'fraunces': ('Fraunces', 'Fraunces_400Regular.ttf', False),
    'playfair': ('Playfair Display', 'PlayfairDisplay_400Regular.ttf', False),
    'dm-serif': ('DM Serif Display', 'DMSerifDisplay_400Regular.ttf', False),
    'caveat': ('Caveat', 'Caveat_400Regular.ttf', False),
    'marker': ('Permanent Marker', 'PermanentMarker_400Regular.ttf', False),
    'poppins': ('Poppins SemiBold', 'Poppins_600SemiBold.ttf', False),
    'dm-sans': ('DM Sans', 'DMSans_700Bold.ttf', True),
    'outfit': ('Outfit', 'Outfit_700Bold.ttf', True),
    'manrope': ('Manrope ExtraBold', 'Manrope_800ExtraBold.ttf', False),
    'oswald': ('Oswald', 'Oswald_700Bold.ttf', True),
    'bricolage': ('Bricolage Grotesque ExtraBold', 'BricolageGrotesque_800ExtraBold.ttf', False),
    'syne': ('Syne ExtraBold', 'Syne_800ExtraBold.ttf', False),
    'unbounded': ('Unbounded', 'Unbounded_700Bold.ttf', True),
    'rubik-mono': ('Rubik Mono One', 'RubikMonoOne_400Regular.ttf', False),
    'righteous': ('Righteous', 'Righteous_400Regular.ttf', False),
    'monoton': ('Monoton', 'Monoton_400Regular.ttf', False),
    'shrikhand': ('Shrikhand', 'Shrikhand_400Regular.ttf', False),
    'abril': ('Abril Fatface', 'AbrilFatface_400Regular.ttf', False),
    'bungee': ('Bungee', 'Bungee_400Regular.ttf', False),
    'pacifico': ('Pacifico', 'Pacifico_400Regular.ttf', False),
    'lobster': ('Lobster', 'Lobster_400Regular.ttf', False),
    'fredoka': ('Fredoka', 'Fredoka_700Bold.ttf', True),
    'baloo': ('Baloo 2 ExtraBold', 'Baloo2_800ExtraBold.ttf', False),
    'comfortaa': ('Comfortaa', 'Comfortaa_700Bold.ttf', True),
    'dancing': ('Dancing Script', 'DancingScript_700Bold.ttf', True),
    'cormorant': ('Cormorant Garamond', 'CormorantGaramond_700Bold.ttf', True),
    'baskerville': ('Libre Baskerville', 'LibreBaskerville_700Bold.ttf', True),
    'instrument-serif': ('Instrument Serif', 'InstrumentSerif_400Regular.ttf', False),
    'bodoni': ('Bodoni Moda', 'BodoniModa_700Bold.ttf', True),
    'great-vibes': ('Great Vibes', 'GreatVibes_400Regular.ttf', False),
    'space-mono': ('Space Mono', 'SpaceMono_700Bold.ttf', True),
    'press-start': ('Press Start 2P', 'PressStart2P_400Regular.ttf', False),
    'barlow-condensed': ('Barlow Condensed ExtraBold', 'BarlowCondensed_800ExtraBold.ttf', False),
    'bowlby': ('Bowlby One', 'BowlbyOne_400Regular.ttf', False),
    'kanit': ('Kanit ExtraBold', 'Kanit_800ExtraBold.ttf', False),
    'sora': ('Sora', 'Sora_700Bold.ttf', True),
    'kaushan': ('Kaushan Script', 'KaushanScript_400Regular.ttf', False),
}
ALIASES = {'sans': 'inter', 'bold': 'montserrat', 'mono': 'space-grotesk', 'serif': 'playfair',
           'serif_bold': 'fraunces', 'condensed': 'bebas'}


def font_info(font_id):
    return FONTS.get(ALIASES.get(font_id, font_id), FONTS['inter'])


_METRICS = {}


def font_metrics(font_id):
    """(units per em, libass line height in em, advance width in em for a character) for a bundled font.

    The preview sizes text by the em (CSS font-size); libass, like VSFilter, makes Fontsize the
    usWinAscent + usWinDescent height instead, so a font with tall line metrics (Anton is 1.5 em)
    would come out much smaller than the preview without this.
    """
    _, file_name, _ = font_info(font_id)
    if file_name not in _METRICS:
        data = (FONT_DIR / file_name).read_bytes()
        tables = {data[12 + 16 * i:16 + 16 * i].decode('latin-1'): struct.unpack('>II', data[20 + 16 * i:28 + 16 * i])
                  for i in range(struct.unpack('>H', data[4:6])[0])}
        u16 = lambda offset: struct.unpack('>H', data[offset:offset + 2])[0]  # noqa: E731
        units = u16(tables['head'][0] + 18)
        os2 = tables['OS/2'][0]
        line_height = (u16(os2 + 74) + u16(os2 + 76)) / units
        metric_count = u16(tables['hhea'][0] + 34)
        hmtx = tables['hmtx'][0]
        advances = [u16(hmtx + 4 * i) for i in range(metric_count)]
        glyphs = _cmap(data, tables['cmap'][0])
        widths = {code: advances[min(glyph, metric_count - 1)] / units for code, glyph in glyphs.items()}
        fallback = widths.get(ord('n'), .55)
        _METRICS[file_name] = (units, line_height, lambda char: widths.get(ord(char), fallback))
    return _METRICS[file_name]


def _cmap(data, start):
    """Character code -> glyph id from the font's Unicode cmap (format 12, else format 4)."""
    u16 = lambda offset: struct.unpack('>H', data[offset:offset + 2])[0]  # noqa: E731
    subtables = {}
    for i in range(u16(start + 2)):
        platform, encoding, offset = struct.unpack('>HHI', data[start + 4 + 8 * i:start + 12 + 8 * i])
        subtables[u16(start + offset)] = start + offset
    glyphs = {}
    if 12 in subtables:
        table = subtables[12]
        for i in range(struct.unpack('>I', data[table + 12:table + 16])[0]):
            first, last, glyph = struct.unpack('>III', data[table + 16 + 12 * i:table + 28 + 12 * i])
            for code in range(first, min(last, 0x2FFFF) + 1):
                glyphs[code] = glyph + code - first
        return glyphs
    table = subtables[4]
    segments = u16(table + 6) // 2
    ends, starts = table + 14, table + 16 + 2 * segments
    deltas, ranges = starts + 2 * segments, starts + 4 * segments
    for i in range(segments):
        end, first = u16(ends + 2 * i), u16(starts + 2 * i)
        delta, range_offset = struct.unpack('>h', data[deltas + 2 * i:deltas + 2 * i + 2])[0], u16(ranges + 2 * i)
        for code in range(first, end + 1):
            if code == 0xFFFF:
                continue
            if range_offset:
                glyph = u16(ranges + 2 * i + range_offset + 2 * (code - first))
                glyph = (glyph + delta) & 0xFFFF if glyph else 0
            else:
                glyph = (code + delta) & 0xFFFF
            glyphs[code] = glyph
    return glyphs


def text_width(text, font_id, em_px):
    _, _, advance = font_metrics(font_id)
    return sum(advance(char) for char in text) * em_px


def ass_font_size(font_id, em_px):
    """The libass Fontsize that draws glyphs at em_px, the CSS font-size the preview uses."""
    return round(em_px * font_metrics(font_id)[1], 1)


def wrap_text(text, font_size, max_width, lines=3, font_id=None):
    """Break text into at most `lines` lines no wider than max_width.

    With font_id the words are measured with the font's own advance widths (as the preview's
    browser does); without it a rough average character width is assumed.
    """
    if font_id is None:
        columns = max(8, int(max_width / (font_size * 0.58)))
        wrapped = textwrap.wrap(' '.join(text.split()), columns, break_long_words=True, break_on_hyphens=False)
    else:
        wrapped = _wrap_measured(text.split(), lambda value: text_width(value, font_id, font_size), max_width)
    if len(wrapped) > lines:
        wrapped = wrapped[:lines]
        wrapped[-1] = wrapped[-1].rstrip('. ') + '…'
    return '\n'.join(wrapped)


def _wrap_measured(words, measure, max_width):
    wrapped = []
    for word in words:
        while measure(word) > max_width and len(word) > 1:  # a single word wider than the line breaks inside
            cut = max(i for i in range(1, len(word)) if i == 1 or measure(word[:i]) <= max_width)
            wrapped.append(word[:cut])
            word = word[cut:]
        if wrapped and measure(f'{wrapped[-1]} {word}') <= max_width:
            wrapped[-1] = f'{wrapped[-1]} {word}'
        else:
            wrapped.append(word)
    return [line for line in wrapped if line]


def _time(value):
    centiseconds = round(value * 100)
    return f'{centiseconds // 360000}:{centiseconds // 6000 % 60:02}:{centiseconds // 100 % 60:02}.{centiseconds % 100:02}'


def _safe_text(text):
    return text.replace('\\', '＼').replace('{', '｛').replace('}', '｝').replace('\n', r'\N')


TITLE_SCALE = {'small': .042, 'medium': .058, 'large': .074}
CAPTION_SCALE = {'small': .034, 'medium': .046, 'large': .062}
COLORS = {'white': 'FFFFFF', 'gold': '69C8F5', 'pink': '5F11E0', 'black': '141110'}  # ASS colours are BGR
TEXT_ANIMATIONS = ('none', 'fade', 'pop', 'slide-up', 'slide-down', 'typewriter', 'word-by-word')
OUT_ANIMATIONS = ('none', 'fade', 'pop', 'slide-up', 'slide-down')
EFFECTS = ('none', 'outline', 'shadow', 'box', 'soft')

# These mirror frontend/src/editor/textAnim.ts and textEffects.ts; keep them identical.
ANIMATION_SECONDS = .45
SLIDE_OFFSET = .032  # of the frame height
POP_SCALE = 65  # percent
POP_FADE = .1
OUTLINE_WIDTH = .07  # of the font size
SHADOW_OFFSET = .05
SHADOW_BLUR = .12
SHADOW_ALPHA = '59'  # 65% opacity
BOX_PADDING = {'box': .009, 'soft': .012}  # of the frame width
BOX_ALPHA = {'box': '61', 'soft': 'B8', 'light': '40'}  # 62%, 28%, 75% opacity


def _header(width, height):
    return f'''[Script Info]
ScriptType: v4.00+
PlayResX: {width}
PlayResY: {height}
WrapStyle: 2
[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding'''


EVENTS_HEADER = '''[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text'''


def resolve_effect(effect, kind):
    """A missing effect draws captions on a dark box and titles on a light one, as before styles existed."""
    if effect in EFFECTS:
        return effect
    return 'box' if kind == 'caption' else 'soft'


def hex_bgr(color_hex):
    """'#RRGGBB' -> 'BBGGRR' (ASS order), or None."""
    text = str(color_hex or '')
    if len(text) != 7 or text[0] != '#':
        return None
    try:
        int(text[1:], 16)
    except ValueError:
        return None
    return (text[5:7] + text[3:5] + text[1:3]).upper()


def is_dark_hex(color_hex):
    """Dark text gets light outlines/boxes. Same rule as isDarkText in textEffects.ts."""
    text = str(color_hex or '')
    r, g, b = (int(text[i:i + 2], 16) / 255 for i in (1, 3, 5))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.3


def fade_alpha(alpha_hex, opacity):
    """An ASS alpha ('00' opaque – 'FF' clear) made `opacity` times as visible."""
    if opacity >= 1:
        return alpha_hex
    seen = (255 - int(alpha_hex, 16)) * max(0.0, opacity)
    return f'{255 - round(seen):02X}'


def _style(name, width, height, font_id, size, color, kind='title', effect=None, size_pct=None, color_hex=None, opacity=1.0):
    """Return (style lines, font size, shadow) for one text item.

    shadow is None or (style name, x offset, y offset, blur) for a separate soft
    shadow layer drawn under the text.
    """
    family, _, bold = font_info(font_id)
    scale = CAPTION_SCALE if kind == 'caption' else TITLE_SCALE
    # The exact size (% of the shorter edge) and colour when the app sends them; else the named ones.
    exact = float(size_pct) if size_pct else 0.0
    font_size = min(width, height) * (exact / 100 if 1 <= exact <= 25 else scale.get(size, scale['medium']))  # the em
    ass_size = ass_font_size(font_id, font_size)
    bgr = hex_bgr(color_hex)
    a = lambda alpha_hex: fade_alpha(alpha_hex, opacity)  # noqa: E731
    text_color = f"&H{a('00')}" + (bgr or COLORS.get(color, 'FFFFFF'))
    effect = resolve_effect(effect, kind)
    dark = is_dark_hex(color_hex) if bgr else color == 'black'
    contrast = 'FFFFFF' if dark else '000000'

    def line(style_name, primary, border_style, outline, outline_color):
        return (f'Style: {style_name},{family},{ass_size:g},{primary},{primary},{outline_color},{outline_color},'
                f'{-1 if bold else 0},0,0,0,100,100,0,0,{border_style},{outline},0,5,0,0,0,1')

    if effect in ('box', 'soft'):
        background = f"&H{a(BOX_ALPHA['light'] if dark else BOX_ALPHA[effect])}{contrast}"
        padding = max(2, round(width * BOX_PADDING[effect]))
        return [line(name, text_color, 3, padding, background)], font_size, None
    if effect == 'outline':
        width_px = max(1, round(font_size * OUTLINE_WIDTH, 1))
        return [line(name, text_color, 1, f'{width_px:g}', f"&H{a('00')}" + contrast)], font_size, None
    styles = [line(name, text_color, 1, 0, f"&H{a('00')}" + contrast)]
    if effect == 'shadow':
        shadow_name = f'{name}Shadow'
        styles.insert(0, line(shadow_name, f'&H{a(SHADOW_ALPHA)}{contrast}', 1, 0, f"&H{a('00')}" + contrast))
        offset = max(1, round(font_size * SHADOW_OFFSET))
        blur = max(.5, round(font_size * SHADOW_BLUR / 2, 1))
        return styles, font_size, (shadow_name, 0, offset, blur)
    return styles, font_size, None


def animation_spans(duration, animation_in, animation_out):
    limit = max(0.0, duration / 2)
    return (0.0 if animation_in == 'none' else min(ANIMATION_SECONDS, limit),
            0.0 if animation_out == 'none' else min(ANIMATION_SECONDS, limit))


def _phases(text, start, end, x, y, height, animation_in, animation_out):
    """(start, end, override tags, text) pieces: the in animation, the hold, the out animation."""
    span_in, span_out = animation_spans(end - start, animation_in, animation_out)
    offset = round(height * SLIDE_OFFSET)
    pos = f'\\pos({x},{y})'
    pieces = []
    hold_start, hold_end = start + span_in, end - span_out
    if span_in:
        ms = round(span_in * 1000)
        if animation_in in {'typewriter', 'word-by-word'}:
            parts = list(text) if animation_in == 'typewriter' else text.split(' ')
            separator = '' if animation_in == 'typewriter' else ' '
            step = span_in / len(parts)
            for index in range(len(parts)):
                piece_end = start + (index + 1) * step if index < len(parts) - 1 else hold_start
                pieces.append((start + index * step, piece_end, pos, separator.join(parts[:index + 1])))
        else:
            tags = {
                'fade': f'{pos}\\fad({ms},0)',
                'pop': f'{pos}\\fscx{POP_SCALE}\\fscy{POP_SCALE}\\t(0,{ms},\\fscx100\\fscy100)\\fad({min(round(POP_FADE * 1000), ms)},0)',
                'slide-up': f'\\move({x},{y + offset},{x},{y},0,{ms})\\fad({ms},0)',
                'slide-down': f'\\move({x},{y - offset},{x},{y},0,{ms})\\fad({ms},0)',
            }.get(animation_in, pos)
            pieces.append((start, hold_start, tags, text))
    if hold_end > hold_start + 1e-6:
        pieces.append((hold_start, hold_end, pos, text))
    if span_out:
        ms = round(span_out * 1000)
        tags = {
            'fade': f'{pos}\\fad(0,{ms})',
            'pop': f'{pos}\\t(0,{ms},\\fscx{POP_SCALE}\\fscy{POP_SCALE})\\fad(0,{min(round(POP_FADE * 1000), ms)})',
            'slide-up': f'\\move({x},{y},{x},{y - offset},0,{ms})\\fad(0,{ms})',
            'slide-down': f'\\move({x},{y},{x},{y + offset},0,{ms})\\fad(0,{ms})',
        }.get(animation_out, pos)
        pieces.append((hold_end, end, tags, text))
    return pieces


def _events(style, text, start, end, x, y, height, animation, layer=0, animation_out='none', shadow=None):
    """Dialogue lines for one item. Item n draws on layers 2n (its shadow) and 2n+1 (its text)."""
    events = []
    if shadow:
        name, dx, dy, blur = shadow
        for piece_start, piece_end, tags, value in _phases(text, start, end, x + dx, y + dy, height, animation, animation_out):
            if piece_end - piece_start >= 0.005:
                events.append(f'Dialogue: {layer * 2},{_time(piece_start)},{_time(piece_end)},{name},,0,0,0,,'
                              f'{{{tags}\\blur{blur:g}}}{_safe_text(value)}')
    for piece_start, piece_end, tags, value in _phases(text, start, end, x, y, height, animation, animation_out):
        if piece_end - piece_start >= 0.005:
            events.append(f'Dialogue: {layer * 2 + 1},{_time(piece_start)},{_time(piece_end)},{style},,0,0,0,,'
                          f'{{{tags}}}{_safe_text(value)}')
    return events


def write_title(path, width, height, text, font_id, size, color, position, animation):
    """Legacy single title shown from 0 to 3.5 seconds."""
    styles, font_size, _ = _style('Title', width, height, font_id, size, color)
    text = wrap_text(text, font_size, width * .9, 2, font_id)
    x, y = round(width / 2), round(height * {'top': .15, 'center': .5, 'bottom': .84}.get(position, .84))
    lines = [_header(width, height), *styles, EVENTS_HEADER, *_events('Title', text, 0, 3.5, x, y, height, animation)]
    path.write_text('\n'.join(lines) + '\n', encoding='utf-8')


def write_text_items(path, width, height, items):
    """Write several timed text items (titles and captions) into one libass file.

    Each item: kind, text, start, end (seconds on the final timeline), font, size,
    color, x, y (centre, % of the frame), animation (in), animation_out and effect.
    Later items draw on top.
    """
    styles, events = [], []
    for index, item in enumerate(items):
        kind = 'caption' if item.get('kind') == 'caption' else 'title'
        name = f'Text{index + 1}'
        item_styles, font_size, shadow = _style(name, width, height, item.get('font', 'inter'), item.get('size', 'medium'),
                                                item.get('color', 'white'), kind, item.get('effect'),
                                                item.get('size_pct'), item.get('color_hex'), float(item.get('opacity', 1.0)))
        font_id = item.get('font', 'inter')
        text = (wrap_text(item['text'], font_size, width * .92, 3, font_id) if kind == 'caption'
                else wrap_text(item['text'], font_size, width * .9, 2, font_id))
        x = round(width * max(0.0, min(100.0, float(item.get('x', 50)))) / 100)
        y = round(height * max(0.0, min(100.0, float(item.get('y', 84)))) / 100)
        styles.extend(item_styles)
        events.extend(_events(name, text, float(item['start']), float(item['end']), x, y, height,
                              item.get('animation', 'fade'), index, item.get('animation_out', 'none'), shadow))
    lines = [_header(width, height), *styles, EVENTS_HEADER, *events]
    path.write_text('\n'.join(lines) + '\n', encoding='utf-8')
