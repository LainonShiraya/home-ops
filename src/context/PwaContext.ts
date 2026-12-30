import { createContext, useContext } from 'react';

export type PwaContextValue = {
  canInstall: boolean;
  isInstalled: boolean;
  isIOS: boolean;
  isOnline: boolean;
  offlineReady: boolean;
  needRefresh: boolean;
  install: () => Promise<void>;
  refreshNow: () => Promise<void>;
  dismissOfflineReady: () => void;
  dismissUpdate: () => void;
};

export const PwaContext = createContext<PwaContextValue | null>(null);

export function usePwa() {
  const value = useContext(PwaContext);
  if (!value) throw new Error('usePwa must be used within PwaProvider');
  return value;
}
