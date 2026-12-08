import { CameraView, useCameraPermissions, useMicrophonePermissions } from 'expo-camera';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { createElement, useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator, Pressable, StyleSheet, Text, View,
  Platform,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import * as VideoThumbnails from 'expo-video-thumbnails';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import * as FileSystem from 'expo-file-system/legacy';

import { api, DirectorGuidance, PENDING_CLIP_QUALITY } from '@/src/api';
import { pickMimeType } from '@/src/camera/webRecorder';
import { logBeta } from '@/src/betaLog';
import { theme } from '@/src/theme';
import { ClipReview, type ClipReviewRating, type ReviewAction, type ReviewStage } from '@/src/camera/ClipReview';
import { sampleClip } from '@/src/camera/clipFrames';
import { rateClipLocally, type LocalRating } from '@/src/clipRating';
import { MovementGuide } from '@/src/MovementGuide';
import { nextUnfilmedShotIndex } from '@/src/shotFlow';
import { useT } from '@/src/i18n';
import { useGoBack } from '@/src/useGoBack';
import {
  clampZoomFactor, digitalCropRect, MAX_DIGITAL_ZOOM_FACTOR, MIN_ZOOM_FACTOR, nativeZoomForFactor,
  pinchZoomFactor, touchDistance, wheelZoomFactor, zoomLabelFor,
} from '@/src/camera/zoom';
import { captureFrameRateFor, startVideoFrameLoop } from '@/src/camera/canvasRecording';
import { useWebCameraPermission } from '@/src/camera/useWebCameraPermission';

type Mode = 'video' | 'cinematic';
type RecordedVideo = { uri?: string; blob?: Blob; mimeType?: string };
type VideoFrame = { frameBase64: string; durationSeconds: number };
type SavedClip = { clip_id: string; project: any };
type ReviewState = {
  token: number;
  shotIndex: number;
  /** Local copy of the clip, so playback starts before the upload finishes. */
  source: string;
  rating: ClipReviewRating | null;
  stage: ReviewStage;
  aiPending: boolean;
  saving: boolean;
  saveError: string | null;
};
type ReviewTake = {
  token: number;
  video: RecordedVideo;
  durationSeconds: number;
  poster: string;
  shotIndex: number;
  brightness: number;
  clipId: string | null;
  finalQuality: any;
  stored: boolean;
  /** The user accepted this take (Keep or Edit this clip). */
  kept: boolean;
  /** What the live director told the user while filming, when it adapted the shot to the real scene. */
  directorInstruction: string | null;
  /** Project writes for this take run one after another, so a late rating cannot undo Keep. */
  writes: Promise<unknown>;
};
type ZoomOption = { label: string; factor: number; value?: number; cameraZoom?: number; lens?: string; digitalOnly?: boolean };

const WEB_DIGITAL_ZOOM_OPTIONS: ZoomOption[] = [1, 1.5, 2, 3].map((factor) => ({
  label: `${factor}x`, factor, digitalOnly: true,
}));

const ANDROID_ZOOM_OPTIONS: ZoomOption[] = [
  { label: '1x', factor: 1, cameraZoom: 0 },
  { label: '2x', factor: 2, cameraZoom: 0.25 },
  { label: '3x', factor: 3, cameraZoom: 0.5 },
];

function getWebZoomOptions(track: MediaStreamTrack): ZoomOption[] {
  try {
    const getCapabilities = (track as MediaStreamTrack & { getCapabilities?: () => any }).getCapabilities;
    const range = getCapabilities?.call(track)?.zoom;
    const min = Number(range?.min);
    const max = Number(range?.max);
    if (!Number.isFinite(min) || !Number.isFinite(max) || max < min) {
      return WEB_DIGITAL_ZOOM_OPTIONS;
    }
    const base = min <= 1 && max >= 1 ? 1 : min;
    return [0.5, 1, 1.5, 2, 3, 4]
      .map((factor) => ({ factor, value: factor === 1 ? base : base * factor }))
      .filter(({ value }) => value >= min && value <= max)
      .map(({ factor, value }) => ({ label: `${factor}x`, factor, value }));
  } catch {
    return WEB_DIGITAL_ZOOM_OPTIONS;
  }
}

function getWebHardwareZoomRange(track: MediaStreamTrack) {
  try {
    const getCapabilities = (track as MediaStreamTrack & { getCapabilities?: () => any }).getCapabilities;
    const range = getCapabilities?.call(track)?.zoom;
    const min = Number(range?.min);
    const max = Number(range?.max);
    if (!Number.isFinite(min) || !Number.isFinite(max) || max <= min) return null;
    return { base: min <= 1 && max >= 1 ? 1 : min, min, max };
  } catch {
    return null;
  }
}

function getIosLensZoomOptions(lenses: string[]): ZoomOption[] {
  const options = lenses.flatMap((lens) => {
    const name = lens.toLowerCase().replace(/[_-]/g, ' ');
    if (name.includes('ultra wide') || name.includes('ultrawide')) return [{ label: '0.5x', factor: 0.5, lens }];
    if (name.includes('wide')) return [{ label: '1x', factor: 1, lens }];
    if (name.includes('tele')) return [{ label: 'Tele', factor: 2, lens }];
    return [];
  });
  return options.sort((a, b) => a.factor - b.factor);
}

function drawCameraFrame(context: CanvasRenderingContext2D, video: HTMLVideoElement, width: number, height: number, zoomFactor: number) {
  const { sx, sy, sw, sh } = digitalCropRect(video.videoWidth, video.videoHeight, zoomFactor);
  context.drawImage(video, sx, sy, sw, sh, 0, 0, width, height);
}

function movementArrow(movement?: string): string {
  switch (String(movement || 'static').toLowerCase().trim().replace(/[\s-]+/g, '_')) {
    case 'pan_left': return 'left';
    case 'pan_right': case 'tracking': case 'reveal': return 'right';
    case 'tilt_up': return 'up';
    case 'tilt_down': return 'down';
    case 'dolly_in': return 'forward';
    case 'dolly_out': return 'back';
    case 'orbit': return 'rotate_cw';
    default: return 'none';
  }
}

function compactInstruction(shot: any, fallback: string) {
  const text = String(shot?.instruction || shot?.direction || '').split(/[.!?]/, 1)[0].trim();
  return text ? text.split(/\s+/).slice(0, 12).join(' ') : fallback;
}

function readVideoFrame(file: File): Promise<VideoFrame> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';
    const cleanup = () => {
      video.onerror = null;
      video.onloadedmetadata = null;
      video.onseeked = null;
      URL.revokeObjectURL(url);
      video.removeAttribute('src');
    };
    video.onerror = () => {
      cleanup();
      reject(new Error('The selected video could not be opened. Try recording it again.'));
    };
    video.onloadedmetadata = () => {
      if (!Number.isFinite(video.duration) || video.duration <= 0) {
        cleanup();
        reject(new Error('The selected video has no readable duration.'));
        return;
      }
      video.currentTime = Math.min(0.25, video.duration / 2);
    };
    video.onseeked = () => {
      try {
        const scale = Math.min(1, 512 / video.videoWidth);
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Could not read a frame from the selected video.');
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const frameBase64 = canvas.toDataURL('image/jpeg', 0.4).split(',', 2)[1];
        const durationSeconds = video.duration;
        cleanup();
        resolve({ frameBase64, durationSeconds });
      } catch (error) {
        cleanup();
        reject(error);
      }
    };
    video.src = url;
    video.load();
  });
}

export default function DirectorCamera() {
  const t = useT();
  const { id, shot, retake: retakeParam } = useLocalSearchParams<{ id: string; shot?: string; retake?: string }>();
  const editorRetake = retakeParam === '1';
  const router = useRouter();
  const goBack = useGoBack({ pathname: '/project/[id]', params: { id: id || '' } });
  const [permission, requestPermission] = useCameraPermissions();
  const [micPermission, requestMicPermission] = useMicrophonePermissions();
  const webPermission = useWebCameraPermission();
  const [webAutoOpening, setWebAutoOpening] = useState(false);
  const webAutoOpenTried = useRef(false);
  const cameraRef = useRef<CameraView>(null);
  const recordingPromise = useRef<Promise<RecordedVideo | undefined> | null>(null);
  const recordingFrame = useRef<string | null>(null);
  const nativeFrameCapture = useRef<Promise<string> | null>(null);
  const nativeModeRef = useRef<'picture' | 'video'>('picture');
  const nativeModeReady = useRef<(() => void) | null>(null);
  const [nativeMode, setNativeMode] = useState<'picture' | 'video'>('picture');
  const webVideoRef = useRef<HTMLVideoElement | null>(null);
  const webStreamRef = useRef<MediaStream | null>(null);
  const webAudioStreamRef = useRef<MediaStream | null>(null);
  const webDigitalZoomStreamRef = useRef<MediaStream | null>(null);
  const webDigitalZoomLoopRef = useRef<(() => void) | null>(null);
  const webRecorderRef = useRef<MediaRecorder | null>(null);
  const webChunksRef = useRef<Blob[]>([]);
  const stoppingRecording = useRef(false);
  const directionPending = useRef(false);
  const autoDirectedShot = useRef('');
  const nativeLensFacing = useRef<'back' | 'front' | null>(null);

  const [project, setProject] = useState<any>(null);
  const [shotIndex, setShotIndex] = useState<number>(shot ? parseInt(shot) : 0);
  const shotIndexRef = useRef(shot ? parseInt(shot) : 0);
  const [instruction, setInstruction] = useState<DirectorGuidance | null>(null);
  const [recording, setRecording] = useState(false);
  // 3-2-1 before recording, so the user can get both hands on the phone first.
  const [countdownOn, setCountdownOn] = useState(true);
  const [countdown, setCountdown] = useState<number | null>(null);
  const [waitingMic, setWaitingMic] = useState(false);
  const countdownTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const cancelCountdown = useCallback(() => {
    if (countdownTimer.current) clearInterval(countdownTimer.current);
    countdownTimer.current = null;
    setCountdown(null);
  }, []);
  useEffect(() => cancelCountdown, [cancelCountdown]);
  const [recSeconds, setRecSeconds] = useState(0);
  const [analyzing, setAnalyzing] = useState(false);
  const [review, setReview] = useState<ReviewState | null>(null);
  const [reviewAction, setReviewAction] = useState<ReviewAction>(null);
  const [discarding, setDiscarding] = useState(false);
  const reviewToken = useRef(0);
  const reviewTake = useRef<ReviewTake | null>(null);
  const reviewSave = useRef<Promise<SavedClip | null> | null>(null);
  const reviewObjectUrl = useRef<string | null>(null);
  const [cameraReady, setCameraReady] = useState(false);
  const [directionBusy, setDirectionBusy] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [webStream, setWebStream] = useState<MediaStream | null>(null);

  const recTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  // The director's adapted instruction on screen when recording started: the rating judges against it.
  const recordedDirection = useRef<{ shotIndex: number; message: string } | null>(null);
  const clipStart = useRef<number>(0);

  const [mode, setMode] = useState<Mode>('video');
  const [facing, setFacing] = useState<'back' | 'front'>('back');
  const [flash, setFlash] = useState<'off' | 'on'>('off');
  const [zoom, setZoom] = useState(0);
  const [webZoomOptions, setWebZoomOptions] = useState<ZoomOption[]>([]);
  const [nativeZoomOptions, setNativeZoomOptions] = useState<ZoomOption[]>(Platform.OS === 'ios' ? [] : ANDROID_ZOOM_OPTIONS);
  const [selectedLens, setSelectedLens] = useState<string | undefined>();
  const [selectedZoomLabel, setSelectedZoomLabel] = useState('1x');
  const [webDigitalZoom, setWebDigitalZoomState] = useState(1);
  const [webDigitalZoomActive, setWebDigitalZoomActiveState] = useState(false);
  // The recording draw loop runs outside React renders, so it reads zoom from refs:
  // a value captured when recording started would ignore zoom changes mid-take.
  const webDigitalZoomRef = useRef(1);
  const webDigitalZoomActiveRef = useRef(false);
  const setWebDigitalZoom = useCallback((factor: number) => {
    webDigitalZoomRef.current = factor;
    setWebDigitalZoomState(factor);
  }, []);
  const setWebDigitalZoomActive = useCallback((active: boolean) => {
    webDigitalZoomActiveRef.current = active;
    setWebDigitalZoomActiveState(active);
  }, []);
  /** Hardware zoom range of the web camera track, when the browser exposes one. */
  const webHardwareZoom = useRef<{ base: number; min: number; max: number } | null>(null);
  const zoomFactorRef = useRef(1);
  const pinchStart = useRef<{ distance: number; factor: number } | null>(null);
  const rootRef = useRef<View>(null);
  const [grid, setGrid] = useState(true);
  const [brightness, setBrightness] = useState(0);
  const [brightnessOpen, setBrightnessOpen] = useState(false);

  useEffect(() => {
    if (!id) return;
    api.getProject(id).then((loaded) => {
      setProject(loaded);
      const requested = Math.max(0, Number.parseInt(shot || '0', 10) || 0);
      const existing = (loaded.clips || []).some((clip: any) => Number(clip.shot_index) === requested);
      const requestedShot = loaded.storyboard?.[requested];
      const requestedSkipped = requestedShot?.status === 'skipped';
      const firstUnfilmed = (loaded.storyboard || []).findIndex((item: any, index: number) =>
        item.status !== 'skipped' && (!(loaded.clips || []).some((clip: any) => Number(clip.shot_index) === index) || item.status === 'retake'));
      if (!editorRetake && existing && firstUnfilmed < 0) {
        router.replace({ pathname: '/project/[id]/export', params: { id } });
        return;
      }
      const selected = editorRetake ? requested
        : (existing || requestedSkipped) && firstUnfilmed >= 0 ? firstUnfilmed : requested;
      shotIndexRef.current = selected;
      setShotIndex(selected);
    }).catch(() => {});
  }, [editorRetake, id, router, shot]);

  useEffect(() => { shotIndexRef.current = shotIndex; }, [shotIndex]);

  const openWebCamera = useCallback(async (preferredFacing = facing) => {
    if (Platform.OS !== 'web') return;
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('Live camera access is unavailable here. Use “Record or choose a video” to capture a clip with your phone or select one from your library.');
    }
    const nextStream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: preferredFacing === 'back' ? 'environment' : 'user' },
        width: { ideal: 1920 }, height: { ideal: 1080 }, frameRate: { ideal: 30 },
      },
      audio: false,
    });
    const videoTrack = nextStream.getVideoTracks()[0];
    const options = videoTrack ? getWebZoomOptions(videoTrack) : [];
    setWebZoomOptions(options);
    setSelectedZoomLabel('1x');
    setWebDigitalZoom(1);
    setWebDigitalZoomActive(!!options[0]?.digitalOnly);
    zoomFactorRef.current = 1;
    webHardwareZoom.current = videoTrack ? getWebHardwareZoomRange(videoTrack) : null;
    const previousStream = webStreamRef.current;
    webStreamRef.current = nextStream;
    setWebStream(nextStream);
    setCameraReady(false);
    previousStream?.getTracks().forEach((track) => track.stop());
    setFlash('off');
    setCameraError(null);
  }, [facing, setWebDigitalZoom, setWebDigitalZoomActive]);

  // On web, a camera permission the browser already granted opens the live camera straight away;
  // the "Open live camera" button is only for when the browser would prompt, or has blocked it.
  useEffect(() => {
    if (Platform.OS !== 'web' || webPermission !== 'granted') return;
    if (webAutoOpenTried.current || webStreamRef.current || review) return;
    if (typeof window !== 'undefined' && !window.isSecureContext) return;
    webAutoOpenTried.current = true;
    setWebAutoOpening(true);
    openWebCamera(facing)
      .catch((error: any) => setCameraError(error?.message || 'Could not open the camera. Check browser camera permission and try again.'))
      .finally(() => setWebAutoOpening(false));
  }, [facing, openWebCamera, review, webPermission]);

  const onNativeCameraReady = useCallback(async () => {
    setCameraReady(true);
    nativeModeReady.current?.();
    if (Platform.OS !== 'ios' || nativeLensFacing.current === facing) return;
    nativeLensFacing.current = facing;
    try {
      const lenses = await cameraRef.current?.getAvailableLensesAsync() || [];
      const options = getIosLensZoomOptions(lenses);
      setNativeZoomOptions(options);
      const defaultLens = options.find((option) => option.label === '1x') || options[0];
      setSelectedLens(defaultLens?.lens);
      setSelectedZoomLabel(defaultLens?.label || '1x');
    } catch {
      setNativeZoomOptions([]);
    }
  }, [facing]);

  const choosePhoneVideo = () => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'video/*';
    input.setAttribute('capture', 'environment');
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return;
      void (async () => {
        setCameraError(null);
        setAnalyzing(true);
        try {
          const frame = await readVideoFrame(file);
          if (!id) throw new Error('The project could not be found. Go back and reopen it.');
          const mimeType = file.type || (file.name.toLowerCase().endsWith('.mov') ? 'video/quicktime' : 'video/mp4');
          openReview({ blob: file, mimeType }, frame.durationSeconds, frame.frameBase64);
        } catch (error: any) {
          console.warn('Phone video could not be opened:', error);
          setCameraError(error?.message || 'Could not open this video. Try recording it again.');
        } finally {
          setAnalyzing(false);
        }
      })();
    };
    input.click();
  };

  useEffect(() => {
    if (Platform.OS !== 'web' || !webStream || !webVideoRef.current) return;
    const video = webVideoRef.current;
    let disposed = false;
    const markReady = () => {
      if (!disposed && video.videoWidth > 0 && video.videoHeight > 0) {
        setCameraReady(true);
        setCameraError(null);
      }
    };
    video.addEventListener('loadedmetadata', markReady);
    video.addEventListener('canplay', markReady);
    video.srcObject = webStream;
    void video.play().then(markReady).catch(() => {
      if (!disposed) setCameraError('The camera is open, but this browser blocked its preview. Tap Reopen camera or check camera access in browser settings.');
    });
    return () => {
      disposed = true;
      video.removeEventListener('loadedmetadata', markReady);
      video.removeEventListener('canplay', markReady);
      if (video.srcObject === webStream) video.srcObject = null;
    };
  }, [webStream]);

  useEffect(() => () => {
    const recorder = webRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') recorder.stop();
    webDigitalZoomLoopRef.current?.();
    webDigitalZoomStreamRef.current?.getTracks().forEach((track) => track.stop());
    webStreamRef.current?.getTracks().forEach((track) => track.stop());
    webAudioStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  const shotObj = project?.storyboard?.[shotIndex];
  const zoomOptions = Platform.OS === 'web' ? webZoomOptions : nativeZoomOptions;

  const selectZoom = async (option: ZoomOption) => {
    setCameraError(null);
    zoomFactorRef.current = option.factor;
    if (Platform.OS === 'web') {
      if (option.digitalOnly) {
        setWebDigitalZoom(option.factor);
        setWebDigitalZoomActive(true);
        setSelectedZoomLabel(option.label);
        setCameraError(null);
        return;
      }
      const track = webStreamRef.current?.getVideoTracks()[0];
      if (!track || option.value === undefined) return;
      try {
        await track.applyConstraints({ advanced: [{ zoom: option.value }] } as any);
        setWebDigitalZoom(1);
        setWebDigitalZoomActive(false);
        setSelectedZoomLabel(option.label);
      } catch {
        if (option.factor >= 1) {
          setWebDigitalZoom(option.factor);
          setWebDigitalZoomActive(true);
          setSelectedZoomLabel(option.label);
          setCameraError(null);
        } else {
          setCameraError(t('zoom_unavailable'));
        }
      }
      return;
    }
    if (option.lens) {
      setSelectedLens(option.lens);
      setZoom(0);
    } else if (option.cameraZoom !== undefined) {
      setZoom(option.cameraZoom);
    }
    setSelectedZoomLabel(option.label);
  };

  // Continuous zoom for pinch (touch) and trackpad pinch (ctrl + wheel on desktop browsers).
  const hardwareZoomBusy = useRef(false);
  const maxZoomFactor = () => {
    const hardware = webHardwareZoom.current;
    if (Platform.OS === 'web' && hardware && !webDigitalZoomActiveRef.current) {
      return Math.max(1, Math.min(4, hardware.max / hardware.base));
    }
    return MAX_DIGITAL_ZOOM_FACTOR;
  };
  const setZoomFactor = (requested: number) => {
    const factor = clampZoomFactor(requested, MIN_ZOOM_FACTOR, maxZoomFactor());
    zoomFactorRef.current = factor;
    setSelectedZoomLabel(zoomLabelFor(factor, zoomOptions));
    if (Platform.OS === 'web') {
      const hardware = webHardwareZoom.current;
      if (webDigitalZoomActiveRef.current || !hardware) {
        setWebDigitalZoomActive(true);
        setWebDigitalZoom(factor);
        return;
      }
      const track = webStreamRef.current?.getVideoTracks()[0];
      if (!track || hardwareZoomBusy.current) return;
      hardwareZoomBusy.current = true;
      const value = Math.min(hardware.max, Math.max(hardware.min, hardware.base * factor));
      void track.applyConstraints({ advanced: [{ zoom: value }] } as any)
        .catch(() => {})
        .finally(() => { hardwareZoomBusy.current = false; });
      return;
    }
    setZoom(nativeZoomForFactor(factor));
  };

  /** Each shot starts at 1x, so a zoom chosen for one shot never carries into the next. */
  const resetZoom = () => {
    const one = zoomOptions.find((option) => option.label === '1x');
    if (one) { void selectZoom(one); return; }
    zoomFactorRef.current = 1;
    setSelectedZoomLabel('1x');
    setWebDigitalZoom(1);
    setZoom(0);
  };
  const resetZoomRef = useRef(resetZoom);
  resetZoomRef.current = resetZoom;
  const zoomShot = useRef(shotIndex);
  useEffect(() => {
    if (zoomShot.current === shotIndex) return;
    zoomShot.current = shotIndex;
    resetZoomRef.current();
  }, [shotIndex]);

  const setZoomFactorRef = useRef(setZoomFactor);
  setZoomFactorRef.current = setZoomFactor;
  // Trackpad pinch on desktop browsers: ctrl + wheel. Stop the page itself from zooming.
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const node = rootRef.current as unknown as HTMLElement | null;
    if (!node?.addEventListener) return;
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return;
      event.preventDefault();
      setZoomFactorRef.current(wheelZoomFactor(zoomFactorRef.current, event.deltaY, MIN_ZOOM_FACTOR, maxZoomFactor()));
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, [webStream]);

  const pinchHandlers = {
    onStartShouldSetResponderCapture: (event: any) => (event.nativeEvent.touches?.length ?? 0) >= 2,
    onMoveShouldSetResponderCapture: (event: any) => (event.nativeEvent.touches?.length ?? 0) >= 2,
    onResponderGrant: (event: any) => {
      const distance = touchDistance(event.nativeEvent.touches);
      pinchStart.current = distance ? { distance, factor: zoomFactorRef.current } : null;
    },
    onResponderMove: (event: any) => {
      const distance = touchDistance(event.nativeEvent.touches);
      if (!distance) return;
      if (!pinchStart.current) { pinchStart.current = { distance, factor: zoomFactorRef.current }; return; }
      setZoomFactor(pinchZoomFactor(pinchStart.current.factor, pinchStart.current.distance, distance, MIN_ZOOM_FACTOR, maxZoomFactor()));
    },
    onResponderRelease: () => { pinchStart.current = null; },
    onResponderTerminate: () => { pinchStart.current = null; },
    onResponderTerminationRequest: () => false,
  };

  const prepareVideoCamera = () => {
    if (nativeModeRef.current === 'video' && cameraReady) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        nativeModeReady.current = null;
        reject(new Error('The camera could not switch to video. Please try again.'));
      }, 10_000);
      nativeModeReady.current = () => {
        clearTimeout(timer);
        nativeModeReady.current = null;
        resolve();
      };
      setCameraReady(false);
      nativeModeRef.current = 'video';
      setNativeMode('video');
    });
  };

  const captureFrame = useCallback(async () => {
    if (Platform.OS === 'web') {
      const video = webVideoRef.current;
      if (!video || !video.videoWidth || !video.videoHeight) {
        throw new Error('Wait for the camera preview to become ready, then try again.');
      }
      const scale = Math.min(1, 512 / video.videoWidth);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Could not capture a frame from the camera.');
      drawCameraFrame(context, video, canvas.width, canvas.height,
        webDigitalZoomActiveRef.current ? webDigitalZoomRef.current : 1);
      return canvas.toDataURL('image/jpeg', 0.4).split(',', 2)[1];
    }
    if (nativeFrameCapture.current) return nativeFrameCapture.current;
    const capture = (async () => {
      const photo = await cameraRef.current?.takePictureAsync({ quality: 0.4, skipProcessing: true });
      if (!photo?.uri) throw new Error('Could not capture a frame from the camera.');
      const frame = await manipulateAsync(photo.uri, [{ resize: { width: 512 } }], {
        compress: 0.6, format: SaveFormat.JPEG, base64: true,
      });
      if (!frame.base64) throw new Error('Could not prepare the camera frame.');
      return frame.base64;
    })();
    nativeFrameCapture.current = capture;
    try {
      return await capture;
    } finally {
      if (nativeFrameCapture.current === capture) nativeFrameCapture.current = null;
    }
  }, []);

  // Ask the vision model to direct the current frame, not just the storyboard text.
  const requestDirection = useCallback(async () => {
    if (!id || !shotObj || !cameraReady || (Platform.OS !== 'web' && !cameraRef.current) || directionPending.current) return;
    directionPending.current = true;
    setDirectionBusy(true);
    try {
      const imageBase64 = await captureFrame();
      const r = await api.director(id, shotIndex, imageBase64);
      if (shotIndexRef.current === shotIndex) {
        setInstruction(r);
        setCameraError(null);
      }
    } catch (e: any) {
      if (shotIndexRef.current === shotIndex) {
        setInstruction({ command: 'hold_steady', message: compactInstruction(shotObj, 'Hold steady'), confidence: 0, ready: false, personalized: false });
        if (e.message?.includes('not configured') || e.message?.includes('not connected')) setCameraError(e.message);
      }
    } finally {
      directionPending.current = false;
      setDirectionBusy(false);
    }
  }, [id, shotIndex, shotObj, cameraReady, captureFrame]);

  // Give one frame-specific direction automatically when each shot is ready.
  // The refresh control remains available for another direction without polling Gemini.
  useEffect(() => {
    if (!id || !shotObj || !cameraReady || directionPending.current) return;
    const key = `${id}:${shotIndex}`;
    if (autoDirectedShot.current === key) return;
    autoDirectedShot.current = key;
    void requestDirection();
  }, [id, shotIndex, shotObj, cameraReady, directionBusy, requestDirection]);

  useEffect(() => {
    setInstruction(null);
  }, [id, shotIndex]);

  const targetDur = shotObj?.duration_seconds || 3;

  useEffect(() => {
    const previous = (project?.clips || []).find((clip: any) => clip.shot_index === shotIndex);
    setBrightness(Math.max(-0.5, Math.min(0.5, Number(previous?.brightness) || 0)));
  }, [project?.clips, shotIndex]);

  const toggleFlash = async () => {
    if (flash === 'on') {
      if (Platform.OS === 'web') {
        const track = webStreamRef.current?.getVideoTracks()[0];
        try { await track?.applyConstraints({ advanced: [{ torch: false }] } as any); } catch { /* best effort */ }
      }
      setFlash('off');
      return;
    }
    if (Platform.OS === 'web') {
      const track = webStreamRef.current?.getVideoTracks()[0] as (MediaStreamTrack & { getCapabilities?: () => any }) | undefined;
      if (!track || (track as any).getCapabilities?.()?.torch !== true) {
        setCameraError(t('camera_movement_unavailable'));
        return;
      }
      try {
        await track.applyConstraints({ advanced: [{ torch: true }] } as any);
        setCameraError(null);
        setFlash('on');
      } catch {
        setCameraError(t('camera_movement_unavailable'));
      }
      return;
    }
    setFlash('on');
  };

  const startTimer = () => {
    clipStart.current = Date.now();
    logBeta('recording', 'started');
    setRecording(true);
    setRecSeconds(0);
    recTimer.current = setInterval(() => {
      const elapsed = (Date.now() - clipStart.current) / 1000;
      setRecSeconds(elapsed);
      if (elapsed >= targetDur) void stopRec();
    }, 100);
  };

  // On the web, ask for the microphone before the countdown, so the browser's
  // permission prompt never silently holds up a take that the user thinks started.
  const ensureMicrophone = async () => {
    if (Platform.OS !== 'web' || typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;
    const live = webAudioStreamRef.current?.getAudioTracks().filter((track) => track.readyState === 'live') || [];
    if (live.length) return;
    setWaitingMic(true);
    try {
      webAudioStreamRef.current = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch {
      setCameraError('Microphone access is off. Recording will continue without sound.');
    } finally {
      setWaitingMic(false);
    }
  };

  const onRecordPress = async () => {
    if (recording || countdown !== null || waitingMic) return;
    if (cameraReady) await ensureMicrophone();
    if (!countdownOn || !cameraReady) { void startRec(); return; }
    setCameraError(null);
    setBrightnessOpen(false);
    let remaining = 3;
    setCountdown(remaining);
    countdownTimer.current = setInterval(() => {
      remaining -= 1;
      if (remaining <= 0) {
        cancelCountdown();
        void startRec();
      } else {
        setCountdown(remaining);
      }
    }, 1000);
  };

  const startRec = async () => {
    if (recording) return;
    recordedDirection.current = instruction?.personalized && instruction.message
      ? { shotIndex, message: instruction.message } : null;
    setCameraError(null);
    setBrightnessOpen(false);
    if (!cameraReady) {
      setCameraError('Camera is still starting. Wait for the preview, then try again.');
      return;
    }
    if (Platform.OS === 'web') {
      try {
        const cameraStream = webStreamRef.current;
        if (!cameraStream?.getVideoTracks().some((track) => track.readyState === 'live')) {
          throw new Error('The camera is not ready. Reopen the live camera and try again.');
        }
        if (typeof MediaRecorder === 'undefined') {
          throw new Error('Video recording is not supported by this browser. Try a current version of Safari or Chrome.');
        }
        const video = webVideoRef.current;
        let recordingVideoTracks = cameraStream.getVideoTracks();
        // Record through a canvas whenever zoom is digital (even at 1x), so zooming
        // during the take changes the recorded picture as well as the preview.
        const canvasRecording = !!video?.videoWidth && !!video.videoHeight && typeof HTMLCanvasElement !== 'undefined'
          && !!HTMLCanvasElement.prototype.captureStream;
        if (webDigitalZoomActiveRef.current && !canvasRecording && webDigitalZoomRef.current > 1) {
          throw new Error('This browser cannot record with digital zoom. Choose 1x and try again.');
        }
        let captureFps: number | null = null;
        let frameDriver: string | null = null;
        if (webDigitalZoomActiveRef.current && canvasRecording && video) {
          const canvas = document.createElement('canvas');
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const context = canvas.getContext('2d');
          if (!context) throw new Error('The browser could not prepare the zoomed video.');
          // Draw each camera frame exactly once, at the camera's own timing, and
          // capture the canvas at the camera's actual frame rate.
          const loop = startVideoFrameLoop(video as any, () => {
            drawCameraFrame(context, video, canvas.width, canvas.height, webDigitalZoomRef.current);
          });
          webDigitalZoomLoopRef.current = loop.stop;
          frameDriver = loop.usesVideoFrameCallback ? 'requestVideoFrameCallback' : 'requestAnimationFrame';
          captureFps = captureFrameRateFor(cameraStream.getVideoTracks()[0]?.getSettings?.());
          const zoomStream = canvas.captureStream(captureFps);
          webDigitalZoomStreamRef.current = zoomStream;
          recordingVideoTracks = zoomStream.getVideoTracks();
        }
        const usingCanvas = !!webDigitalZoomStreamRef.current;
        console.info('[camera] recording start', {
          hardwareZoom: !!webHardwareZoom.current,
          hardwareZoomRange: webHardwareZoom.current,
          canvasRecording: usingCanvas,
          ...(usingCanvas ? {
            canvasSize: `${video?.videoWidth}x${video?.videoHeight}`,
            captureFps,
            frameDriver,
          } : {}),
        });
        // Ask for microphone access only when recording. A microphone denial must
        // never prevent a user from seeing the camera preview.
        let audioTracks: MediaStreamTrack[] = [];
        try {
          const live = webAudioStreamRef.current?.getAudioTracks().filter((track) => track.readyState === 'live') || [];
          if (!live.length) {
            setWaitingMic(true);
            webAudioStreamRef.current = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          }
          audioTracks = webAudioStreamRef.current!.getAudioTracks();
        } catch {
          setCameraError('Microphone access is off. Recording will continue without sound.');
        }
        setWaitingMic(false);
        const recordingStream = new MediaStream([
          ...recordingVideoTracks,
          ...audioTracks,
        ]);
        const mimeType = pickMimeType();
        const recorder = new MediaRecorder(recordingStream, {
          ...(mimeType ? { mimeType } : {}),
          videoBitsPerSecond: 10_000_000,
          audioBitsPerSecond: 128_000,
        });
        webChunksRef.current = [];
        const completed = new Promise<RecordedVideo>((resolve, reject) => {
          recorder.ondataavailable = (event) => {
            if (event.data.size) webChunksRef.current.push(event.data);
          };
          recorder.onerror = (event) => reject((event as any).error || new Error('The browser could not record this clip.'));
          recorder.onstop = () => {
            const type = recorder.mimeType || mimeType || 'video/webm';
            const blob = new Blob(webChunksRef.current, { type });
            if (!blob.size) reject(new Error('The camera produced an empty video. Try recording again.'));
            else resolve({ blob, mimeType: type });
          };
        });
        webRecorderRef.current = recorder;
        recordingPromise.current = completed;
        recorder.start(250);
        startTimer();
      } catch (e: any) {
        webDigitalZoomLoopRef.current?.();
        webDigitalZoomLoopRef.current = null;
        webDigitalZoomStreamRef.current?.getTracks().forEach((track) => track.stop());
        webDigitalZoomStreamRef.current = null;
        webAudioStreamRef.current?.getTracks().forEach((track) => track.stop());
        webAudioStreamRef.current = null;
        recordingPromise.current = null;
        setCameraError(e.message || 'Could not start the camera recording.');
      }
      return;
    }
    try {
      let currentMicPermission = micPermission;
      if (!currentMicPermission?.granted) {
        currentMicPermission = await requestMicPermission();
      }
      if (!currentMicPermission.granted) {
        setCameraError('Allow microphone access in Android Settings to record video with sound.');
        return;
      }
      if (!cameraRef.current) throw new Error('Camera is not ready. Wait for the preview, then try again.');
      if (nativeFrameCapture.current) await nativeFrameCapture.current.catch(() => {});
      await prepareVideoCamera();
      recordingFrame.current = null;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
      const recordingOptions = Platform.OS === 'ios'
        ? { maxDuration: Math.max(1, Math.ceil(targetDur)), codec: 'avc1' as const }
        : { maxDuration: Math.max(1, Math.ceil(targetDur)) };
      const nextRecording = cameraRef.current?.recordAsync(recordingOptions);
      if (!nextRecording) throw new Error('Camera is not ready. Try again in a moment.');
      recordingPromise.current = nextRecording;
      void nextRecording.catch((error: any) => {
        if (recordingPromise.current !== nextRecording || stoppingRecording.current) return;
        if (recTimer.current) { clearInterval(recTimer.current); recTimer.current = null; }
        recordingPromise.current = null;
        recordingFrame.current = null;
        setRecording(false);
        setCameraError(error?.message || 'Android could not start video recording. Check camera and microphone access in Settings, then try again.');
      });
      startTimer();
    } catch (e: any) {
      recordingPromise.current = null;
      recordingFrame.current = null;
      setCameraError(e?.message || 'Could not start the camera recording. Check camera and microphone access in Android Settings.');
    }
  };

  const stopRec = async () => {
    if (stoppingRecording.current || !recordingPromise.current) return;
    stoppingRecording.current = true;
    let captured = false;
    if (recTimer.current) { clearInterval(recTimer.current); recTimer.current = null; }
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setAnalyzing(true);
    try {
      if (Platform.OS === 'web') {
        const recorder = webRecorderRef.current;
        if (!recorder || recorder.state === 'inactive') throw new Error('The browser recording is not active. Try again.');
        recorder.stop();
      } else {
        cameraRef.current?.stopRecording();
      }
      const dur = Math.max(0.1, (Date.now() - clipStart.current) / 1000);
      const recorded = await recordingPromise.current;
      if (!recorded?.uri && !recorded?.blob) throw new Error('The camera did not return a video file.');
      captured = true;
      logBeta('recording', 'completed');
      let frameBase64 = Platform.OS === 'web' ? await captureFrame() : recordingFrame.current;
      if (!frameBase64 && Platform.OS !== 'web' && recorded.uri) {
        try {
          const thumbnail = await VideoThumbnails.getThumbnailAsync(recorded.uri, { time: 500, quality: 0.6 });
          frameBase64 = await FileSystem.readAsStringAsync(thumbnail.uri, { encoding: FileSystem.EncodingType.Base64 });
        } catch (error) {
          console.warn('Could not make a review frame from the recorded clip:', error);
        }
      }
      openReview(recorded, dur, frameBase64 || '');
    } catch (e) {
      if (!captured) logBeta('recording', 'failed');
      console.warn('Recording or upload failed:', e);
      setCameraError(e instanceof Error ? e.message : 'Could not save this clip. Please try again.');
    } finally {
      recordingPromise.current = null;
      recordingFrame.current = null;
      webRecorderRef.current = null;
      webDigitalZoomLoopRef.current?.();
      webDigitalZoomLoopRef.current = null;
      webDigitalZoomStreamRef.current?.getTracks().forEach((track) => track.stop());
      webDigitalZoomStreamRef.current = null;
      webAudioStreamRef.current?.getTracks().forEach((track) => track.stop());
      webAudioStreamRef.current = null;
      stoppingRecording.current = false;
      setRecording(false);
      if (Platform.OS !== 'web') {
        setCameraReady(false);
        nativeModeRef.current = 'picture';
        setNativeMode('picture');
      }
      setAnalyzing(false);
    }
  };

  const updateReview = (token: number, patch: Partial<ReviewState>) => {
    setReview((current) => current && current.token === token ? { ...current, ...patch } : current);
  };

  // Saves the final rating onto the clip once both the upload and the rating are done.
  const storeTakeQuality = (take: ReviewTake) => {
    if (!id || take.stored || !take.clipId || !take.finalQuality) return;
    take.stored = true;
    const clipId = take.clipId;
    const quality = take.finalQuality;
    // `kept` is read when the write runs, so a Keep pressed while the AI was still rating wins.
    take.writes = take.writes
      .then(() => api.storeClipQuality(id, take.shotIndex, clipId, quality, { kept: take.kept }))
      .then((latest) => { if (latest && reviewTake.current === take) setProject(latest); })
      .catch((error) => console.warn('Could not save the clip rating:', error));
  };

  /** Keep always marks the shot as captured, even if the AI suggested a retake. */
  const keepTake = (take: ReviewTake | null) => {
    if (!id || !take || take.kept) return;
    take.kept = true;
    take.writes = take.writes
      .then(() => api.keepShot(id, take.shotIndex))
      .catch((error) => console.warn('Could not mark the shot as captured:', error));
  };

  const saveTake = (take: ReviewTake) => {
    if (!id) return Promise.resolve(null);
    updateReview(take.token, { saving: true, saveError: null });
    const promise = api.saveClip(id, take.shotIndex, take.poster, take.durationSeconds, take.video, take.brightness, PENDING_CLIP_QUALITY)
      .then((saved): SavedClip => {
        take.clipId = saved.clip_id;
        if (reviewTake.current === take) {
          setProject(saved.project);
          updateReview(take.token, { saving: false });
        }
        storeTakeQuality(take);
        // The browser camera cannot use the phone's own stabilizer, so steady the take on
        // the server in the background. The original is kept; the editor can switch back.
        if (Platform.OS === 'web') {
          void api.stabilizeClip(id, saved.clip_id)
            .then((updated) => { if (updated && reviewTake.current === take) setProject(updated); })
            .catch((error) => console.warn('Could not stabilize the clip:', error));
        }
        return saved;
      })
      .catch((error: any): null => {
        console.warn('Clip upload failed:', error);
        updateReview(take.token, { saving: false, saveError: error?.message || t('clip_save_failed') });
        return null;
      });
    reviewSave.current = promise;
    return promise;
  };

  const deviceRating = (local: LocalRating): ClipReviewRating => ({
    overall_score: local.overall_score,
    blur_score: local.sharpness_score,
    exposure_score: local.exposure_score,
    stability_score: local.stability_score,
    recommendation: local.recommendation,
    tips: local.issues.map((code) => t(`tip_${code}`)).slice(0, 2),
  });

  // Two-stage rating: an instant on-device score, then the AI's framing review.
  const rateTake = async (take: ReviewTake) => {
    const movement = project?.storyboard?.[take.shotIndex]?.camera_movement;
    let local: LocalRating | null = null;
    let frames: string[] = [];
    try {
      const sampled = await sampleClip(take.video, take.durationSeconds);
      local = rateClipLocally(sampled.frames, movement);
      frames = sampled.reviewFrames;
      console.info(`Clip rated on device in ${sampled.elapsedMs}ms from ${sampled.frames.length} frames`);
    } catch (error) {
      console.warn('On-device clip rating failed:', error);
    }
    if (!frames.length && take.poster) frames = [take.poster];
    updateReview(take.token, local
      ? { stage: 'device', rating: deviceRating(local), aiPending: frames.length > 0 }
      : { stage: frames.length ? 'measuring' : 'unavailable', aiPending: frames.length > 0 });

    let rating: ClipReviewRating | null = local ? deviceRating(local) : null;
    let stage: ReviewStage = local ? 'device' : 'unavailable';
    if (frames.length && id) {
      try {
        const ai = await api.reviewClip(id, take.shotIndex, {
          frames,
          duration_seconds: take.durationSeconds,
          brightness: take.brightness,
          director_instruction: take.directorInstruction || undefined,
          local_rating: local ? {
            sharpness_score: local.sharpness_score, exposure_score: local.exposure_score,
            stability_score: local.stability_score, issues: local.issues, metrics: local.metrics,
          } : undefined,
        });
        if (ai?.review_available) {
          rating = { ...ai, tips: ai.tips?.length ? ai.tips : rating?.tips || [] };
          stage = 'ai';
        }
      } catch (error) {
        console.warn('AI clip review failed:', error);
      }
    }
    updateReview(take.token, { stage, rating, aiPending: false });
    take.finalQuality = rating
      ? { ...rating, issues: rating.tips || [], review_available: true, review_pending: false, rated_by: stage, device_metrics: local?.metrics || null }
      : { ...PENDING_CLIP_QUALITY, review_pending: false, reason: 'Clip saved. Automatic review is unavailable right now.' };
    storeTakeQuality(take);
  };

  // Show the clip full screen straight away; upload and rating run behind it.
  const openReview = (video: RecordedVideo, durationSeconds: number, poster: string) => {
    if (!id) return;
    const source = video.blob ? URL.createObjectURL(video.blob) : video.uri;
    if (!source) {
      setCameraError('The camera did not return a video file.');
      return;
    }
    releaseReviewSource();
    if (video.blob) reviewObjectUrl.current = source;
    const token = reviewToken.current + 1;
    reviewToken.current = token;
    const take: ReviewTake = {
      token, video, durationSeconds, poster, shotIndex, brightness,
      clipId: null, finalQuality: null, stored: false, kept: false, writes: Promise.resolve(),
      directorInstruction: recordedDirection.current?.shotIndex === shotIndex ? recordedDirection.current.message : null,
    };
    recordedDirection.current = null;
    reviewTake.current = take;
    setReview({
      token, shotIndex, source, rating: null, stage: 'measuring',
      aiPending: false, saving: true, saveError: null,
    });
    void saveTake(take);
    void rateTake(take);
  };

  const releaseReviewSource = () => {
    const url = reviewObjectUrl.current;
    reviewObjectUrl.current = null;
    if (url && typeof URL !== 'undefined') URL.revokeObjectURL(url);
  };

  const closeReview = () => {
    setReview(null);
    releaseReviewSource();
    reviewTake.current = null;
    reviewSave.current = null;
  };

  // Free the local clip copy if the screen closes during a review.
  useEffect(() => () => {
    const url = reviewObjectUrl.current;
    if (url && typeof URL !== 'undefined') URL.revokeObjectURL(url);
  }, []);

  const goToNextShot = (latestProject: any) => {
    if (!id) return;
    const afterCurrent = nextUnfilmedShotIndex(latestProject?.storyboard || [], latestProject?.clips || [], shotIndex);
    if (afterCurrent >= 0) {
      shotIndexRef.current = afterCurrent;
      setShotIndex(afterCurrent);
      setCameraError(null);
      return;
    }
    router.replace({
      pathname: '/project/[id]/export',
      params: { id, ...(editorRetake ? { clip: String(shotIndex) } : {}) },
    });
  };

  // Keep and "Edit this clip" only wait for the upload (if it is still running), never for the AI.
  const finishReview = async (action: 'keep' | 'edit') => {
    if (!id || reviewAction) return;
    setReviewAction(action);
    const saved = await reviewSave.current;
    setReviewAction(null);
    if (!saved) return;
    const reviewedShot = shotIndex;
    keepTake(reviewTake.current);
    closeReview();
    if (action === 'keep') {
      // Accept the take and move to the next unfilmed shot, or finish on the last one.
      goToNextShot(saved.project);
      return;
    }
    const upcoming = nextUnfilmedShotIndex(saved.project?.storyboard || [], saved.project?.clips || [], reviewedShot);
    const editClip = { pathname: '/project/[id]/export' as const, params: { id, clip: String(reviewedShot) } };
    if (upcoming < 0) {
      router.replace(editClip);
      return;
    }
    // Coming back from the editor resumes at the next unfilmed shot.
    shotIndexRef.current = upcoming;
    setShotIndex(upcoming);
    router.push(editClip);
  };

  const retake = async () => {
    if (reviewAction) return;
    const pendingSave = reviewSave.current;
    const retakeShot = shotIndex;
    closeReview();
    if (!id || !pendingSave) return;
    // Remove the discarded take once its upload has finished; recording waits until then.
    setDiscarding(true);
    try {
      const saved = await pendingSave;
      if (saved) {
        await api.retakeShot(id, retakeShot);
        setProject(await api.getProject(id));
      }
    } catch (e: any) {
      setCameraError(e.message || 'Could not remove the previous take.');
    } finally {
      setDiscarding(false);
    }
  };

  if ((Platform.OS !== 'web' && !permission) || (Platform.OS === 'web' && !webStream && !review && (webPermission === 'checking' || webAutoOpening))) {
    return (
      <View style={[styles.root, styles.center]} testID="camera-permission-loading">
        <SafeAreaView style={styles.permHeader} edges={['top']}>
          <Pressable style={styles.iconBtn} onPress={goBack} accessibilityRole="button" accessibilityLabel={t('go_back')} testID="camera-permission-back">
            <Ionicons name="chevron-back" size={22} color={theme.color.onVideo} />
          </Pressable>
        </SafeAreaView>
        <ActivityIndicator color={theme.color.brand} />
        <Text style={styles.permSub}>Starting camera…</Text>
      </View>
    );
  }
  const needsPermission = Platform.OS === 'web'
    ? !webStream && !review
    : !permission?.granted;
  const webCameraNeedsHttps = Platform.OS === 'web'
    && typeof window !== 'undefined' && !window.isSecureContext;
  if (needsPermission) {
    return (
      <View style={[styles.root, styles.center]} testID="camera-permission-screen">
        <SafeAreaView style={styles.permHeader} edges={['top']}>
          <Pressable style={styles.iconBtn} onPress={goBack} accessibilityRole="button" accessibilityLabel={t('go_back')} testID="camera-permission-back">
            <Ionicons name="chevron-back" size={22} color={theme.color.onVideo} />
          </Pressable>
        </SafeAreaView>
        <Ionicons name="videocam-outline" size={48} color={theme.color.onSurface2} />
        <Text style={styles.permTitle}>Camera access needed</Text>
        <Text style={styles.permSub}>{webCameraNeedsHttps
          ? t('camera_https_copy')
          : Platform.OS === 'web' && webPermission === 'denied'
            ? 'Camera access is blocked for this site. Allow the camera in your browser’s site settings, then try again.'
          : Platform.OS === 'web'
            ? 'Allow camera access to frame your shot. Microphone access is requested only when you start recording.'
            : 'Allow camera access to frame and record your shot. Microphone access is requested when recording starts.'}</Text>
        {cameraError && <Text style={styles.cameraError}>{cameraError}</Text>}
        {analyzing && <ActivityIndicator color={theme.color.brand} />}
        <Pressable style={[styles.permBtn, analyzing && { opacity: 0.5 }]} disabled={analyzing} onPress={async () => {
          if (Platform.OS === 'web') {
            if (webCameraNeedsHttps) {
              choosePhoneVideo();
              return;
            }
            try { await openWebCamera(facing); }
            catch (e: any) { setCameraError(e.message || 'Could not open the camera. Check browser camera permission and try again.'); }
            return;
          }
          if (!permission?.granted) await requestPermission();
        }} testID="camera-grant-permission">
          <Text style={styles.permBtnText}>{Platform.OS !== 'web'
            ? t('grant_access') : webCameraNeedsHttps ? t('record_or_choose_video') : t('open_live_camera')}</Text>
        </Pressable>
        {Platform.OS === 'web' && !webCameraNeedsHttps && (
          <Pressable style={[styles.permBtn, styles.permBtnSecondary, analyzing && { opacity: 0.5 }]}
            disabled={analyzing} onPress={choosePhoneVideo} testID="camera-choose-phone-video">
            <Text style={styles.permBtnText}>{t('record_or_choose_video')}</Text>
          </Pressable>
        )}
      </View>
    );
  }

  const arrowIcon = (a: string) => {
    switch (a) {
      case 'up': case 'tilt_up': return 'arrow-up';
      case 'down': case 'tilt_down': return 'arrow-down';
      case 'left': case 'move_left': return 'arrow-back';
      case 'right': case 'move_right': return 'arrow-forward';
      case 'forward': case 'move_forward': return 'arrow-up-circle';
      case 'back': case 'move_backward': return 'arrow-down-circle';
      case 'rotate_cw': case 'rotate_ccw': return 'refresh';
      case 'ready_to_record': return 'checkmark-circle';
      case 'hold_steady': return 'pause-circle-outline';
      default: return 'hand-left-outline';
    }
  };
  const currentMovement = String(shotObj?.camera_movement || 'static').toLowerCase().trim().replace(/[\s-]+/g, '_');
  const storyboardShots = project?.storyboard || [];
  const upcomingShot = nextUnfilmedShotIndex(storyboardShots, project?.clips || [], shotIndex);
  const hasUpcomingShot = upcomingShot >= 0;
  const movementLabel = ['static', 'pan_left', 'pan_right', 'tilt_up', 'tilt_down', 'dolly_in', 'dolly_out', 'tracking', 'orbit', 'reveal', 'handheld'].includes(currentMovement)
    ? t(`move_${currentMovement}`) : t('hold_camera_steady');
  const shotInstruction = compactInstruction(shotObj, movementLabel);

  return (
    <View ref={rootRef} style={styles.root} testID="director-camera-screen" {...(review ? {} : pinchHandlers)}>
      {Platform.OS === 'web'
        ? webStream ? <View style={styles.previewClip} pointerEvents="none">{createElement('video' as any, {
          ref: (element: HTMLVideoElement | null) => { webVideoRef.current = element; },
          autoPlay: true,
          muted: true,
          playsInline: true,
          'aria-label': t('live_camera'),
          style: {
            position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover',
            display: 'block', backgroundColor: theme.color.black,
            transform: `${facing === 'front' ? 'scaleX(-1) ' : ''}${webDigitalZoomActive && webDigitalZoom > 1 ? `scale(${webDigitalZoom})` : ''}`.trim() || undefined,
            transformOrigin: 'center center',
            filter: `brightness(${Math.max(0.5, Math.min(1.5, 1 + brightness))})`,
          },
        })}</View> : (
          <View style={[StyleSheet.absoluteFill, styles.videoFilePreview]}>
            <Ionicons name="videocam-outline" size={44} color={theme.color.onSurface2} />
            <Text style={styles.videoFilePreviewText}>{t('phone_camera_clip_ready')}</Text>
          </View>
        )
        : <CameraView
          ref={cameraRef}
          style={StyleSheet.absoluteFill}
          mode={nativeMode}
          mute={false}
          videoQuality="1080p"
          videoStabilizationMode={mode === 'cinematic' ? 'cinematic' : 'standard'}
          onCameraReady={() => { void onNativeCameraReady(); }}
          facing={facing}
          flash={flash}
          zoom={zoom}
          selectedLens={selectedLens}
          enableTorch={flash === 'on' && facing === 'back'}
        />}
      {!review && !cameraReady && (Platform.OS !== 'web' || !!webStream) && (
        <View style={styles.cameraLoadingOverlay} testID="camera-preview-loading">
          <ActivityIndicator size="large" color={theme.color.brand} />
          <Text style={styles.cameraLoadingText}>{cameraError || 'Connecting to camera preview…'}</Text>
          {Platform.OS === 'web' && !!webStream && (
            <Pressable
              style={styles.reopenCameraButton}
              onPress={() => { void openWebCamera(facing).catch((error: any) => setCameraError(error.message || 'Could not reopen the camera.')); }}
              testID="camera-reopen-preview"
            >
              <Ionicons name="refresh" size={16} color={theme.color.onVideo} />
              <Text style={styles.reopenCameraText}>Reopen camera</Text>
            </Pressable>
          )}
        </View>
      )}
      {Platform.OS !== 'web' && brightness !== 0 && (
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: brightness > 0 ? theme.color.onVideo : theme.color.black, opacity: Math.min(0.5, Math.abs(brightness)) }]} />
      )}
      {grid && (
        <>
          <View style={styles.gridV} pointerEvents="none" />
          <View style={styles.gridV2} pointerEvents="none" />
          <View style={styles.gridH} pointerEvents="none" />
          <View style={styles.gridH2} pointerEvents="none" />
        </>
      )}
      <SafeAreaView style={{ flex: 1 }}>
        {/* Top: shot info */}
        <View style={styles.topRow}>
          <Pressable style={styles.iconBtn} onPress={goBack} testID="camera-back" accessibilityRole="button" accessibilityLabel="Close">
            <Ionicons name="close" size={22} color={theme.color.onVideo} />
          </Pressable>
          <View style={styles.shotPill}>
            <BlurView tint="dark" intensity={50} style={StyleSheet.absoluteFill} />
            <Text style={styles.shotPillLabel}>{t('shot_counter').replace('{current}', String(shotIndex + 1)).replace('{total}', String(project?.storyboard?.length || '-'))}</Text>
            <Text style={styles.shotPillTitle} numberOfLines={1}>{shotObj?.title || ''}</Text>
          </View>
          <View style={{ width: 40 }} />
        </View>

        {/* AI instruction */}
        {!review && (
          <View style={styles.instrWrap}>
            <BlurView tint="dark" intensity={50} style={StyleSheet.absoluteFill} />
            {directionBusy ? <ActivityIndicator color={theme.color.brand} /> : (
              <Ionicons
                name={instruction?.ready ? 'checkmark-circle' : arrowIcon((instruction?.personalized === false ? undefined : instruction?.command) || movementArrow(shotObj?.camera_movement)) as any}
                size={26}
                color={instruction?.ready ? theme.color.success : theme.color.brand}
              />
            )}
            <View style={styles.instrCopy}>
              <Text style={styles.instrLabel}>{instruction?.personalized === false ? t('shot_plan') : t('live_director')}</Text>
              <Text style={styles.instrText} numberOfLines={3} adjustsFontSizeToFit minimumFontScale={0.8}>
                {instruction?.message || shotInstruction || (directionBusy ? t('director_checking') : '')}
              </Text>
            </View>
            <Pressable onPress={requestDirection} disabled={directionBusy || recording} accessibilityLabel={t('director_refresh')} testID="camera-refresh-direction">
              <Ionicons name="refresh" size={20} color={directionBusy ? theme.color.onSurface3 : theme.color.onVideo} />
            </Pressable>
          </View>
        )}

        {waitingMic && (
          <View style={styles.countdownWrap} pointerEvents="none" testID="camera-waiting-mic">
            <Ionicons name="mic" size={44} color={theme.color.onVideo} />
            <Text style={styles.countdownHint}>{t('allow_microphone')}</Text>
          </View>
        )}

        {countdown !== null && (
          <View style={styles.countdownWrap} pointerEvents="none" testID="camera-countdown">
            <Text style={styles.countdownText}>{countdown}</Text>
            <Text style={styles.countdownHint}>{t('countdown_hint')}</Text>
          </View>
        )}

        {!review && <MovementGuide movement={shotObj?.camera_movement || 'static'} label={t('move_guide')} movementLabel={movementLabel} />}

        {/* Right-side quick controls */}
        {!review && !recording && countdown === null && (
          <View style={styles.sideCol}>
            <IconChip label={t('countdown_3s')} on={countdownOn} icon="timer-outline"
              onPress={() => setCountdownOn((value) => !value)} testID="cam-countdown" />
            <IconChip label={t('grid')} on={grid} icon="grid-outline" onPress={() => setGrid((v) => !v)} testID="cam-grid" />
            <IconChip icon={flash === 'on' ? 'flash' : 'flash-off'} on={flash !== 'off'}
              label={t('flashlight')} onPress={() => void toggleFlash()} testID="cam-flash" />
            <IconChip icon={facing === 'back' ? 'camera-reverse-outline' : 'camera-reverse'} label={t('flip_camera')} on={false}
              onPress={() => {
                const nextFacing = facing === 'back' ? 'front' : 'back';
                setFacing(nextFacing);
                setFlash('off');
                setSelectedLens(undefined);
                setSelectedZoomLabel('1x');
                setZoom(0);
                nativeLensFacing.current = null;
                if (Platform.OS !== 'web') setNativeZoomOptions(Platform.OS === 'ios' ? [] : ANDROID_ZOOM_OPTIONS);
                if (Platform.OS === 'web') void openWebCamera(nextFacing).catch((e: any) => setCameraError(e.message));
              }} testID="cam-flip" />
            <IconChip icon="sunny-outline" label={t('brightness')} on={brightnessOpen}
              onPress={() => setBrightnessOpen((value) => !value)} testID="cam-brightness" />
            {brightnessOpen && (
              <View style={styles.brightnessPopover}>
                <View style={styles.brightnessPopoverHeading}>
                  <Ionicons name="sunny-outline" size={16} color={theme.color.onVideo} />
                  <Text style={styles.brightnessLabel}>{t('brightness')}</Text>
                </View>
                <View style={styles.brightnessAdjustRow}>
                  <Pressable accessibilityRole="button" accessibilityLabel={t('brightness_down')}
                    onPress={() => setBrightness((value) => Math.max(-0.5, Math.round((value - 0.05) * 100) / 100))}
                    style={styles.brightnessButton} testID="cam-brightness-down">
                    <Ionicons name="remove" size={17} color={theme.color.onVideo} />
                  </Pressable>
                  <Text style={styles.brightnessValue}>{Math.round(brightness * 100)}%</Text>
                  <Pressable accessibilityRole="button" accessibilityLabel={t('brightness_up')}
                    onPress={() => setBrightness((value) => Math.min(0.5, Math.round((value + 0.05) * 100) / 100))}
                    style={styles.brightnessButton} testID="cam-brightness-up">
                    <Ionicons name="add" size={17} color={theme.color.onVideo} />
                  </Pressable>
                </View>
              </View>
            )}
          </View>
        )}

        {/* Zoom slider */}
        {/* Stays visible while recording: zoom changes are applied live to the take. */}
        {!review && cameraReady && zoomOptions.length > 0 && (
          <View style={styles.zoomBar} pointerEvents="box-none">
            {zoomOptions.map((option) => (
              <Pressable key={`${option.label}-${option.lens || option.value || option.cameraZoom}`}
                onPress={() => { void selectZoom(option); }}
                style={[styles.zoomChip, selectedZoomLabel === option.label && styles.zoomChipOn]}
                accessibilityRole="button"
                accessibilityLabel={`${t('zoom')} ${option.label}`}
                accessibilityState={{ selected: selectedZoomLabel === option.label }}
                testID={`cam-zoom-${option.label}`}>
                <Text style={[styles.zoomText, selectedZoomLabel === option.label && { color: theme.color.brand }]}>{option.label}</Text>
              </Pressable>
            ))}
            {!zoomOptions.some((option) => option.label === selectedZoomLabel) && (
              <View style={[styles.zoomChip, styles.zoomChipOn]} testID="cam-zoom-custom">
                <Text style={[styles.zoomText, { color: theme.color.brand }]}>{selectedZoomLabel}</Text>
              </View>
            )}
          </View>
        )}

        <View style={{ flex: 1 }} />

        {!review && (
          <View style={styles.recWrap}>
            {analyzing || discarding ? (
              <View style={styles.analyzing}>
                <BlurView tint="dark" intensity={50} style={StyleSheet.absoluteFill} />
                <ActivityIndicator color={theme.color.brand} />
                <Text style={styles.analyzingText}>{discarding ? t('removing_take') : t('saving_clip')}</Text>
              </View>
            ) : (
              <>
                {Platform.OS !== 'web' && (
                  <Pressable
                    onPress={() => setMode((current) => current === 'cinematic' ? 'video' : 'cinematic')}
                    style={[styles.modeChip, mode === 'cinematic' && styles.modeChipOn]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: mode === 'cinematic' }}
                    testID="cam-mode-cinematic">
                    <Ionicons name="film-outline" size={14} color={mode === 'cinematic' ? theme.color.brand : theme.color.onVideo} />
                    <Text style={[styles.modeText, mode === 'cinematic' && { color: theme.color.brand }]}>{t('stabilized_mode')}</Text>
                  </Pressable>
                )}

                <Text style={styles.timer}>{recording ? `${recSeconds.toFixed(1)}s / ${targetDur.toFixed(1)}s` : `${targetDur.toFixed(1)}s`}</Text>
                {cameraError && <Text style={styles.cameraError}>{cameraError}</Text>}
                <Pressable
                  onPress={recording ? stopRec : countdown !== null ? cancelCountdown : () => void onRecordPress()}
                  style={styles.recBtnOuter}
                  accessibilityRole="button"
                  accessibilityLabel={recording ? t('stop_recording') : countdown !== null ? t('cancel_countdown') : t('start_recording')}
                  testID="camera-record-button"
                >
                  <View style={[styles.recBtnInner, recording && styles.recBtnInnerActive]} />
                </Pressable>
                <View style={styles.progressBar}>
                  <View style={[styles.progressBarFill, { width: `${recording ? Math.min(100, (recSeconds / targetDur) * 100) : 0}%` }]} />
                </View>
              </>
            )}
          </View>
        )}
      </SafeAreaView>
      {review && (
        <ClipReview
          key={review.token}
          source={review.source}
          rating={review.rating}
          stage={review.stage}
          aiPending={review.aiPending}
          saving={review.saving}
          saveError={review.saveError}
          busyAction={reviewAction}
          shotLabel={t('shot_counter').replace('{current}', String(review.shotIndex + 1)).replace('{total}', String(storyboardShots.length || 1))}
          keepLabel={hasUpcomingShot ? t('keep') : t('finish_edit')}
          onRetake={retake}
          onKeep={() => { void finishReview('keep'); }}
          onEditClip={() => { void finishReview('edit'); }}
          onRetrySave={() => { if (reviewTake.current) void saveTake(reviewTake.current); }}
        />
      )}
    </View>
  );
}

function IconChip({ icon, on, onPress, testID, label }: { icon: keyof typeof Ionicons.glyphMap; on: boolean; onPress: () => void; testID: string; label?: string }) {
  return (
    <Pressable style={[styles.iconChip, on && styles.iconChipOn]} onPress={onPress} testID={testID}
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: on }}>
      <BlurView tint="dark" intensity={40} style={StyleSheet.absoluteFill} />
      <Ionicons name={icon} size={18} color={on ? theme.color.brand : theme.color.onVideo} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  countdownWrap: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', zIndex: 5 },
  countdownText: { fontFamily: theme.font.display, color: theme.color.onVideo, fontSize: 120, lineHeight: 132, textShadowColor: theme.color.scrim, textShadowRadius: 12 },
  countdownHint: { fontFamily: theme.font.textBold, color: theme.color.onVideo, fontSize: theme.size.base, marginTop: 4, textShadowColor: theme.color.scrim, textShadowRadius: 8 },
  // overflow: hidden keeps a digitally zoomed (scaled) preview inside the screen,
  // so it can never widen the page or push the header and close button away.
  root: { flex: 1, backgroundColor: theme.color.black, overflow: 'hidden' },
  previewClip: { ...StyleSheet.absoluteFillObject, overflow: 'hidden' },
  permHeader: { position: 'absolute', top: 0, left: 0, right: 0, paddingHorizontal: 16, paddingTop: 8, zIndex: 2 },
  center: { alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  permTitle: { fontFamily: theme.font.display, color: theme.color.onSurface, fontSize: theme.size.xl, marginTop: 12 },
  permSub: { fontFamily: theme.font.text, color: theme.color.onSurface2, textAlign: 'center', marginTop: 4 },
  permBtn: { marginTop: 12, backgroundColor: theme.color.brand, paddingHorizontal: 20, height: 48, borderRadius: theme.radius.md, alignItems: 'center', justifyContent: 'center' },
  permBtnText: { fontFamily: theme.font.textBold, color: theme.color.onVideo },
  permBtnSecondary: { backgroundColor: theme.color.surface3, borderWidth: 1, borderColor: theme.color.border },
  videoFilePreview: { alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.surface2, gap: 12 },
  videoFilePreviewText: { fontFamily: theme.font.textBold, color: theme.color.onSurface2, fontSize: theme.size.lg },
  cameraLoadingOverlay: { ...StyleSheet.absoluteFillObject, zIndex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 12, backgroundColor: theme.color.scrim },
  cameraLoadingText: { fontFamily: theme.font.textBold, color: theme.color.onVideo, textAlign: 'center', fontSize: theme.size.base },
  reopenCameraButton: { minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingHorizontal: 14, borderRadius: theme.radius.md, backgroundColor: theme.color.brand },
  reopenCameraText: { fontFamily: theme.font.textBold, color: theme.color.onVideo },
  gridV: { position: 'absolute', top: 0, bottom: 0, left: '33%', width: 0.5, backgroundColor: theme.color.glassStrong },
  gridV2: { position: 'absolute', top: 0, bottom: 0, left: '66%', width: 0.5, backgroundColor: theme.color.glassStrong },
  gridH: { position: 'absolute', left: 0, right: 0, top: '33%', height: 0.5, backgroundColor: theme.color.glassStrong },
  gridH2: { position: 'absolute', left: 0, right: 0, top: '66%', height: 0.5, backgroundColor: theme.color.glassStrong },
  topRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 8, gap: 12 },
  iconBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: theme.color.scrim, alignItems: 'center', justifyContent: 'center' },
  shotPill: { flex: 1, height: 52, borderRadius: theme.radius.md, overflow: 'hidden', paddingHorizontal: 14, justifyContent: 'center' },
  shotPillLabel: { fontFamily: theme.font.textBold, color: theme.color.brand, fontSize: theme.size.sm, letterSpacing: 1.5 },
  shotPillTitle: { fontFamily: theme.font.textBold, color: theme.color.onVideo, fontSize: theme.size.base, marginTop: 2 },
  instrWrap: { marginHorizontal: 16, marginTop: 14, minHeight: 62, paddingVertical: 10, borderRadius: theme.radius.md, overflow: 'hidden', flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, gap: 12 },
  instrCopy: { flex: 1, gap: 2 },
  instrLabel: { fontFamily: theme.font.textBold, color: theme.color.brand, fontSize: theme.size.sm, letterSpacing: 1.1 },
  instrText: { fontFamily: theme.font.textBold, color: theme.color.onVideo, fontSize: theme.size.lg, lineHeight: 19 },
  recWrap: { padding: 20, alignItems: 'center', gap: 12 },
  timer: { fontFamily: theme.font.textBold, color: theme.color.onVideo, fontSize: theme.size.base, backgroundColor: theme.color.scrim, paddingHorizontal: 12, paddingVertical: 6, borderRadius: theme.radius.pill },
  recBtnOuter: { width: 84, height: 84, borderRadius: 42, borderWidth: 4, borderColor: theme.color.onVideo, alignItems: 'center', justifyContent: 'center' },
  recBtnInner: { width: 66, height: 66, borderRadius: 33, backgroundColor: theme.color.brand },
  recBtnInnerActive: { width: 30, height: 30, borderRadius: 6 },
  progressBar: { width: '80%', height: 4, backgroundColor: theme.color.glassStrong, borderRadius: 2, overflow: 'hidden' },
  progressBarFill: { height: '100%', backgroundColor: theme.color.brand },
  analyzing: { minHeight: 100, borderRadius: theme.radius.lg, overflow: 'hidden', margin: 16, padding: 24, flexDirection: 'row', alignItems: 'center', gap: 14 },
  analyzingText: { fontFamily: theme.font.textBold, color: theme.color.onVideo },
  cameraError: { fontFamily: theme.font.text, color: theme.color.onVideo, backgroundColor: theme.color.errorGlass, paddingHorizontal: 12, paddingVertical: 8, borderRadius: theme.radius.md, textAlign: 'center', maxWidth: '90%' },
  sideCol: { position: 'absolute', right: 12, top: 176, gap: 10, zIndex: 4 },
  iconChip: { width: 40, height: 40, borderRadius: 20, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  iconChipOn: { borderWidth: 1, borderColor: theme.color.brand },
  brightnessPopover: {
    position: 'absolute', right: 50, top: 150, minWidth: 148, borderRadius: 14,
    backgroundColor: theme.color.glass, borderWidth: 1, borderColor: theme.color.glassBorder,
    padding: 10, zIndex: 5,
  },
  brightnessPopoverHeading: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 8 },
  brightnessAdjustRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  zoomBar: { position: 'absolute', bottom: 260, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 6, zIndex: 3 },
  zoomChip: { minWidth: 40, paddingHorizontal: 10, height: 34, borderRadius: theme.radius.pill, backgroundColor: theme.color.scrimStrong, alignItems: 'center', justifyContent: 'center' },
  zoomChipOn: { backgroundColor: theme.color.brandTint, borderWidth: 1, borderColor: theme.color.brand },
  zoomText: { fontFamily: theme.font.textBold, color: theme.color.onVideo, fontSize: theme.size.sm },
  brightnessLabel: { fontFamily: theme.font.textBold, color: theme.color.onVideo, fontSize: theme.size.sm },
  brightnessButton: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.color.glassBorder },
  brightnessValue: { fontFamily: theme.font.textBold, color: theme.color.onVideo, minWidth: 36, textAlign: 'center', fontSize: theme.size.sm },
  modeChip: { flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 12, height: 32, borderRadius: theme.radius.pill, backgroundColor: theme.color.scrim, flexShrink: 0 },
  modeChipOn: { backgroundColor: theme.color.brandTint, borderWidth: 1, borderColor: theme.color.brand },
  modeText: { fontFamily: theme.font.textBold, color: theme.color.onVideo, fontSize: theme.size.sm },
});
