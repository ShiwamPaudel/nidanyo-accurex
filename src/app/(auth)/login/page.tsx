import { redirect } from "next/navigation";
import { Phone } from "lucide-react";
import { getCurrentUser } from "@/lib/auth/session";
import { homeRouteFor } from "@/lib/auth/home-route";
import { getLoginBranding } from "@/lib/queries/lab";
import { Logo } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

const SUPPORT = [
  { label: "01-5930715", tel: "+97715930715" },
  { label: "984 3468715", tel: "+9779843468715" },
  { label: "986 3777171", tel: "+9779863777171" },
];

function Support({ className }: { className?: string }) {
  return (
    <div className={cn("text-xs", className)}>
      <p>Support</p>
      <ul className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-medium">
        {SUPPORT.map((s, i) => (
          <li key={s.tel}>
            <a href={`tel:${s.tel}`} className="flex items-center gap-1.5 whitespace-nowrap hover:underline max-lg:py-1.5">
              {i === 0 && <Phone className="size-3.5" />}
              {s.label}
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect(homeRouteFor(user));
  const { labName, logoUrl } = await getLoginBranding();

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      {/* Brand panel */}
      <div className="relative hidden flex-col justify-between overflow-hidden bg-brand-700 p-12 text-white lg:flex">
        <div
          className="absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              "radial-gradient(circle at 20% 20%, white 1px, transparent 1px), radial-gradient(circle at 70% 60%, white 1px, transparent 1px)",
            backgroundSize: "44px 44px",
          }}
        />
        <div className="relative z-10 flex items-center gap-3">
          <Logo size="lg" onDark />
        </div>
        <div className="relative z-10 space-y-4">
          <h1 className="max-w-md text-3xl font-bold leading-tight">
            The complete laboratory workflow, from liquid to logic.
          </h1>
          <p className="max-w-md text-sm text-white/80">
            From registration to report delivery, in one place.
          </p>
          <ul className="grid max-w-md grid-cols-2 gap-2 pt-2 text-sm text-white/90">
            {[
              "Patient registration & billing",
              "Sample tracking",
              "Result entry & approval",
              "Secure report links & SMS",
            ].map((f) => (
              <li key={f} className="flex items-center gap-2">
                <span className="size-1.5 rounded-full bg-[#FF3131]" />
                {f}
              </li>
            ))}
          </ul>
        </div>
        <div className="relative z-10 flex items-end justify-between gap-4">
          <a
            href="https://www.infobytesnepal.com"
            target="_blank"
            rel="noreferrer"
            className="text-xs text-white/60 transition-colors hover:text-white/90"
          >
            by Infobytes Nepal Pvt. Ltd.
          </a>
          <Support className="text-right text-white/90 [&_p]:text-white/60" />
        </div>
      </div>

      {/* Form panel */}
      <div className="app-ui flex flex-col bg-card max-lg:min-h-[100dvh]">
        <div className="flex flex-col items-start bg-brand-700 px-6 pb-12 lg:hidden" style={{ paddingTop: "calc(env(safe-area-inset-top) + 2.25rem)" }}>
          <Logo size="lg" onDark />
        </div>
        <div className="mx-auto w-full max-w-sm px-6 pb-10 pt-8 max-lg:-mt-5 max-lg:max-w-none max-lg:rounded-t-3xl max-lg:bg-card lg:my-auto lg:px-0">
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={logoUrl}
              alt={labName ?? "Laboratory"}
              className="mb-6 w-full rounded-xl object-cover ring-1 ring-border"
            />
          ) : labName ? (
            <p className="mb-6 text-lg font-bold text-brand-700">{labName}</p>
          ) : null}
          <div className="space-y-1.5">
            <h2 className="text-2xl font-bold tracking-tight">Sign in</h2>
            <p className="text-sm text-muted-foreground">
              Use the account your administrator gave you.
            </p>
          </div>
          <div className="mt-6">
            <LoginForm />
          </div>
          <Support className="mt-10 text-center lg:hidden [&_p]:text-muted-foreground [&_ul]:justify-center" />
        </div>
      </div>
    </div>
  );
}
