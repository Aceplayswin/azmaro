"use client";

import { createContext, useContext } from "react";
import type { SiteSettings } from "@/types/site";

const SiteSettingsContext = createContext<SiteSettings | null>(null);

/** Hands the admin-managed store details (logo, contacts, social links) to client components. */
export function SiteSettingsProvider({ value, children }: { value: SiteSettings; children: React.ReactNode }) {
  return <SiteSettingsContext.Provider value={value}>{children}</SiteSettingsContext.Provider>;
}

export function useSiteSettings(): SiteSettings {
  const value = useContext(SiteSettingsContext);
  if (!value) throw new Error("useSiteSettings() must be used inside <SiteSettingsProvider> (the store layout).");
  return value;
}
