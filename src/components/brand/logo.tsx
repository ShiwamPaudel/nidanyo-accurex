import { cn } from "@/lib/utils";

/** The badge with the Nidanyo name beside it. */
export function Logo({
  className,
  showTagline = false,
  size = "md",
}: {
  className?: string;
  showTagline?: boolean;
  size?: "sm" | "md" | "lg";
}) {
  const dim = size === "sm" ? 36 : size === "lg" ? 56 : 44;
  return (
    <div className={cn("flex items-center gap-2.5", className)}>
      <BrandMark size={dim} />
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

/** The round badge, the same picture as the app icon (public/icons). */
export function BrandMark({ size = 32, className }: { size?: number; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src="/icons/badge-192.png" alt="" width={size} height={size} className={cn("shrink-0", className)} />
  );
}
