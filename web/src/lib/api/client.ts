import { API_URL } from "@/config/api";

/**
 * Browser requests to the AZMARO API. They go straight to the API's own domain, so cookies
 * (sign-in, guest bag) must be included explicitly and the API must list this site in CORS_ORIGINS.
 */
export const apiFetch = (path: `/api/${string}`, init?: RequestInit): Promise<Response> =>
  fetch(`${API_URL}${path}`, { ...init, credentials: "include" });
