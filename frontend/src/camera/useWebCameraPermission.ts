import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { watchWebCameraPermission, type WebCameraPermission } from './webCameraPermission';

/**
 * On web: the camera permission, starting as `checking` until the browser answers, and kept up
 * to date if the user changes it. On native it is always `unknown`: use expo-camera's hook there.
 */
export function useWebCameraPermission(): WebCameraPermission | 'checking' {
  const [state, setState] = useState<WebCameraPermission | 'checking'>(Platform.OS === 'web' ? 'checking' : 'unknown');
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let alive = true;
    let stop = () => {};
    void watchWebCameraPermission((next) => { if (alive) setState(next); }).then((result) => {
      stop = result.stop;
      if (alive) setState(result.state); else stop();
    });
    return () => { alive = false; stop(); };
  }, []);
  return state;
}
