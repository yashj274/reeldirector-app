import { lazyScreen } from '@/src/lazyScreen';

// Loads on demand; see src/screens/StoryboardEditScreen.tsx.
export default lazyScreen(() => import('@/src/screens/StoryboardEditScreen'));
