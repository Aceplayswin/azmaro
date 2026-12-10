import { z } from "zod";
import { env } from "../../config/env";
import type { ShipmentStatus } from "../../db";
import { AppError } from "../../utils/errors";
import { providerFetch, ProviderError } from "../http";
import type { ServiceabilityResult, ShipmentRequest, ShipmentResult, ShippingProvider, TrackingEvent, TrackingResult } from "./types";

/**
 * Delhivery (B2C / Express) adapter:
 *  - GET  /c/api/pin-codes/json/    → is the PIN served, prepaid / COD flags
 *  - GET  /api/dc/expected_tat      → transit days from the pickup PIN
 *  - POST /api/cmu/create.json      → creates the shipment and assigns the waybill (AWB)
 *  - GET  /api/v1/packages/json/    → scan history
 *  - scan push (webhook)            → see parseDelhiveryScan
 * Docs: https://delhivery-express-api-doc.readme.io and one.delhivery.com/developer-portal
 *
 * Only values returned by Delhivery are passed on – nothing is estimated
 * locally. NOT yet exercised against a live account: test with a staging token
 * (DELHIVERY_ENV=staging) before launch.
 */
const API = env.DELHIVERY_ENV === "production" ? "https://track.delhivery.com" : "https://staging-express.delhivery.com";

/** Checkout waits for these lookups, so they give up quickly. */
const LOOKUP_TIMEOUT_MS = 6_000;

/** Consignments above this value legally need an e-waybill, which this adapter does not generate. */
const EWAYBILL_ABOVE_INR = 50_000;

const auth = () => ({ Authorization: `Token ${env.DELHIVERY_API_TOKEN}` });

/**
 * Map Delhivery's Status + StatusType onto our enum. The type matters: the same
 * status text is used on the way out (UD) and on the way back (RT), and a
 * completed return is reported as type DL with status "RTO".
 */
export function mapDelhiveryStatus(status: string | null | undefined, type?: string | null): ShipmentStatus | null {
  const s = (status ?? "").trim().toUpperCase();
  const t = (type ?? "").trim().toUpperCase();
  const has = (...words: string[]) => words.some((w) => s.includes(w));
  if (t === "RT" || has("RTO", "DTO", "RETURN")) return "RETURN_TO_ORIGIN";
  if (t === "CN" || has("CANCEL")) return "CANCELLED";
  if (has("UNDELIVERED", "NOT DELIVERED", "LOST", "DAMAGE", "EXCEPTION")) return "EXCEPTION";
  if (t === "DL" || has("DELIVERED")) return "DELIVERED";
  if (has("DISPATCHED", "OUT FOR DELIVERY")) return "OUT_FOR_DELIVERY";
  if (has("MANIFEST", "NOT PICKED", "SCHEDULED", "OPEN")) return "BOOKED";
  if (has("PICKED UP")) return "PICKED_UP";
  // "Pending" = reached the destination centre, not yet out for delivery.
  if (has("TRANSIT", "PENDING", "REACHED", "SHIPPED")) return "IN_TRANSIT";
  return null;
}

/** Delhivery timestamps carry no offset; they are Indian Standard Time. */
function parseIst(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const hasOffset = /(Z|[+-]\d{2}:?\d{2})$/i.test(raw);
  const date = new Date(hasOffset ? raw : `${raw.trim().replace(" ", "T")}+05:30`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function toEvent(scan: { status?: string | null; type?: string | null; at?: string | null; location?: string | null; note?: string | null }): TrackingEvent | null {
  const status = mapDelhiveryStatus(scan.status, scan.type);
  const occurredAt = parseIst(scan.at);
  if (!status || !occurredAt) return null;
  return {
    status,
    description: (scan.note || scan.status || status).slice(0, 500),
    location: scan.location?.slice(0, 160) || null,
    occurredAt,
    // The same scan arrives by webhook and by polling, so the id is built only from fields both share.
    externalId: `${scan.type ?? ""}|${scan.status ?? ""}|${Math.floor(occurredAt.getTime() / 1000)}`.slice(0, 120),
  };
}

/** Body of Delhivery's scan push webhook (other fields are ignored). */
export const delhiveryScanSchema = z.object({
  Shipment: z.object({
    AWB: z.coerce.string().trim().min(3).max(64),
    Status: z.object({
      Status: z.string().max(120),
      StatusType: z.string().max(20).nullish(),
      StatusDateTime: z.string().max(40).nullish(),
      StatusLocation: z.string().nullish(),
      Instructions: z.string().nullish(),
    }),
  }),
});

export function parseDelhiveryScan({ Shipment: { AWB, Status: s } }: z.infer<typeof delhiveryScanSchema>): { awb: string; event: TrackingEvent | null } {
  return {
    awb: AWB,
    event: toEvent({ status: s.Status, type: s.StatusType, at: s.StatusDateTime, location: s.StatusLocation, note: s.Instructions }),
  };
}

/** Delhivery rejects payloads containing & # % ; or \ – replace them in free text. */
const clean = (text: string) => text.replace(/[&#%;\\]/g, " ").replace(/\s+/g, " ").trim();

interface PinCodesResponse {
  delivery_codes?: Array<{ postal_code?: { pin?: number | string; pre_paid?: string; cod?: string; remarks?: string | null } }>;
}

interface CreateResponse {
  rmk?: string;
  packages?: Array<{ status?: string; waybill?: string; remarks?: string | string[] | null }>;
}

interface TrackResponse {
  ShipmentData?: Array<{
    Shipment?: {
      Status?: { Status?: string; StatusType?: string };
      Scans?: Array<{
        ScanDetail?: {
          Scan?: string;
          ScanType?: string;
          ScanDateTime?: string;
          StatusDateTime?: string;
          ScannedLocation?: string;
          Instructions?: string;
        };
      }>;
    };
  }>;
}

const rejected = (message: string) => new AppError(502, "COURIER_REJECTED", message);

export class DelhiveryProvider implements ShippingProvider {
  readonly name = "delhivery";
  readonly isTest = env.DELHIVERY_ENV !== "production";

  /** Never throws: if Delhivery can't be reached the PIN is "unconfirmed", so checkout keeps working. */
  async checkServiceability(pin: string, opts: { cod: boolean; weightGrams: number }): Promise<ServiceabilityResult> {
    const base = { isTest: this.isTest, courierRate: null, estimate: null, courier: null, codAvailable: null };
    let res: PinCodesResponse;
    let transitDays: number | null;
    try {
      [res, transitDays] = await Promise.all([
        providerFetch<PinCodesResponse>("delhivery", `${API}/c/api/pin-codes/json/?${new URLSearchParams({ filter_codes: pin })}`, {
          headers: auth(),
          timeoutMs: LOOKUP_TIMEOUT_MS,
        }),
        this.transitDays(pin),
      ]);
      if (!Array.isArray(res?.delivery_codes)) throw new ProviderError("delhivery", "unexpected serviceability response");
    } catch (e) {
      console.error("[shipping] Delhivery serviceability check failed:", (e as Error).message);
      return { ...base, status: "UNAVAILABLE", message: `We deliver across India. The delivery date for PIN ${pin} is confirmed when your order is dispatched.` };
    }

    const match = res.delivery_codes.find((d) => String(d.postal_code?.pin) === pin)?.postal_code;
    const prepaid = match?.pre_paid?.toUpperCase() === "Y";
    const cod = match?.cod?.toUpperCase() === "Y";
    const embargo = /embargo/i.test(match?.remarks ?? "");
    if (embargo || !(prepaid || (opts.cod && cod))) {
      return { ...base, status: "UNSERVICEABLE", message: `Delivery to PIN ${pin} is not available right now.`, codAvailable: false };
    }
    return {
      ...base,
      status: "SERVICEABLE",
      message: `Delivery available to PIN ${pin}.`,
      estimate: transitDays === null ? null : `${transitDays} ${transitDays === 1 ? "day" : "days"} after dispatch`,
      courier: "Delhivery",
      codAvailable: cod,
    };
  }

  /** Delhivery's expected transit time; null when the pickup PIN is not set or Delhivery gives no answer. */
  private async transitDays(pin: string): Promise<number | null> {
    if (!env.DELHIVERY_PICKUP_PIN) return null;
    const qs = new URLSearchParams({
      origin_pin: env.DELHIVERY_PICKUP_PIN,
      destination_pin: pin,
      mot: env.DELHIVERY_SHIPPING_MODE === "Express" ? "E" : "S",
      pdt: "B2C",
    });
    try {
      const res = await providerFetch<{ data?: { tat?: number | string } }>("delhivery", `${API}/api/dc/expected_tat?${qs}`, {
        headers: auth(),
        timeoutMs: LOOKUP_TIMEOUT_MS,
      });
      const days = Number(res?.data?.tat);
      return Number.isInteger(days) && days > 0 ? days : null;
    } catch {
      return null;
    }
  }

  async createShipment(req: ShipmentRequest): Promise<ShipmentResult> {
    if (req.total > EWAYBILL_ABOVE_INR) {
      throw new AppError(422, "EWAYBILL_REQUIRED", "Orders above ₹50,000 need an e-waybill. Book this one in Delhivery One, then enter the courier and AWB here.");
    }
    const cod = req.paymentMethod === "COD";
    const data = {
      pickup_location: { name: env.DELHIVERY_PICKUP_LOCATION },
      shipments: [
        {
          order: req.reference,
          name: clean(req.customer.name),
          add: clean([req.address.line1, req.address.line2, req.address.landmark].filter(Boolean).join(", ")),
          city: clean(req.address.city),
          state: clean(req.address.state),
          pin: req.address.pin,
          country: "India",
          phone: req.customer.phone,
          payment_mode: cod ? "COD" : "Prepaid",
          // Exactly what the courier collects at the door.
          cod_amount: cod ? req.total : 0,
          total_amount: req.total,
          products_desc: clean(req.items.map((i) => `${i.name} x ${i.quantity}`).join(", ")).slice(0, 250),
          quantity: String(req.items.reduce((n, i) => n + i.quantity, 0)),
          weight: req.weightGrams,
          shipping_mode: env.DELHIVERY_SHIPPING_MODE,
          ...(env.DELHIVERY_SELLER_GSTIN && { seller_gst_tin: env.DELHIVERY_SELLER_GSTIN }),
          ...(env.DELHIVERY_HSN_CODE && { hsn_code: env.DELHIVERY_HSN_CODE }),
        },
      ],
    };

    let res: CreateResponse;
    try {
      res = await providerFetch<CreateResponse>("delhivery", `${API}/api/cmu/create.json`, {
        method: "POST",
        headers: { ...auth(), "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ format: "json", data: JSON.stringify(data) }).toString(),
        timeoutMs: 30_000,
      });
    } catch (e) {
      console.error("[shipping] Delhivery booking failed:", (e as Error).message, e instanceof ProviderError ? e.body : "");
      throw rejected(`Delhivery did not confirm the booking. Check Delhivery One for order ${req.reference} before trying again.`);
    }

    const pkg = res?.packages?.[0];
    if (!pkg) {
      // A bad token or unknown warehouse is answered with HTTP 200, no packages and a cryptic internal error.
      throw rejected(
        `Delhivery refused the booking. Check the API token, the pickup location name and DELHIVERY_ENV (currently ${env.DELHIVERY_ENV}). Delhivery said: ${(res?.rmk || "no reason given").slice(0, 300)}`,
      );
    }
    if (!pkg.waybill || pkg.status?.toUpperCase() !== "SUCCESS") {
      const reason = [pkg.remarks ?? []].flat().filter(Boolean).join(" ") || res.rmk || "no reason given";
      throw rejected(`Delhivery did not accept this shipment: ${reason.slice(0, 300)}`);
    }
    // Labels are printed from Delhivery One; the API only returns short-lived links, so none is stored.
    return { providerShipmentId: pkg.waybill, awb: pkg.waybill, courier: "Delhivery", labelUrl: null, status: "BOOKED" };
  }

  async track(awb: string): Promise<TrackingResult> {
    const res = await providerFetch<TrackResponse>("delhivery", `${API}/api/v1/packages/json/?${new URLSearchParams({ waybill: awb })}`, { headers: auth() });
    const shipment = res?.ShipmentData?.[0]?.Shipment;
    const events = (shipment?.Scans ?? []).flatMap(({ ScanDetail: d }) => {
      const event = d && toEvent({ status: d.Scan, type: d.ScanType, at: d.StatusDateTime ?? d.ScanDateTime, location: d.ScannedLocation, note: d.Instructions });
      return event ? [event] : [];
    });
    return {
      status: mapDelhiveryStatus(shipment?.Status?.Status, shipment?.Status?.StatusType),
      courier: "Delhivery",
      events: events.sort((a, b) => a.occurredAt.getTime() - b.occurredAt.getTime()),
    };
  }
}
