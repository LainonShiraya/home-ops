import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useAuth } from '@clerk/react';
import { apiRequest } from '../api/apiClient';
import { PwaContext, type PwaContextValue } from './PwaContext';

type InstallChoice = { outcome: 'accepted' | 'dismissed'; platform: string };
type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<InstallChoice>;
};

function detectIOS() {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPad|iPod/i.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

function detectInstalled() {
  if (typeof window === 'undefined') return false;
  const iosNavigator = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia('(display-mode: standalone)').matches || iosNavigator.standalone === true;
}

export function PwaProvider({ children }: { children: ReactNode }) {
  const { getToken, isLoaded: authLoaded, isSignedIn, userId } = useAuth();
  const lastSessionToken = useRef<string | null>(null);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(detectInstalled);
  const [isOnline, setIsOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);
  const {
    offlineReady: [offlineReady, setOfflineReady],
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW();

  useEffect(() => {
    const handleInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallPrompt(event as BeforeInstallPromptEvent);
    };
    const handleInstalled = () => {
      setInstallPrompt(null);
      setIsInstalled(true);
    };
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    const displayMode = window.matchMedia('(display-mode: standalone)');
    const handleDisplayMode = () => setIsInstalled(detectInstalled());

    window.addEventListener('beforeinstallprompt', handleInstallPrompt);
    window.addEventListener('appinstalled', handleInstalled);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    displayMode.addEventListener('change', handleDisplayMode);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleInstallPrompt);
      window.removeEventListener('appinstalled', handleInstalled);
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      displayMode.removeEventListener('change', handleDisplayMode);
    };
  }, []);

  useEffect(() => {
    if (!authLoaded) return;
    const storedUserId = localStorage.getItem('homeops.push.user');
    const accountChanged = Boolean(isSignedIn && userId && storedUserId && storedUserId !== userId);
    if (!isSignedIn || accountChanged) {
      const tokenToRevoke = lastSessionToken.current;
      lastSessionToken.current = null;
      void (async () => {
        try {
          const registration = await navigator.serviceWorker?.ready;
          const subscription = await registration?.pushManager?.getSubscription();
          if (subscription && tokenToRevoke) {
            await apiRequest(async () => tokenToRevoke, '/notifications/push/subscriptions', {
              method: 'DELETE', body: JSON.stringify({ endpoint: subscription.endpoint }),
            });
          }
          await subscription?.unsubscribe();
        } catch {
          // Local unsubscribe still limits stale delivery if the server is offline or the session expired.
          try {
            const registration = await navigator.serviceWorker?.ready;
            const subscription = await registration?.pushManager?.getSubscription();
            await subscription?.unsubscribe();
          } catch { /* Best effort during logout. */ }
        }
      })();
      localStorage.removeItem('homeops.push.user');
    }
    if (isSignedIn && userId) {
      localStorage.setItem('homeops.push.user', userId);
      void getToken().then((token) => { lastSessionToken.current = token; }).catch(() => undefined);
    }
  }, [authLoaded, getToken, isSignedIn, userId]);

  const install = useCallback(async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  }, [installPrompt]);
  const refreshNow = useCallback(() => updateServiceWorker(true), [updateServiceWorker]);
  const value = useMemo<PwaContextValue>(() => ({
    canInstall: Boolean(installPrompt),
    isInstalled,
    isIOS: detectIOS(),
    isOnline,
    offlineReady,
    needRefresh,
    install,
    refreshNow,
    dismissOfflineReady: () => setOfflineReady(false),
    dismissUpdate: () => setNeedRefresh(false),
  }), [installPrompt, isInstalled, isOnline, offlineReady, needRefresh, install, refreshNow, setOfflineReady, setNeedRefresh]);

  return <PwaContext.Provider value={value}>{children}</PwaContext.Provider>;
}
