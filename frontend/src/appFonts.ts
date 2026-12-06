import { useEffect, useState } from 'react';
import * as Font from 'expo-font';

// UI fonts from design_guidelines.json: Fraunces (display) and Satoshi (text).
//
// Fraunces is OFL and ships with the app. Satoshi is licensed under the ITF Free
// Font License, which allows embedding in apps but not redistributing the font
// files from a public repository, so it is loaded from Fontshare's CDN (the
// delivery route the licence names). If the CDN is unreachable, text falls back
// to the system font. Satoshi is a UI font only: never offer it in the text tool.
const SATOSHI_CDN = 'https://cdn.fontshare.com/wf';
const UI_FONTS: Record<string, any> = {
  'Fraunces-SemiBold': require('../assets/fonts/ui/Fraunces_600SemiBold.ttf'),
  'Satoshi-Regular': `${SATOSHI_CDN}/TTX2Z3BF3P6Y5BQT3IV2VNOK6FL22KUT/7QYRJOI3JIMYHGY6CH7SOIFRQLZOLNJ6/KFIAZD4RUMEZIYV6FQ3T3GP5PDBDB6JY.ttf`,
  'Satoshi-Medium': `${SATOSHI_CDN}/P2LQKHE6KA6ZP4AAGN72KDWMHH6ZH3TA/ZC32TK2P7FPS5GFTL46EU6KQJA24ZYDB/7AHDUZ4A7LFLVFUIFSARGIWCRQJHISQP.ttf`,
  'Satoshi-Bold': `${SATOSHI_CDN}/LAFFD4SDUCDVQEXFPDC7C53EQ4ZELWQI/PXCT3G6LO6ICM5I3NTYENYPWJAECAWDD/GHM6WVH6MILNYOOCXHXB5GTSGNTMGXZR.ttf`,
};

/** Waits at most `timeoutMs` for the UI fonts, so a slow network never blocks the first screen. */
export function useAppFonts(timeoutMs = 800) {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    const done = () => { if (alive) setReady(true); };
    const timer = setTimeout(done, timeoutMs);
    // Load each font on its own so one failed download does not drop the rest.
    Promise.allSettled(Object.entries(UI_FONTS).map(([name, source]) => Font.loadAsync({ [name]: source })))
      .finally(() => { clearTimeout(timer); done(); });
    return () => { alive = false; clearTimeout(timer); };
  }, [timeoutMs]);
  return ready;
}
