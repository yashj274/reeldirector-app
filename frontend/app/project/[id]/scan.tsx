import { lazyScreen } from '@/src/lazyScreen';

// Loads on demand; see src/screens/ScanScreen.tsx.
export default lazyScreen(() => import('@/src/screens/ScanScreen'));
