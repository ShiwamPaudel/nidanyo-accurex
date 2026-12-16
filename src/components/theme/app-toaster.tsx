"use client";

import { useEffect, useState } from "react";
import { Toaster } from "sonner";

/** Short messages after an action, in the colours of the screen they appear on. */
export function AppToaster() {
  const [dark, setDark] = useState(false);
  useEffect(() => {
    const el = document.documentElement;
    const read = () => setDark(el.classList.contains("dark"));
    read();
    const watch = new MutationObserver(read);
    watch.observe(el, { attributes: true, attributeFilter: ["class"] });
    return () => watch.disconnect();
  }, []);
  return (
    <Toaster
      position="top-right"
      theme={dark ? "dark" : "light"}
      richColors
      closeButton
      mobileOffset={{ top: "calc(env(safe-area-inset-top) + 64px)" }}
      toastOptions={{ classNames: { toast: "rounded-xl border border-border shadow-card" } }}
    />
  );
}
