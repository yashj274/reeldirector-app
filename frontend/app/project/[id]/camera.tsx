import { lazyScreen } from '@/src/lazyScreen';

// Loads on demand; see src/screens/CameraScreen.tsx.
export default lazyScreen(() => import('@/src/screens/CameraScreen'));
