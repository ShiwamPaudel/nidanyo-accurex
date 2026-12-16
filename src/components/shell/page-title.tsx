"use client";

import { createContext, useContext, useLayoutEffect } from "react";

/** Lets a page put its title in the phone app bar. Outside the main app it does nothing. */
export const PageTitleContext = createContext<(title: string | null) => void>(() => {});

const useIsoLayoutEffect = typeof window === "undefined" ? () => {} : useLayoutEffect;

export function PageTitle({ title }: { title: string }) {
  const set = useContext(PageTitleContext);
  useIsoLayoutEffect(() => {
    set(title);
    return () => set(null);
  }, [set, title]);
  return null;
}
