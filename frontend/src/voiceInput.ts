// Voice typing for text boxes, on the web and in the phone app.
// The web uses the browser's SpeechRecognition. iOS and Android use expo-speech-recognition
// (Apple's and Google's speech recognizers) through its Web-Speech-shaped wrapper, so the
// same code handles both. The native module only exists in a development or store build.
import { Platform } from 'react-native';

export type SpeechRecognitionLike = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((event: any) => void) | null; onend: (() => void) | null; onerror: ((event?: any) => void) | null;
  start: () => void; stop: () => void;
};
type Ctor = new () => SpeechRecognitionLike;

function nativeModule(): { ExpoWebSpeechRecognition: Ctor; ExpoSpeechRecognitionModule: any } | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('expo-speech-recognition');
  } catch {
    return null; // Expo Go or a build without the module
  }
}

/** The recognizer class for this platform, or null when voice typing is not available. */
export function speechRecognitionCtor(): Ctor | null {
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined') return null;
    const w = window as any;
    return w.SpeechRecognition || w.webkitSpeechRecognition || null;
  }
  const speech = nativeModule();
  try {
    if (!speech || !speech.ExpoSpeechRecognitionModule.isRecognitionAvailable()) return null;
  } catch {
    return null;
  }
  return speech.ExpoWebSpeechRecognition;
}

/** Ask for the microphone and speech permissions on phones (the browser asks by itself). */
export async function allowVoice(): Promise<boolean> {
  if (Platform.OS === 'web') return true;
  const speech = nativeModule();
  if (!speech) return false;
  try {
    const result = await speech.ExpoSpeechRecognitionModule.requestPermissionsAsync();
    return !!result?.granted;
  } catch {
    return false;
  }
}
