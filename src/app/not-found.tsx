import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/brand/logo";

export const metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="app-ui flex min-h-[100dvh] flex-col items-center justify-center gap-6 bg-background px-6 text-center">
      <Logo size="md" />
      <div className="space-y-1.5">
        <h1 className="text-xl font-bold">Page not found</h1>
        <p className="text-sm text-muted-foreground">It may have been moved or removed.</p>
      </div>
      <Link href="/">
        <Button>Go to home</Button>
      </Link>
    </main>
  );
}
