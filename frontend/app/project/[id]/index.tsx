import { lazyScreen } from '@/src/lazyScreen';

// Loads on demand; see src/screens/ProjectScreen.tsx.
export default lazyScreen(() => import('@/src/screens/ProjectScreen'));
