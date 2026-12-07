import { lazyScreen } from '@/src/lazyScreen';

// Loads on demand; see src/screens/StudioScreen.tsx.
export default lazyScreen(() => import('@/src/screens/StudioScreen'));
