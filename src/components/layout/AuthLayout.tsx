import type { ReactNode } from 'react';

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-dvh w-full items-center justify-center px-4 py-6 sm:px-6 sm:py-8">
      <div className="flex w-full justify-center">{children}</div>
    </main>
  );
}
