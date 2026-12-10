"use client";

import { apiFetch } from "@/lib/api/client";
import { useEffect, useMemo, useState } from "react";
import { useCart } from "@/lib/cart";
import { useCheckoutPrefs } from "@/lib/cart/checkout-prefs";
import { cartSubtotal, computeTotals, resolveLines } from "@/lib/cart/pricing";
import type { ProductSummary } from "@/lib/catalogue/summary";
import { validatePin } from "@/lib/validation";
import type { ServiceabilityResult } from "@/types/api";

interface DiscountState {
  code: string;
  linesKey: string;
  amount: number;
  valid: boolean;
  message: string;
}

/**
 * Bag / checkout quote. Discount and delivery values come from the server
 * (configured codes and the shipping adapter) – never from client guesses.
 */
export function useOrderQuote(products: ProductSummary[], checkoutPin?: string, checkCod = false) {
  const { lines, count, setQty, remove, clear } = useCart();
  const prefs = useCheckoutPrefs();
  const resolved = useMemo(() => resolveLines(lines, products), [lines, products]);
  const purchasable = useMemo(() => resolved.filter((l) => l.available), [resolved]);
  const subtotal = cartSubtotal(purchasable);
  const linesKey = JSON.stringify(purchasable.map((l) => [l.slug, l.sizeMl, l.qty]));

  const [discount, setDiscount] = useState<DiscountState | null>(null);
  const [lookup, setLookup] = useState<{ pin: string; subtotal: number; cod: boolean; result: ServiceabilityResult | null } | null>(null);

  // (Re)validate the stored discount code whenever the bag changes.
  useEffect(() => {
    const code = prefs.discountCode;
    if (!code || !purchasable.length) return;
    let cancelled = false;
    apiFetch("/api/discount", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, lines: purchasable.map(({ slug, sizeMl, qty }) => ({ slug, sizeMl, qty })) }),
      signal: AbortSignal.timeout(15000),
    })
      .then((r) => r.json())
      .then((d: Pick<DiscountState, "amount" | "valid" | "message">) => {
        if (!cancelled) setDiscount({ code, linesKey, amount: d.amount ?? 0, valid: Boolean(d.valid), message: d.message || "This code couldn’t be applied." });
      })
      .catch(() => {
        if (!cancelled) setDiscount({ code, linesKey, amount: 0, valid: false, message: "We couldn’t check this code. Remove it or try again from your bag." });
      });
    return () => {
      cancelled = true;
    };
  }, [prefs.discountCode, purchasable, linesKey]);

  const activeDiscount = discount?.code === prefs.discountCode && discount.linesKey === linesKey ? discount : null;
  const discountAmount = activeDiscount?.valid ? activeDiscount.amount : 0;
  // The order API calculates the delivery fee after the coupon discount.
  const deliverySubtotal = Math.max(0, Math.round((subtotal - discountAmount) * 100) / 100);
  const pin = checkoutPin ?? prefs.pin;
  const validPin = pin && !validatePin(pin) ? pin : null;
  const hasItems = purchasable.length > 0;

  useEffect(() => {
    if (!validPin || !hasItems) return;
    let cancelled = false;
    apiFetch("/api/shipping/serviceability", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ pin: validPin, subtotal: deliverySubtotal, cod: checkCod }),
      signal: AbortSignal.timeout(15000),
    })
      .then(async (r) => {
        const d = (await r.json()) as ServiceabilityResult;
        // Ignore error replies (e.g. rate limited) – they carry no fee and would show as NaN.
        if (!r.ok || typeof d.status !== "string") throw new Error("delivery check failed");
        return d;
      })
      .catch(() => null)
      .then((result) => {
        if (!cancelled) setLookup({ pin: validPin, subtotal: deliverySubtotal, cod: checkCod, result });
      });
    return () => {
      cancelled = true;
    };
  }, [validPin, deliverySubtotal, checkCod, hasItems]);

  const currentLookup = lookup && lookup.pin === validPin && lookup.subtotal === deliverySubtotal && lookup.cod === checkCod ? lookup : null;
  const delivery = currentLookup?.result ?? null;
  const deliveryFee =
    delivery && delivery.status !== "unserviceable" && typeof delivery.fee === "number" && Number.isFinite(delivery.fee) ? delivery.fee : null;
  const totals = computeTotals(resolved, discountAmount, deliveryFee);

  return {
    lines: resolved,
    purchasable,
    count,
    totals,
    discount: activeDiscount,
    delivery,
    deliveryPin: validPin,
    checkingDelivery: Boolean(validPin && hasItems && !currentLookup),
    prefs,
    setQty,
    remove,
    clear,
  };
}
