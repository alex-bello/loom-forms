import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useLoomFormsContext } from './context';
import type { UploadErrorHandler, UploadFunction } from './types';

interface UploadConfig {
  upload?: UploadFunction;
  onError?: UploadErrorHandler;
}

/** What a `<Form>` supplies to the fields inside it. */
const UploadContext = createContext<UploadConfig>({});

/**
 * The uploads a form is waiting for: each running upload registers its control's ID with a
 * function that tells the user a submit was refused. Empty when nothing is uploading.
 */
export type UploadTracker = Map<string, () => void>;

const TrackerContext = createContext<UploadTracker | undefined>(undefined);

/**
 * Makes a form's own `upload` and `onError` available to its `file` fields (they win over
 * the provider's), and its `tracker` so the form can refuse a submit while one is running.
 */
export function UploadProvider({
  upload,
  onError,
  tracker,
  children,
}: {
  upload: UploadFunction | undefined;
  onError: UploadErrorHandler | undefined;
  tracker: UploadTracker;
  children: ReactNode;
}) {
  const value = useMemo(() => ({ upload, onError }), [upload, onError]);
  return (
    <UploadContext.Provider value={value}>
      <TrackerContext.Provider value={tracker}>{children}</TrackerContext.Provider>
    </UploadContext.Provider>
  );
}

/** The form's upload tracker; `undefined` outside a `<Form>`. */
export function useUploadTracker(): UploadTracker | undefined {
  return useContext(TrackerContext);
}

/**
 * The upload function in effect for a `file` field: the form's, else the
 * provider's, else `undefined` (the field is then disabled).
 */
export function useUpload(): UploadFunction | undefined {
  // Both hooks run on every render, whichever one supplies the function.
  const own = useContext(UploadContext).upload;
  const provided = useLoomFormsContext().upload;
  return own ?? provided;
}

/** The handler told of failed uploads: the form's, else the provider's. */
export function useUploadErrorHandler(): UploadErrorHandler | undefined {
  const own = useContext(UploadContext).onError;
  const provided = useLoomFormsContext().onUploadError;
  return own ?? provided;
}
