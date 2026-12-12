/**
 * Central, editable site configuration.
 *
 * Contact details, social links and the logo are managed in the admin panel
 * (System → Store settings / Logo & social links); the contact values below are
 * only defaults for anything not set there (see src/lib/site-settings.ts).
 * Anything left null is hidden or shown as "to be confirmed" in the UI – never
 * replaced with an invented value.
 */

interface ContactDetails {
  /** International format, digits only, without "+", e.g. 9198XXXXXXXX */
  whatsapp: string | null;
  email: string | null;
  phone: string | null;
  /** Instagram handle without "@", e.g. azmaroperfumes */
  instagram: string | null;
}

const contact: ContactDetails = {
  whatsapp: null,
  email: "contact@azmaroperfumes.in",
  phone: null,
  instagram: null,
};

export const siteConfig = {
  name: "AZMARO",
  tagline: "The House of Fragrances",
  description:
    "Authentic Middle Eastern fragrances, thoughtfully curated and delivered across India.",
  /** Public site URL (canonical links, sitemap, Open Graph). */
  url: process.env.NODE_ENV === "production" ? "https://azmaroperfumes.in" : "http://localhost:3000",
  locale: "en_IN",
  currency: "INR",

  /**
   * Announcement bar items. Each one is shown only while `enabled` is true.
   * Defaults mirror the statements in the AZMARO wireframe; switch any of them
   * off here if the service is not yet live.
   */
  announcements: [
    { id: "authentic", label: "Authentic fragrances", enabled: true },
    { id: "delivery", label: "Pan-India delivery", enabled: true },
    { id: "cod", label: "COD available", enabled: true },
  ],

  /** Trust markers on the homepage. Same rule: only claims AZMARO supports. */
  trustMarkers: [
    { id: "sourcing", label: "Authentic sourcing", enabled: true },
    { id: "curation", label: "Curated discovery", enabled: true },
    { id: "delivery", label: "Pan-India delivery", enabled: true },
    { id: "support", label: "Personal support", enabled: true },
  ],

  contact,

  // Featured products / brands are merchandising data owned by the API (API/config/merchandising.ts).

  catalogue: {
    pageSize: 12,
  },
} as const;

export type SiteConfig = typeof siteConfig;

export const whatsappHref = (number: string | null, message?: string): string | null => {
  if (!number) return null;
  const digits = number.replace(/\D/g, "");
  return `https://wa.me/${digits}${message ? `?text=${encodeURIComponent(message)}` : ""}`;
};
