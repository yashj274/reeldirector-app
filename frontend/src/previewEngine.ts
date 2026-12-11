// Which editor preview the phone app uses. The GPU (Skia) preview is new, so it stays behind a
// switch (Profile → "Smooth preview (beta)") until it has been tried on real phones. The web always
// uses its own engine (useWebReel).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

const KEY = 'reeldirector:skia_preview';
let skiaOn = false;
let loaded = false;

/** Read the saved choice once at start-up (app/_layout.tsx). */
export async function loadPreviewEngine() {
  if (loaded || Platform.OS === 'web') return skiaOn;
  try { skiaOn = (await AsyncStorage.getItem(KEY)) === '1'; } catch { skiaOn = false; }
  loaded = true;
  return skiaOn;
}

export function skiaPreviewOn() {
  return Platform.OS !== 'web' && skiaOn;
}

export async function setSkiaPreview(on: boolean) {
  skiaOn = on;
  loaded = true;
  try { await AsyncStorage.setItem(KEY, on ? '1' : '0'); } catch { /* kept for this session */ }
}
