/* eslint-disable @next/next/no-img-element */
import { cn } from "@/lib/utils";

const HEIGHTS = { sm: "h-9", md: "h-12", lg: "h-16" } as const;

/** The Nidanyo logo. `onDark` is the light-lettered version for green or dark backgrounds; otherwise it follows the theme. */
export function Logo({ className, size = "md", onDark }: { className?: string; size?: keyof typeof HEIGHTS; onDark?: boolean }) {
  const cls = cn("w-auto max-w-none shrink-0", HEIGHTS[size], className);
  if (onDark) return <img src="/brand/nidanyo-logo-dark.png" alt="Nidanyo" width={589} height={191} className={cls} />;
  return (
    <>
      <img src="/brand/nidanyo-logo.png" alt="Nidanyo" width={589} height={191} className={cn(cls, "dark:hidden")} />
      <img src="/brand/nidanyo-logo-dark.png" alt="Nidanyo" width={589} height={191} className={cn(cls, "hidden dark:block")} />
    </>
  );
}

/** Nidanyo's own mark (red drop with inverted white triangle): loading screen. */
export function DropletMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden>
      <path d="M24 3C24 3 9 21 9 31a15 15 0 0 0 30 0C39 21 24 3 24 3Z" fill="#FF3131" />
      <path d="M16.5 26h15L24 39 16.5 26Z" fill="#fff" />
    </svg>
  );
}

/** The round Nidanyo mark, the same picture as the app icon (public/icons). */
export function BrandMark({ size = 32, className }: { size?: number; className?: string }) {
  return <img src="/icons/nidanyo-192.png" alt="" width={size} height={size} className={cn("shrink-0", className)} />;
}
