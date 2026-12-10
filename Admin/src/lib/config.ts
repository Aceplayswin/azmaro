/** Base URL of the AZMARO API, without a trailing slash. The API must list this panel in CORS_ORIGINS. */
export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/$/, "");

/** Public storefront URL: "View store" links and product photos (served from the storefront's /public folder). */
export const STOREFRONT_URL =
  process.env.NODE_ENV === "production" ? "https://azmaroperfumes.in" : "http://localhost:3000";
