"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Select } from "./input";
import { cn } from "@/lib/utils";

/** URL-synced dropdown filter. Writes ?<param>=value; the first option clears it. */
export function UrlSelect({ param, label, options, className }: { param: string; label: string; options: { value: string; label: string }[]; className?: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  return (
    <Select
      aria-label={label}
      value={sp.get(param) ?? options[0]?.value}
      onChange={(e) => {
        const next = new URLSearchParams(sp.toString());
        if (e.target.value === options[0]?.value) next.delete(param);
        else next.set(param, e.target.value);
        next.delete("page");
        router.replace(`${pathname}?${next.toString()}`);
      }}
      className={cn("w-auto min-w-[170px]", className, "max-sm:min-w-[45%] max-sm:flex-1")}
    >
      {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </Select>
  );
}
