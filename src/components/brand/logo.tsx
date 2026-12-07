import { cn } from "@/lib/utils";

/** The badge with the Nidanyo name beside it. `droplet` shows the Nidanyo droplet instead of the badge. */
export function Logo({
  className,
  showTagline = false,
  size = "md",
  droplet = false,
}: {
  className?: string;
  showTagline?: boolean;
  size?: "sm" | "md" | "lg";
  droplet?: boolean;
}) {
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      {droplet ? (
        <DropletMark size={size === "sm" ? 28 : size === "lg" ? 44 : 34} />
      ) : (
        <BrandMark size={size === "sm" ? 36 : size === "lg" ? 56 : 44} />
      )}
      <div className="leading-none">
        <div
          className={cn(
            "font-bold tracking-tight text-brand-700",
            size === "sm" ? "text-lg" : size === "lg" ? "text-2xl" : "text-xl",
          )}
        >
          Nidanyo
        </div>
        {showTagline && (
          <div className="mt-0.5 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            From Liquid to Logic
          </div>
        )}
      </div>
    </div>
  );
}

/** Nidanyo's own mark (red drop with inverted white triangle): login page and loading screen. */
export function DropletMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 48 48" fill="none" className={className} aria-hidden>
      <path d="M24 3C24 3 9 21 9 31a15 15 0 0 0 30 0C39 21 24 3 24 3Z" fill="#FF3131" />
      <path d="M16.5 26h15L24 39 16.5 26Z" fill="#fff" />
    </svg>
  );
}

/** The round badge, the same picture as the app icon (public/icons). */
export function BrandMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/icons/badge-192.png" alt="" width={size} height={size} className={cn("shrink-0", className)} />
  );
}
