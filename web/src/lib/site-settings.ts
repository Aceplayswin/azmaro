import "server-only";
import { cache } from "react";
import { siteConfig } from "@/config/site";
import { EDITORIAL_IMAGES } from "@/data/editorial-images";
import { getPublicConfig, type PublicConfig } from "@/lib/api/server";
import type { SiteSettings, SocialLink } from "@/types/site";

const SOCIAL_NETWORKS: Array<{ id: SocialLink["id"]; key: keyof NonNullable<PublicConfig["social"]>; label: string }> = [
  { id: "instagram", key: "instagramUrl", label: "Instagram" },
  { id: "facebook", key: "facebookUrl", label: "Facebook" },
  { id: "youtube", key: "youtubeUrl", label: "YouTube" },
  { id: "x", key: "xUrl", label: "X" },
  { id: "pinterest", key: "pinterestUrl", label: "Pinterest" },
  { id: "linkedin", key: "linkedinUrl", label: "LinkedIn" },
];

const fallbackInstagramUrl = () => {
  const handle = siteConfig.contact.instagram?.replace(/^@/, "").trim();
  return handle ? `https://www.instagram.com/${handle}/` : null;
};

/**
 * Logo, contact details and social links as set in the admin panel. A value the
 * admin hasn't set falls back to src/config/site.ts, and so does everything when
 * the API can't be reached – the store chrome never breaks on a settings fetch.
 * Cached per request, so the layout and pages share one API call.
 */
export const getSiteSettings = cache(async (): Promise<SiteSettings> => {
  const config = await getPublicConfig().catch((e: unknown) => {
    console.error("Store settings unavailable, using src/config/site.ts:", e instanceof Error ? e.message : e);
    return null;
  });
  const { contact } = siteConfig;
  const social = { ...config?.social, instagramUrl: config?.social?.instagramUrl ?? fallbackInstagramUrl() };
  return {
    hero: {
      imageUrl: null,
      imageAlt: EDITORIAL_IMAGES.hero.alt,
      eyebrow: "Middle Eastern fragrances",
      headline: "The art of",
      highlight: "authentic",
      ending: "scent.",
      description: "Discover a considered collection of Middle Eastern perfumery – from everyday signatures to statement-making blends.",
      primaryLabel: "Shop all",
      primaryHref: "/shop",
      secondaryLabel: "Explore brands",
      secondaryHref: "/brands",
      ...config?.hero,
    },
    logoUrl: config?.branding?.logoUrl ?? null,
    contact: {
      whatsapp: config?.support?.whatsappNumber ?? contact.whatsapp,
      email: config?.support?.supportEmail ?? contact.email,
      phone: config?.support?.supportPhone ?? contact.phone,
    },
    social: SOCIAL_NETWORKS.flatMap(({ id, key, label }) => {
      const href = social[key];
      return href ? [{ id, label, href }] : [];
    }),
  };
});
