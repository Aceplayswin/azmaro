/** Base URL of the AZMARO API, without a trailing slash. Referenced literally so Next.js inlines it in browser bundles. */
export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000").replace(/\/$/, "");
