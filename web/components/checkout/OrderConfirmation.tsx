"use client";

import { apiFetch } from "@/lib/api/client";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { EmptyState, Notice } from "@/components/ui/States";
import { Star8 } from "@/components/ui/Artwork";
import type { Order } from "@/types/api";
import { formatDateTime, formatPrice } from "@/lib/utils";
import { needsPayment, PaymentError, payForOrder, readRememberedOrder, rememberOrder, takeAutoPay } from "@/lib/payments/razorpay";

const PAYMENT_LABEL: Record<Order["paymentMethod"], string> = {
  upi: "UPI",
  card: "Card",
  netbanking: "Net banking",
  cod: "Cash on delivery",
};

const PAYMENT_STATUS: Record<Order["paymentStatus"], string> = {
  not_collected: "Not collected (test order)",
  pending: "Awaiting payment",
  cod_pending: "Pay on delivery",
  paid: "Paid",
  failed: "Payment failed",
};

export function OrderConfirmation() {
  const params = useSearchParams();
  const raw = useSyncExternalStore(
    () => () => {},
    readRememberedOrder,
    () => null,
  );
  const orderNumber = params.get("order");
  // Newer state of the same order, once it has been paid or re-checked.
  const [latest, setLatest] = useState<Order | null>(null);
  const update = useCallback((o: Order) => {
    rememberOrder(o);
    setLatest(o);
  }, []);
  let order: Order | null = null;
  try {
    order = raw ? (JSON.parse(raw) as Order) : null;
  } catch {
    order = null;
  }

  if (!order || order.orderNumber !== orderNumber) {
    return (
      <EmptyState
        title="Order details unavailable"
        description="We can only show confirmation details in the browser session that placed the order. Use Track order with your order number and contact details."
      >
        <ButtonLink href="/track-order">Track an order</ButtonLink>
        <ButtonLink href="/shop" variant="secondary">
          Continue shopping
        </ButtonLink>
      </EmptyState>
    );
  }

  if (latest?.orderNumber === orderNumber) order = latest;
  const unpaid = needsPayment(order);

  return (
    <div className="mx-auto max-w-3xl">
      <div className="text-center">
        <Star8 className="mx-auto size-14 text-gold" />
        <p className="az-eyebrow mt-6">{unpaid ? "Payment pending" : order.demo ? "Test order received" : "Order received"}</p>
        <h1 className="az-h1 mt-3">{unpaid ? `Almost there, ${order.address.fullName.split(" ")[0]}.` : `Thank you, ${order.address.fullName.split(" ")[0]}.`}</h1>
        <p className="mt-4 text-sm text-ink-2">
          Order <span className="font-semibold text-ink">{order.orderNumber}</span> · {formatDateTime(order.createdAt)}
        </p>
      </div>

      {unpaid && <PaymentPanel key={order.orderNumber} order={order} onUpdate={update} />}

      {order.demo && (
        <Notice tone="demo" title="Test mode" className="mt-8">
          {order.paymentStatus === "not_collected"
            ? "This is a test order. Payment and courier integrations are not connected, so no payment was taken and nothing will be shipped."
            : "This is a test order. Nothing will be shipped."}
        </Notice>
      )}

      <div className="mt-10 grid gap-5 md:grid-cols-2">
        <section className="az-panel p-6" aria-labelledby="conf-payment">
          <h2 id="conf-payment" className="az-label text-gold">
            Payment
          </h2>
          <p className="mt-3 text-sm">{PAYMENT_LABEL[order.paymentMethod]}</p>
          <p className="mt-1 text-xs text-ink-2">Status: {PAYMENT_STATUS[order.paymentStatus]}</p>
        </section>
        <section className="az-panel p-6" aria-labelledby="conf-address">
          <h2 id="conf-address" className="az-label text-gold">
            Delivery address
          </h2>
          <address className="mt-3 text-sm leading-relaxed not-italic text-ink-2">
            <span className="text-ink">{order.address.fullName}</span>
            <br />
            {order.address.addressLine}
            {order.address.landmark ? `, ${order.address.landmark}` : ""}
            <br />
            {order.address.city}, {order.address.state} {order.address.pin}
          </address>
        </section>
      </div>

      <section className="az-panel mt-5 p-6" aria-labelledby="conf-summary">
        <h2 id="conf-summary" className="az-label text-gold">
          Order summary
        </h2>
        <ul className="mt-4 divide-y divide-line-soft">
          {order.lines.map((l) => (
            <li key={`${l.slug}-${l.sizeMl}`} className="flex justify-between gap-4 py-3 text-sm">
              <span>
                <span className="text-[0.6rem] font-bold tracking-[0.2em] text-gold uppercase">{l.brandName}</span>
                <br />
                {l.name} · {l.sizeMl} ml × {l.qty}
              </span>
              <span className="font-semibold tabular-nums">{formatPrice(l.lineTotal)}</span>
            </li>
          ))}
        </ul>
        <dl className="mt-4 space-y-2 border-t border-line-soft pt-4 text-sm">
          <div className="flex justify-between">
            <dt className="text-ink-2">Subtotal</dt>
            <dd className="tabular-nums">{formatPrice(order.subtotal)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-ink-2">Discount</dt>
            <dd className="tabular-nums">{order.discount ? `– ${formatPrice(order.discount)}` : formatPrice(0)}</dd>
          </div>
          <div className="flex justify-between">
            <dt className="text-ink-2">Delivery</dt>
            <dd className="tabular-nums">{order.delivery === null ? "To be confirmed" : order.delivery === 0 ? "Free" : formatPrice(order.delivery)}</dd>
          </div>
          <div className="flex justify-between pt-2 text-base font-bold">
            <dt>Total</dt>
            <dd className="tabular-nums">{formatPrice(order.total)}</dd>
          </div>
        </dl>
      </section>

      <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
        <ButtonLink href={`/track-order?order=${encodeURIComponent(order.orderNumber)}`}>Track order</ButtonLink>
        <ButtonLink href="/shop" variant="secondary">
          Continue shopping
        </ButtonLink>
      </div>
    </div>
  );
}

/** Pays for a saved online order with Razorpay; opens by itself when arriving from checkout. */
function PaymentPanel({ order, onUpdate }: { order: Order; onUpdate: (o: Order) => void }) {
  const { orderNumber } = order;
  const [state, setState] = useState<"idle" | "paying" | "dismissed" | "confirming">("idle");
  const [error, setError] = useState<string | null>(null);

  /** The order may already be paid (Razorpay's webhook, or another tab). */
  const refresh = useCallback(async () => {
    const res = await apiFetch("/api/orders", { cache: "no-store" }).catch(() => null);
    const data = res?.ok ? ((await res.json()) as { orders?: Order[] }) : null;
    const current = data?.orders?.find((o) => o.orderNumber === orderNumber);
    if (current && !needsPayment(current)) onUpdate(current);
  }, [orderNumber, onUpdate]);

  const pay = useCallback(async () => {
    setState("paying");
    setError(null);
    try {
      const outcome = await payForOrder(orderNumber);
      if (outcome.status === "paid") return onUpdate(outcome.order);
      setState(outcome.status);
    } catch (e) {
      setState("idle");
      setError(e instanceof PaymentError ? e.message : "We couldn't start the payment. Please try again.");
    }
    await refresh();
  }, [orderNumber, onUpdate, refresh]);

  useEffect(() => {
    const start = takeAutoPay(orderNumber) ? pay : refresh;
    void Promise.resolve().then(start);
  }, [orderNumber, pay, refresh]);

  // Razorpay took the payment: keep checking until our server has recorded it.
  useEffect(() => {
    if (state !== "confirming") return;
    const timer = setInterval(() => void refresh(), 5000);
    return () => clearInterval(timer);
  }, [state, refresh]);

  if (state === "confirming")
    return (
      <Notice className="mt-8" title="Confirming your payment">
        Razorpay has received your payment and we&apos;re confirming it. Please don&apos;t pay again – this page updates by itself, and
        the order will show as paid in your account.
      </Notice>
    );

  return (
    <div className="mt-8 text-center">
      {error && (
        <Notice tone="error" className="mb-5 text-left">
          {error}
        </Notice>
      )}
      <Button onClick={pay} disabled={state === "paying"}>
        {state === "paying" ? "Opening Razorpay…" : `Pay ${formatPrice(order.total)}`}
      </Button>
      <p className="mt-3 text-xs text-muted" aria-live="polite">
        {state === "dismissed"
          ? "The payment wasn't completed. Your order is saved, and you can pay now or later from My orders."
          : "UPI, cards and net banking, in Razorpay's secure window."}
      </p>
    </div>
  );
}
