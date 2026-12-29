import { LoaderCircle } from 'lucide-react';

type FullPageLoaderProps = {
  message: string;
  fullScreen?: boolean;
};

export default function FullPageLoader({
  message,
  fullScreen = true,
}: FullPageLoaderProps) {
  return (
    <div
      className={`flex w-full flex-col items-center justify-center gap-3 px-4 text-center text-slate-600 ${fullScreen ? 'min-h-dvh' : 'min-h-64 py-8'}`}
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <LoaderCircle
        aria-hidden="true"
        className="size-8 animate-spin text-indigo-600 motion-reduce:animate-none"
      />
      <p className="text-sm font-medium">{message}</p>
    </div>
  );
}
