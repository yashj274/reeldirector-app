import { lazyScreen } from '@/src/lazyScreen';

// The editor is large and loads on demand; see src/screens/EditorScreen.tsx.
export default lazyScreen(() => import('@/src/screens/EditorScreen'));
