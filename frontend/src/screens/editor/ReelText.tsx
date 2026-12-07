import { StyleSheet, Text, View } from 'react-native';

import { effectMetrics } from '@/src/editor/textEffects';
import type { TextItem } from '@/src/editor/types';

const OUTLINE_DIRECTIONS = Array.from({ length: 12 }, (_value, index) => [Math.cos(index * Math.PI / 6), Math.sin(index * Math.PI / 6)]);

/**
 * Text drawn with its style (outline, shadow or box) the way the export draws it.
 * React Native has no text stroke, so an outline is the text repeated around a
 * circle of the outline's width behind the fill, which matches libass's border.
 */
export function ReelText({ item, text, fontSize, frameWidth, fontFamily, lines }: {
  item: Pick<TextItem, 'effect' | 'role' | 'color'>; text: string; fontSize: number; frameWidth: number; fontFamily?: string; lines?: number;
}) {
  const look = effectMetrics(item, fontSize, frameWidth);
  const textStyle = [
    styles.text,
    { color: item.color, fontSize, lineHeight: fontSize * 1.2, fontFamily },
    'box' in look && look.box ? { backgroundColor: look.box.color, paddingHorizontal: look.box.padding, paddingVertical: look.box.padding } : null,
    'shadow' in look && look.shadow ? { textShadowColor: look.shadow.color, textShadowOffset: { width: 0, height: look.shadow.offset }, textShadowRadius: look.shadow.blur } : null,
  ];
  const outline = 'outline' in look ? look.outline : null;
  return (
    <View>
      {outline ? OUTLINE_DIRECTIONS.map(([dx, dy], index) => (
        <Text
          key={index} numberOfLines={lines} aria-hidden
          style={[...textStyle, styles.copy, { color: outline.color, left: dx * outline.width, top: dy * outline.width, right: -dx * outline.width }]}
        >{text}</Text>
      )) : null}
      <Text numberOfLines={lines} style={textStyle}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  // Square corners: the export's boxes are drawn the same way.
  text: { textAlign: 'center' },
  copy: { position: 'absolute' },
});
