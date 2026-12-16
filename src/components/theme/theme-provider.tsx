"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useState } from "react";
import { toast } from "sonner";
import { saveTheme } from "@/lib/actions/theme-actions";
import { applyTheme, themeScript, type Theme } from "./theme";

const ThemeContext = createContext<{ theme: Theme; setTheme: (t: Theme) => void }>({ theme: "light", setTheme: () => {} });
export const useTheme = () => useContext(ThemeContext);

const useIsoLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

/** The signed-in user's own colours. Wraps the app's screens only: printed sheets, sign-in and public pages stay light. */
export function ThemeProvider({ initial, children }: { initial: Theme; children: React.ReactNode }) {
  const [theme, set] = useState(initial);

  useIsoLayoutEffect(() => applyTheme(theme), [theme]);
  useIsoLayoutEffect(() => () => document.documentElement.classList.remove("dark"), []);

  const setTheme = useCallback((next: Theme) => {
    set(next);
    saveTheme(next).then((r) => {
      if (!r.ok) toast.error(r.error);
    });
  }, []);

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      <script suppressHydrationWarning dangerouslySetInnerHTML={{ __html: themeScript(initial) }} />
      {children}
    </ThemeContext.Provider>
  );
}
