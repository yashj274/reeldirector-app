"""Font files and timed title subtitles for FFmpeg/libass."""
import textwrap
from pathlib import Path

FONT_DIR = Path(__file__).parent / 'assets' / 'fonts' / 'editor'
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
}
ALIASES = {'sans': 'inter', 'bold': 'montserrat', 'mono': 'space-grotesk', 'serif': 'playfair',
           'serif_bold': 'fraunces', 'condensed': 'bebas'}


def font_info(font_id):
    return FONTS.get(ALIASES.get(font_id, font_id), FONTS['inter'])


def wrap_text(text, font_size, max_width, lines=3):
    columns = max(8, int(max_width / (font_size * 0.58)))
    wrapped = textwrap.wrap(' '.join(text.split()), columns, break_long_words=True, break_on_hyphens=False)
    if len(wrapped) > lines:
        wrapped = wrapped[:lines]
        wrapped[-1] = wrapped[-1].rstrip('. ') + '…'
    return '\n'.join(wrapped)


def _time(value):
    centiseconds = round(value * 100)
    return f'{centiseconds // 360000}:{centiseconds // 6000 % 60:02}:{centiseconds // 100 % 60:02}.{centiseconds % 100:02}'


def _safe_text(text):
    return text.replace('\\', '＼').replace('{', '｛').replace('}', '｝').replace('\n', r'\N')


TITLE_SCALE = {'small': .042, 'medium': .058, 'large': .074}
CAPTION_SCALE = {'small': .034, 'medium': .046, 'large': .062}
COLORS = {'white': 'FFFFFF', 'gold': '69C8F5', 'pink': '5F11E0', 'black': '141110'}  # ASS colours are BGR
TEXT_ANIMATIONS = ('none', 'fade', 'pop', 'slide-up', 'typewriter', 'word-by-word')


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


def _style(name, width, height, font_id, size, color, kind='title'):
    """Return (style line, font size). Titles sit on a light scrim; captions on a dark box."""
    family, _, bold = font_info(font_id)
    scale = CAPTION_SCALE if kind == 'caption' else TITLE_SCALE
    font_size = round(min(width, height) * scale.get(size, scale['medium']))
    text_color = '&H00' + COLORS.get(color, 'FFFFFF')
    if kind == 'caption':
        # Matches the per-shot caption box (black at 62% opacity).
        background = '&H40FFFFFF' if color == 'black' else '&H61000000'
        padding = max(2, round(width * .009))
    else:
        background = '&H40FFFFFF' if color == 'black' else '&HB8000000'
        padding = max(2, round(width * .012))
    line = (f'Style: {name},{family},{font_size},{text_color},{text_color},{background},{background},'
            f'{-1 if bold else 0},0,0,0,100,100,0,0,3,{padding},0,5,0,0,0,1')
    return line, font_size


def _events(style, text, start, end, x, y, height, animation, layer=0):
    position_tag = f'\\pos({x},{y})'
    if animation == 'slide-up':
        position_tag = f'\\move({x},{y+round(height*.032)},{x},{y},0,450)\\fad(450,0)'
    elif animation == 'fade':
        position_tag += r'\fad(450,0)'
    elif animation == 'pop':
        position_tag += r'\fscx65\fscy65\t(0,450,\fscx100\fscy100)\fad(100,0)'
    if animation in {'typewriter', 'word-by-word'}:
        parts = list(text) if animation == 'typewriter' else text.split(' ')
        separator = '' if animation == 'typewriter' else ' '
        events = [(start + i * .45 / len(parts), start + (i + 1) * .45 / len(parts) if i < len(parts)-1 else end,
                   separator.join(parts[:i+1])) for i in range(len(parts))]
    else:
        events = [(start, end, text)]
    return [f'Dialogue: {layer},{_time(s)},{_time(e)},{style},,0,0,0,,{{{position_tag}}}{_safe_text(value)}'
            for s, e, value in events]


def write_title(path, width, height, text, font_id, size, color, position, animation):
    """Legacy single title shown from 0 to 3.5 seconds."""
    style, font_size = _style('Title', width, height, font_id, size, color)
    text = wrap_text(text, font_size, width * .9, 2)
    x, y = round(width / 2), round(height * {'top': .15, 'center': .5, 'bottom': .84}.get(position, .84))
    lines = [_header(width, height), style, EVENTS_HEADER, *_events('Title', text, 0, 3.5, x, y, height, animation)]
    path.write_text('\n'.join(lines) + '\n', encoding='utf-8')


def write_text_items(path, width, height, items):
    """Write several timed text items (titles and captions) into one libass file.

    Each item: kind, text, start, end (seconds on the final timeline), font, size,
    color, x, y (centre, % of the frame) and animation. Later items draw on top.
    """
    styles, events = [], []
    for index, item in enumerate(items):
        kind = 'caption' if item.get('kind') == 'caption' else 'title'
        name = f'Text{index + 1}'
        style, font_size = _style(name, width, height, item.get('font', 'inter'), item.get('size', 'medium'),
                                  item.get('color', 'white'), kind)
        text = (wrap_text(item['text'], font_size, width * .92, 3) if kind == 'caption'
                else wrap_text(item['text'], font_size, width * .9, 2))
        x = round(width * max(0.0, min(100.0, float(item.get('x', 50)))) / 100)
        y = round(height * max(0.0, min(100.0, float(item.get('y', 84)))) / 100)
        styles.append(style)
        events.extend(_events(name, text, float(item['start']), float(item['end']), x, y, height,
                              item.get('animation', 'fade'), index))
    lines = [_header(width, height), *styles, EVENTS_HEADER, *events]
    path.write_text('\n'.join(lines) + '\n', encoding='utf-8')
