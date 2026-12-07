import { useCallback, useState } from 'react';
import { LayoutChangeEvent } from 'react-native';

/**
 * Size of the view this is attached to (via onLayout). Use it instead of
 * useWindowDimensions: on wide web screens the app sits in a 560px column, so
 * the window is much wider than the space the screen actually has.
 */
export function useContainerSize(initial = { width: 0, height: 0 }) {
  const [size, setSize] = useState(initial);
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setSize((current) => (Math.abs(current.width - width) < 0.5 && Math.abs(current.height - height) < 0.5 ? current : { width, height }));
  }, []);
  return [size, onLayout] as const;
}
