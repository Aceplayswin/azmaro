import { CartSync } from "@/components/cart/CartSync";
import { AnnouncementBar } from "@/components/layout/AnnouncementBar";
import { Footer } from "@/components/layout/Footer";
import { Header } from "@/components/layout/Header";
import { SiteSettingsProvider } from "@/components/layout/SiteSettingsProvider";
import { StoreFrame } from "@/components/layout/StoreFrame";
import { Toaster } from "@/components/ui/Toaster";
import { getSiteSettings } from "@/lib/site-settings";

/**
 * Store pages read catalogue data from the AZMARO API at request time (cached for 60s in
 * production, live in development – see src/lib/api/server.ts), so the web app builds without the API running.
 */
export const dynamic = "force-dynamic";

export default async function StoreLayout({ children }: { children: React.ReactNode }) {
  const settings = await getSiteSettings();
  return (
    <SiteSettingsProvider value={settings}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[100] focus:bg-gold focus:px-4 focus:py-2 focus:text-bg"
      >
        Skip to content
      </a>
      <StoreFrame navigation={<><AnnouncementBar /><Header /></>} footer={<Footer settings={settings} />}>
        {children}
      </StoreFrame>
      <Toaster />
      <CartSync />
    </SiteSettingsProvider>
  );
}
