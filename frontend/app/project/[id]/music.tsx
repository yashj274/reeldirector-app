import { lazyScreen } from '@/src/lazyScreen';

// Loads on demand; see src/screens/MusicScreen.tsx.
export default lazyScreen(() => import('@/src/screens/MusicScreen'));
