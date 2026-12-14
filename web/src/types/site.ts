/** Store details managed in the admin panel (System → Store settings / Logo & social links). */

export interface SocialLink {
  id: "instagram" | "facebook" | "youtube" | "x" | "pinterest" | "linkedin";
  label: string;
  href: string;
}

export interface SiteSettings {
  hero: HomepageBanner;
  /** Uploaded logo (a path under /public), or null to show the text wordmark. */
  logoUrl: string | null;
  contact: {
    /** International format, digits only, e.g. 919876543210 */
    whatsapp: string | null;
    email: string | null;
    phone: string | null;
  };
  /** Social profiles that have a link, in display order. */
  social: SocialLink[];
}

export interface HomepageBanner {
  imageUrl: string | null;
  imageAlt: string;
  eyebrow: string;
  headline: string;
  highlight: string;
  ending: string;
  description: string;
  primaryLabel: string;
  primaryHref: string;
  secondaryLabel: string;
  secondaryHref: string;
}
