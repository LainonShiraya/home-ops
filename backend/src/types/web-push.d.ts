declare module 'web-push' {
  export type Subscription = {
    endpoint: string;
    keys: { p256dh: string; auth: string };
  };
  export type VapidDetails = { subject: string; publicKey: string; privateKey: string };
  export function setVapidDetails(subject: string, publicKey: string, privateKey: string): void;
  export function generateVAPIDKeys(): { publicKey: string; privateKey: string };
  export function sendNotification(
    subscription: Subscription,
    payload?: string | Buffer,
    options?: { TTL?: number; timeout?: number; urgency?: 'very-low' | 'low' | 'normal' | 'high' },
  ): Promise<{ statusCode: number; headers: Record<string, string>; body: string }>;
}
