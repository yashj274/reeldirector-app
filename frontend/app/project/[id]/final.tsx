import { lazyScreen } from '@/src/lazyScreen';

// Loads on demand; see src/screens/FinalScreen.tsx.
export default lazyScreen(() => import('@/src/screens/FinalScreen'));
