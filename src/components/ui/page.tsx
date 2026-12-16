import * as React from "react";
import { cn } from "@/lib/utils";
import { PageTitle } from "@/components/shell/page-title";

/** On phones the title sits in the app bar; `keepTitle` also shows it on the page (e.g. a greeting). */
export function PageHeader({
  title,
  description,
  actions,
  className,
  keepTitle,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
  className?: string;
  keepTitle?: boolean;
}) {
  return (
    <div
      className={cn(
        "mb-4 flex flex-col gap-3 sm:mb-6 sm:flex-row sm:items-center sm:justify-between",
        !description && !actions && !keepTitle && "max-sm:mb-0 max-sm:gap-0",
        className,
      )}
    >
      <PageTitle title={title} />
      <div className={cn("min-w-0 sm:space-y-1", !description && !keepTitle && "max-sm:contents")}>
        <h1 className={cn("text-xl font-bold tracking-tight text-foreground sm:text-2xl", !keepTitle && "max-sm:sr-only")}>{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 max-sm:[&>*]:flex-1">{actions}</div>}
    </div>
  );
}

export function Toolbar({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("mb-4 flex flex-wrap items-center gap-2", className)}>{children}</div>;
}
