import { z } from "zod";
import { env } from "../../config/env";
import { db, sql, type SettingRow } from "../../db";

/**
 * Business settings stored in the `settings` table and editable by admins.
 * Every key has a Zod schema with safe defaults – nothing commercial (fees,
 * contact numbers) is invented: unknown values default to null.
 */
const nullableAmount = z.number().nonnegative().nullable();
const storefrontPath = z.string().trim().max(500).regex(/^\/(?!\/)[^\\\s]*$/, "Enter a storefront path starting with /, such as /shop.");

/**
 * An http(s) link; blank clears it (null). A bare "instagram.com/azmaro" gets
 * https:// in front, so admins can paste links either way.
 */
const profileUrl = z.preprocess(
  (v) => {
    if (typeof v !== "string") return v;
    const t = v.trim();
    if (!t) return null;
    return /^[a-z][a-z\d+.-]*:/i.test(t) ? t : `https://${t}`;
  },
  z.url({ protocol: /^https?$/, hostname: z.regexes.domain, error: "Enter a full link, e.g. https://www.instagram.com/azmaro" }).max(500).nullable(),
);

export const settingSchemas = {
  hero: z.object({
    imageUrl: z.string().regex(/^\/images\/campaigns\/uploads\/[a-f0-9]{64}\.(png|jpg|webp|avif)$/, "Choose a banner image to upload.").nullable().default(null),
    imageAlt: z.string().trim().max(250).default("Gold perfume bottle with a pearl stopper on black marble in warm golden light"),
    eyebrow: z.string().trim().max(100).default("Middle Eastern fragrances"),
    headline: z.string().trim().min(1).max(120).default("The art of"),
    highlight: z.string().trim().max(80).default("authentic"),
    ending: z.string().trim().max(120).default("scent."),
    description: z.string().trim().max(600).default("Discover a considered collection of Middle Eastern perfumery – from everyday signatures to statement-making blends."),
    primaryLabel: z.string().trim().min(1).max(60).default("Shop all"),
    primaryHref: storefrontPath.default("/shop"),
    secondaryLabel: z.string().trim().min(1).max(60).default("Explore brands"),
    secondaryHref: storefrontPath.default("/brands"),
  }),
  shipping: z.object({
    /** Flat delivery charge in INR; null = "to be confirmed" (not charged). */
    flatFeeInr: nullableAmount.default(null),
    /** Free delivery at or above this subtotal; null = no threshold. */
    freeAboveInr: nullableAmount.default(null),
    /** Default parcel weight used for courier rate checks. */
    defaultWeightGrams: z.number().int().positive().default(500),
  }),
  payments: z.object({
    codEnabled: z.boolean().default(true),
    codMaxOrderInr: nullableAmount.default(null),
    onlineMethods: z.array(z.enum(["UPI", "CARD", "NETBANKING"])).default(["UPI", "CARD", "NETBANKING"]),
  }),
  orders: z.object({
    /** Customers may cancel orders only in these statuses (and before a shipment is booked). */
    cancellableStatuses: z
      .array(z.enum(["PENDING_PAYMENT", "PLACED", "CONFIRMED", "PROCESSING"]))
      .default(["PENDING_PAYMENT", "PLACED", "CONFIRMED"]),
    maxQuantityPerLine: z.number().int().min(1).max(50).default(10),
  }),
  support: z.object({
    whatsappNumber: z.string().regex(/^\d{10,15}$/).nullable().default(null),
    supportEmail: z.string().email().nullable().default(null),
    supportPhone: z.string().max(20).nullable().default(null),
  }),
  branding: z.object({
    /** Store logo shown in the storefront header, footer and menu; null = the AZMARO text wordmark. Set by the logo upload. */
    logoUrl: z
      .string()
      .regex(/^\/images\/brand\/logo-[a-z0-9]+\.(png|jpg|webp|avif)$/, "Upload the logo instead of entering a path.")
      .nullable()
      .default(null),
  }),
  /** Social profiles linked from the storefront footer and contact page; null = not shown. */
  social: z.object({
    instagramUrl: profileUrl.default(null),
    facebookUrl: profileUrl.default(null),
    youtubeUrl: profileUrl.default(null),
    xUrl: profileUrl.default(null),
    pinterestUrl: profileUrl.default(null),
    linkedinUrl: profileUrl.default(null),
  }),
} as const;

export type SettingKey = keyof typeof settingSchemas;
export type SettingValue<K extends SettingKey> = z.infer<(typeof settingSchemas)[K]>;

export async function getSetting<K extends SettingKey>(key: K): Promise<SettingValue<K>> {
  const row = await db.one<SettingRow>(sql`SELECT * FROM settings WHERE \`key\` = ${key}`);
  const parsed = settingSchemas[key].safeParse(row?.value ?? {});
  return (parsed.success ? parsed.data : settingSchemas[key].parse({})) as SettingValue<K>;
}

export async function updateSetting<K extends SettingKey>(key: K, patch: unknown, actor: string): Promise<SettingValue<K>> {
  const current = await getSetting(key);
  const merged = settingSchemas[key].parse({ ...current, ...(patch as object) });
  await db.run(sql`
    INSERT INTO settings (\`key\`, value, updatedBy) VALUES (${key}, ${JSON.stringify(merged)}, ${actor}) AS incoming
    ON DUPLICATE KEY UPDATE value = incoming.value, updatedBy = incoming.updatedBy`);
  return merged as SettingValue<K>;
}

/** Defaults written by the seed (optionally from env for delivery fees). */
export const settingDefaults = () => ({
  hero: settingSchemas.hero.parse({}),
  shipping: settingSchemas.shipping.parse({
    flatFeeInr: env.DELIVERY_FLAT_FEE_INR ?? null,
    freeAboveInr: env.DELIVERY_FREE_ABOVE_INR ?? null,
  }),
  payments: settingSchemas.payments.parse({}),
  orders: settingSchemas.orders.parse({}),
  support: settingSchemas.support.parse({}),
  branding: settingSchemas.branding.parse({}),
  social: settingSchemas.social.parse({}),
});
