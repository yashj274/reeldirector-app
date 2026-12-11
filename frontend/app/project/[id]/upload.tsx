import { lazyScreen } from '@/src/lazyScreen';

// Upload clips already filmed; see src/screens/UploadScreen.tsx.
export default lazyScreen(() => import('@/src/screens/UploadScreen'));
