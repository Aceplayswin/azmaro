import { apiFetch } from "@/lib/api/client";
import type { Order, RazorpayAction } from "@/types/api";

/**
 * Razorpay Checkout in the browser. Card, UPI and bank details are entered only in
 * Razorpay's window; AZMARO's API verifies the result before an order counts as paid.
 */
const SCRIPT_URL = "https://checkout.razorpay.com/v1/checkout.js";

interface RazorpayResult {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

type RazorpayConstructor = new (options: Record<string, unknown>) => { open(): void };

const razorpayGlobal = () => (window as unknown as { Razorpay?: RazorpayConstructor }).Razorpay;

let loading: Promise<RazorpayConstructor> | null = null;

/** Loads Razorpay's script once; a failed load can be tried again. */
export function loadRazorpay(): Promise<RazorpayConstructor> {
  const ready = razorpayGlobal();
  if (ready) return Promise.resolve(ready);
  loading ??= new Promise<RazorpayConstructor>((resolve, reject) => {
    const fail = () => {
      loading = null;
      script.remove();
      reject(new PaymentError("We couldn't open the payment window. Please check your connection and try again."));
    };
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      const loaded = razorpayGlobal();
      if (loaded) resolve(loaded);
      else fail();
    };
    script.onerror = fail;
    document.head.appendChild(script);
  });
  return loading;
}

/** An error whose message can be shown to the customer. */
export class PaymentError extends Error {}

async function post<T>(path: `/api/${string}`, body: object): Promise<T> {
  let res: Response;
  let data: (T & { ok?: boolean; message?: string }) | null;
  try {
    res = await apiFetch(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    data = (await res.json()) as T & { ok?: boolean; message?: string };
  } catch {
    throw new PaymentError("We couldn't reach the server. Please check your connection and try again.");
  }
  if (!res.ok || !data?.ok) throw new PaymentError(data?.message ?? "Something went wrong. Please try again.");
  return data;
}

/** Opens Razorpay's window. Resolves with the result, or null when the customer closes it. */
async function openWindow(action: RazorpayAction): Promise<RazorpayResult | null> {
  const Razorpay = await loadRazorpay();
  return new Promise((resolve) => {
    new Razorpay({
      key: action.keyId,
      order_id: action.providerOrderId,
      amount: action.amountPaise,
      currency: action.currency,
      name: action.name,
      description: action.description,
      prefill: { ...action.prefill, method: action.method.toLowerCase() },
      theme: { color: "#a9844b" },
      handler: (result: RazorpayResult) => resolve(result),
      modal: { ondismiss: () => resolve(null), confirm_close: true },
    }).open();
  });
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type PaymentOutcome =
  | { status: "paid"; order: Order }
  /** The customer closed the window without paying. */
  | { status: "dismissed" }
  /** Razorpay took the payment but our check didn't complete; the webhook settles it. */
  | { status: "confirming" };

/** Full payment for a saved order: start (or reopen) it, show Razorpay, verify the result. */
export async function payForOrder(orderNumber: string): Promise<PaymentOutcome> {
  const { payment } = await post<{ payment: { clientAction: RazorpayAction | null; message: string } }>("/api/payments/start", { orderNumber });
  if (!payment.clientAction) throw new PaymentError(payment.message);
  const result = await openWindow(payment.clientAction);
  if (!result) return { status: "dismissed" };
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const { order } = await post<{ order: Order }>("/api/payments/verify", { orderNumber, ...result });
      return { status: "paid", order };
    } catch {
      if (attempt < 3) await wait(attempt * 1500);
    }
  }
  return { status: "confirming" };
}

/** Online order that still needs paying (test orders without a gateway can't be paid). */
export const needsPayment = (o: Order) => o.status === "awaiting_payment" && o.paymentMethod !== "cod" && o.paymentStatus !== "not_collected";

// ─── Hand-over to the confirmation page ───

const LAST_ORDER_KEY = "azmaro.last-order";
const AUTO_PAY_KEY = "azmaro.auto-pay";

/** Remember an order for the confirmation page, which opens the payment window itself if `pay` is set. */
export function rememberOrder(order: Order, { pay = false } = {}) {
  sessionStorage.setItem(LAST_ORDER_KEY, JSON.stringify(order));
  if (pay) sessionStorage.setItem(AUTO_PAY_KEY, order.orderNumber);
}

export const readRememberedOrder = () => sessionStorage.getItem(LAST_ORDER_KEY);

/** True once per hand-over, so a refresh never reopens the payment window by itself. */
export function takeAutoPay(orderNumber: string) {
  if (sessionStorage.getItem(AUTO_PAY_KEY) !== orderNumber) return false;
  sessionStorage.removeItem(AUTO_PAY_KEY);
  return true;
}

export const confirmationHref = (orderNumber: string) => `/checkout/confirmation?order=${encodeURIComponent(orderNumber)}`;
