import { lazyScreen } from '@/src/lazyScreen';

// Loads on demand; see src/screens/AdminScreen.tsx.
export default lazyScreen(() => import('@/src/screens/AdminScreen'));
