import { lazyScreen } from '@/src/lazyScreen';

// Loads on demand; see src/screens/NewProjectScreen.tsx.
export default lazyScreen(() => import('@/src/screens/NewProjectScreen'));
