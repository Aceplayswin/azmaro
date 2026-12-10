import supertest from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// Enable the Delhivery adapter for this file (before any app module is imported).
vi.hoisted(() => {
  process.env.SHIPPING_PROVIDER = "delhivery";
  process.env.DELHIVERY_ENV = "staging";
  process.env.DELHIVERY_API_TOKEN = "test_delhivery_token";
  process.env.DELHIVERY_PICKUP_LOCATION = "AZMARO Mumbai";
  process.env.DELHIVERY_PICKUP_PIN = "400001";
});

import type { OrderRecord, ShipmentRow } from "../src/db";
import { mapDelhiveryStatus } from "../src/integrations/shipping/delhivery";
import { address, adminClient, client, db, findRow, getApp, priceProduct, sql, uniqueEmail } from "./helpers";

const HOST = "https://staging-express.delhivery.com";
const realFetch = globalThis.fetch;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** Network is mocked: no request ever reaches Delhivery. Each test may override one of these. */
const defaults = {
  pin: (pin: string): Response => json({ delivery_codes: [{ postal_code: { pin: Number(pin), pre_paid: "Y", cod: "Y", remarks: "" } }] }),
  tat: (): Response => json({ success: true, data: { tat: 3 } }),
  create: (): Response => json({ success: true, packages: [{ status: "Success", waybill: nextAwb(), remarks: [""] }] }),
  track: (): Response => json({ ShipmentData: [] }),
};
let delhivery = { ...defaults };
let calls: Array<{ url: URL; init?: RequestInit }> = [];
let counter = 0;
const nextAwb = () => `DLV${Date.now()}${++counter}`;

beforeAll(async () => {
  await priceProduct("pinaace", 100, "1499.00");
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const url = new URL(String(input instanceof Request ? input.url : input));
    if (!url.hostname.endsWith("delhivery.com")) return realFetch(input, init);
    calls.push({ url, init });
    if (url.pathname === "/c/api/pin-codes/json/") return delhivery.pin(url.searchParams.get("filter_codes")!);
    if (url.pathname === "/api/dc/expected_tat") return delhivery.tat();
    if (url.pathname === "/api/cmu/create.json") return delhivery.create();
    if (url.pathname === "/api/v1/packages/json/") return delhivery.track();
    throw new Error(`Unexpected Delhivery call: ${url}`);
  });
});

beforeEach(() => {
  delhivery = { ...defaults };
  calls = [];
});

afterAll(() => {
  vi.restoreAllMocks();
});

const orderById = (id: string) => findRow<OrderRecord>("orders", sql`id = ${id}`);
const shipmentById = (id: string) => findRow<ShipmentRow>("shipments", sql`id = ${id}`);

async function checkout(overrides: Partial<typeof address> = {}) {
  const c = await client();
  await c.post("/api/v1/cart/items", { productSlug: "pinaace", sizeMl: 100 });
  const email = uniqueEmail("dlv");
  const res = await c.post("/api/v1/checkout", { email, phone: "9876543210", address: { ...address, ...overrides }, paymentMethod: "COD" });
  return { res, order: res.body.data?.order, email, c };
}

async function book(overrides: Partial<typeof address> = {}) {
  const placed = await checkout(overrides);
  const admin = await adminClient();
  const res = await admin.post(`/api/v1/admin/orders/${placed.order.id}/shipments`, {});
  return { ...placed, admin, res, shipment: res.body.data };
}

const sentShipment = () => {
  const call = calls.find((c) => c.url.pathname === "/api/cmu/create.json")!;
  const form = new URLSearchParams(String(call.init?.body));
  return { call, format: form.get("format"), data: JSON.parse(form.get("data")!) };
};

const scan = (awb: string, Status: string, StatusType: string, StatusDateTime: string, Instructions = Status) => ({
  Shipment: {
    Status: { Status, StatusType, StatusDateTime, StatusLocation: "Mumbai_Andheri_C (Maharashtra)", Instructions },
    PickUpDate: "2026-01-09T17:10:42.543",
    NSLCode: "X-UCI",
    Sortcode: "BOM/AND",
    ReferenceNo: "28",
    AWB: awb,
  },
});

const push = async (body: object, token = "test_courier_webhook_secret") =>
  supertest(await getApp()).post("/api/v1/shipping/webhooks/delhivery").set("X-Courier-Token", token).send(body);

describe("Delhivery status mapping", () => {
  it.each([
    ["Manifested", "UD", "BOOKED"],
    ["Not Picked", "UD", "BOOKED"],
    ["In Transit", "UD", "IN_TRANSIT"],
    ["Pending", "UD", "IN_TRANSIT"],
    ["Dispatched", "UD", "OUT_FOR_DELIVERY"],
    ["Delivered", "DL", "DELIVERED"],
    ["Undelivered", undefined, "EXCEPTION"],
    ["Lost", "UD", "EXCEPTION"],
    ["In Transit", "RT", "RETURN_TO_ORIGIN"],
    ["Dispatched", "RT", "RETURN_TO_ORIGIN"],
    ["RTO", "DL", "RETURN_TO_ORIGIN"],
    ["Canceled", "CN", "CANCELLED"],
    ["Something new", "UD", null],
  ])("%s / %s → %s", (status, type, expected) => {
    expect(mapDelhiveryStatus(status, type)).toBe(expected);
  });
});

describe("Delhivery serviceability", () => {
  const check = async (pin = "560001") => (await (await client()).post("/api/v1/shipping/serviceability", { pin })).body.data;

  it("returns Delhivery's PIN flags and transit time", async () => {
    expect(await check()).toMatchObject({ status: "SERVICEABLE", isTest: true, courier: "Delhivery", codAvailable: true, estimate: "3 days after dispatch", courierRate: null });
    const pinCall = calls.find((c) => c.url.pathname.includes("pin-codes"))!;
    expect(pinCall.url.origin).toBe(HOST);
    expect(new Headers(pinCall.init?.headers).get("authorization")).toBe("Token test_delhivery_token");
    const tat = calls.find((c) => c.url.pathname.includes("expected_tat"))!.url.searchParams;
    expect(Object.fromEntries(tat)).toEqual({ origin_pin: "400001", destination_pin: "560001", mot: "S", pdt: "B2C" });
  });

  it("gives no estimate when Delhivery has none", async () => {
    delhivery.tat = () => json({ detail: "error" }, 500);
    expect(await check()).toMatchObject({ status: "SERVICEABLE", estimate: null });
  });

  it("reports unserved and embargoed PINs", async () => {
    delhivery.pin = () => json({ delivery_codes: [] });
    expect(await check()).toMatchObject({ status: "UNSERVICEABLE", codAvailable: false });
    delhivery.pin = (pin) => json({ delivery_codes: [{ postal_code: { pin: Number(pin), pre_paid: "Y", cod: "Y", remarks: "Embargo" } }] });
    expect(await check()).toMatchObject({ status: "UNSERVICEABLE" });
  });

  it("includes cash-only PINs when checkout asks about cash on delivery", async () => {
    delhivery.pin = (pin) => json({ delivery_codes: [{ postal_code: { pin: Number(pin), pre_paid: "N", cod: "Y" } }] });
    const shopper = await client();
    const path = "/api/shipping/serviceability";
    const prepaid = await shopper.post(path, { pin: "560001" });
    expect(prepaid.body.status).toBe("unserviceable");
    const cash = await shopper.post(path, { pin: "560001", cod: true });
    expect(cash.body).toMatchObject({ status: "serviceable", codAvailable: true });
  });

  it("blocks COD checkout where Delhivery does not collect cash", async () => {
    delhivery.pin = (pin) => json({ delivery_codes: [{ postal_code: { pin: Number(pin), pre_paid: "Y", cod: "N" } }] });
    const { res } = await checkout();
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("COD_UNSERVICEABLE");
  });

  it("does not block checkout when Delhivery is down", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    delhivery.pin = () => new Response("Bad gateway", { status: 502 });
    const { res } = await checkout();
    expect(res.status).toBe(201);
  });
});

describe("Delhivery booking", () => {
  it("creates the shipment and stores the waybill", async () => {
    const { res, order, shipment } = await book({ line1: "Flat #12; B&B Towers, 100% Road" });
    expect(res.status).toBe(201);
    expect(shipment).toMatchObject({ provider: "delhivery", courier: "Delhivery", status: "BOOKED" });
    expect(shipment.awb).toMatch(/^DLV/);

    const { call, format, data } = sentShipment();
    expect(call.url.href).toBe(`${HOST}/api/cmu/create.json`);
    expect(new Headers(call.init?.headers).get("content-type")).toBe("application/x-www-form-urlencoded");
    expect(format).toBe("json");
    expect(data.pickup_location).toEqual({ name: "AZMARO Mumbai" });
    const total = Number((await orderById(order.id)).total);
    expect(data.shipments[0]).toMatchObject({
      order: order.orderNumber,
      add: "Flat 12 B B Towers, 100 Road",
      pin: "400001",
      phone: "9876543210",
      payment_mode: "COD",
      cod_amount: total,
      total_amount: total,
      weight: 500,
      shipping_mode: "Surface",
    });
    expect((await orderById(order.id)).status).toBe("PROCESSING");
  });

  it("collects the order total, not the subtotal, on COD", async () => {
    const admin = await adminClient();
    const before = (await admin.get("/api/v1/admin/settings")).body.data.shipping;
    await admin.put("/api/v1/admin/settings/shipping", { flatFeeInr: 99 });
    try {
      await book();
      expect(sentShipment().data.shipments[0].cod_amount).toBe(1598);
    } finally {
      await admin.put("/api/v1/admin/settings/shipping", { flatFeeInr: before.flatFeeInr });
    }
  });

  it("shows staff the reason when Delhivery refuses, and records nothing", async () => {
    delhivery.create = () => json({ success: false, rmk: "Internal error", packages: [{ status: "Fail", waybill: "999", remarks: ["Pickup location does not exist"] }] });
    const { res, order } = await book();
    expect(res.status).toBe(502);
    expect(res.body.error.code).toBe("COURIER_REJECTED");
    expect(res.body.message).toContain("Pickup location does not exist");
    expect((await orderById(order.id)).status).toBe("PLACED");
  });

  it("points staff to the settings when the token or warehouse is wrong", async () => {
    // What Delhivery's staging server really answers to an invalid token (HTTP 200).
    delhivery.create = () =>
      json({ rmk: "Package creation API error. Error message is 'NoneType' object has no attribute 'end_date'.", error: true, success: false, package_count: 0, upload_wbn: null, packages: [] });
    const { res } = await book();
    expect(res.status).toBe(502);
    expect(res.body.message).toMatch(/API token, the pickup location name and DELHIVERY_ENV \(currently staging\)/);
  });

  it("tells staff to check Delhivery One when the booking may or may not have gone through", async () => {
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    delhivery.create = () => new Response("Gateway timeout", { status: 504 });
    const { res, order } = await book();
    expect(res.status).toBe(502);
    expect(res.body.message).toContain(`Check Delhivery One for order ${order.orderNumber}`);
  });

  it("sends orders that need an e-waybill to Delhivery One", async () => {
    const { order } = await checkout();
    await db.run(sql`UPDATE orders SET total = 50001 WHERE id = ${order.id}`);
    const res = await (await adminClient()).post(`/api/v1/admin/orders/${order.id}/shipments`, {});
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("EWAYBILL_REQUIRED");
    expect(calls.some((c) => c.url.pathname === "/api/cmu/create.json")).toBe(false);
  });

  it("uses a new reference when an order is shipped again", async () => {
    const { order, admin, shipment } = await book();
    await admin.post(`/api/v1/admin/shipments/${shipment.id}/events`, { status: "CANCELLED", description: "Cancelled in Delhivery One" });
    calls = [];
    expect((await admin.post(`/api/v1/admin/orders/${order.id}/shipments`, {})).status).toBe(201);
    expect(sentShipment().data.shipments[0].order).toBe(`${order.orderNumber}-2`);
  });
});

describe("Delhivery tracking", () => {
  it("rejects scans without the shared secret", async () => {
    expect((await push(scan("X123", "Delivered", "DL", "2026-12-20T10:00:00"), "wrong")).status).toBe(401);
  });

  it("acknowledges scans it does not need", async () => {
    const unknownAwb = await push(scan("NOT-OURS", "Delivered", "DL", "2026-12-20T10:00:00"));
    expect(unknownAwb.status).toBe(200);
    expect(unknownAwb.body.data).toEqual({ recorded: false });
    const { shipment } = await book();
    const unknownStatus = await push(scan(shipment.awb, "Something new", "UD", "2030-01-01T10:00:00"));
    expect(unknownStatus.status).toBe(200);
    expect(unknownStatus.body.data).toEqual({ recorded: false });
  });

  it("follows a shipment to delivery, reads times as IST and settles COD", async () => {
    const { order, shipment } = await book();
    expect((await push(scan(shipment.awb, "In Transit", "UD", "2030-01-01T10:00:00.123", "Shipment picked up"))).body.data).toEqual({ recorded: true });
    expect((await orderById(order.id)).status).toBe("SHIPPED");
    const event = await findRow<{ occurredAt: Date; location: string }>("shipment_events", sql`shipmentId = ${shipment.id} AND status = 'IN_TRANSIT'`);
    expect(event.occurredAt.toISOString()).toBe("2030-01-01T04:30:00.123Z");
    await push(scan(shipment.awb, "Delivered", "DL", "2030-01-03T15:00:00", "Delivered to consignee"));
    expect(await orderById(order.id)).toMatchObject({ status: "DELIVERED", paymentStatus: "PAID" });
  });

  it("merges pushed and polled scans without repeating them or moving the status back", async () => {
    const { order, email, c, shipment } = await book();
    await push(scan(shipment.awb, "Dispatched", "UD", "2030-01-03T09:00:00.500", "Out for delivery"));
    const detail = (Scan: string, at: string, Instructions: string) => ({
      ScanDetail: { Scan, ScanType: "UD", ScanDateTime: at, StatusDateTime: at, ScannedLocation: "Mumbai", Instructions },
    });
    delhivery.track = () =>
      json({
        ShipmentData: [
          {
            Shipment: {
              Status: { Status: "Dispatched", StatusType: "UD" },
              Scans: [detail("Dispatched", "2030-01-03T09:00:00", "Out for delivery"), detail("In Transit", "2030-01-02T09:00:00", "Bag received")],
            },
          },
        ],
      });
    const tracked = await c.post("/api/v1/tracking/lookup", { orderNumber: order.orderNumber, contact: email });
    expect(tracked.body.data.shipments[0].events.map((e: { status: string }) => e.status)).toEqual(["BOOKED", "IN_TRANSIT", "OUT_FOR_DELIVERY"]);
    expect((await shipmentById(shipment.id)).status).toBe("OUT_FOR_DELIVERY");
  });

  it("marks a returning parcel as returned, never as delivered", async () => {
    const { order, shipment } = await book();
    await push(scan(shipment.awb, "In Transit", "UD", "2030-01-01T10:00:00"));
    await push(scan(shipment.awb, "In Transit", "RT", "2030-01-05T10:00:00", "Returning to origin"));
    await push(scan(shipment.awb, "RTO", "DL", "2030-01-08T10:00:00", "Returned to warehouse"));
    expect(await orderById(order.id)).toMatchObject({ status: "RETURNED", paymentStatus: "COD_PENDING" });
    expect((await shipmentById(shipment.id)).status).toBe("RETURN_TO_ORIGIN");
  });
});
