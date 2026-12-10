"use client";

import { ChevronDown, ShoppingBag } from "lucide-react";
import Image from "next/image";
import { useState } from "react";
import { OrderSummaryRows } from "@/components/cart/OrderSummary";
import type { useOrderQuote } from "@/components/cart/useOrderQuote";
import { ProductArtwork } from "@/components/ui/Artwork";
import { QuantitySelector } from "@/components/ui/QuantitySelector";
import { MAX_QTY } from "@/lib/cart";
import { mrpSavings } from "@/lib/cart/pricing";
import { cn, formatPrice, pluralise } from "@/lib/utils";

type Quote = ReturnType<typeof useOrderQuote>;

export function CheckoutSummary({ quote, pending }: { quote: Quote; pending: boolean }) {
  const [expanded, setExpanded] = useState(false);
  const [editing, setEditing] = useState(false);
  const items = quote.purchasable;
  const count = items.reduce((n, line) => n + line.qty, 0);
  const countLabel = pluralise(count, "item");
  const code = quote.prefs.discountCode;

  return (
    <aside aria-label="Order summary" className="min-w-0 rounded-lg border border-line bg-card lg:sticky lg:top-6 lg:col-start-2 lg:row-start-1">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls="checkout-summary-details"
        onClick={() => setExpanded(!expanded)}
        className="flex w-full items-center gap-3 px-4 py-3 text-left sm:px-6 lg:hidden"
      >
        <ShoppingBag className="size-5 shrink-0 text-gold" aria-hidden />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">Order summary</span>
          <span className="block text-xs text-ink-2">{countLabel}</span>
        </span>
        <span className="text-right">
          {quote.totals.delivery === null && <span className="block text-xs text-ink-2">Estimated</span>}
          <span className="text-base font-semibold tabular-nums">{formatPrice(quote.totals.total)}</span>
        </span>
        <ChevronDown className={cn("size-4 shrink-0 text-gold transition-transform", expanded && "rotate-180")} aria-hidden />
      </button>

      <div id="checkout-summary-details" className={cn("border-t border-line-soft p-4 sm:p-6 lg:block lg:border-0", !expanded && "hidden")}>
        <h2 className="hidden font-serif text-3xl lg:block">Order summary</h2>
        <div className="flex items-center justify-between gap-3 text-sm">
          <span className="text-ink-2">{countLabel}</span>
          <button type="button" aria-expanded={editing} onClick={() => setEditing(!editing)} disabled={pending} className="min-h-11 text-gold-light underline-offset-4 hover:underline">
            {editing ? "Done editing" : "Edit items"}
          </button>
        </div>
        <ul className="divide-y divide-line-soft border-y border-line-soft">
          {items.map((line) => (
            <li key={`${line.slug}-${line.sizeMl}`} className="grid grid-cols-[3.25rem_minmax(0,1fr)_auto] items-center gap-x-3 py-4">
              <div className="relative aspect-[4/5] overflow-hidden rounded-sm border border-line-soft">
                {line.product.image ? (
                  <Image src={line.product.image.src} alt="" fill sizes="52px" className="object-cover" />
                ) : (
                  <ProductArtwork brandName={line.product.brandName} name={line.product.name} size="thumb" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-xs text-ink-2">{line.product.brandName}</p>
                <p className="font-serif text-xl leading-tight">{line.product.name}</p>
                <p className="mt-1 text-xs text-ink-2">{line.sizeMl} ml · Qty {line.qty}</p>
              </div>
              <p className="text-sm font-semibold tabular-nums">{formatPrice(line.lineTotal ?? 0)}</p>
              {editing && (
                <div className="col-span-3 mt-3 flex items-center justify-end gap-4">
                  <QuantitySelector
                    size="sm"
                    label={`Quantity for ${line.product.name}, ${line.sizeMl} ml`}
                    value={line.qty}
                    max={MAX_QTY}
                    disabled={pending}
                    onChange={(qty) => quote.setQty(line, qty)}
                  />
                  <button type="button" disabled={pending} onClick={() => quote.remove(line)} aria-label={`Remove ${line.product.name}, ${line.sizeMl} ml`} className="min-h-11 text-xs text-ink-2 underline underline-offset-4 hover:text-danger">
                    Remove
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
        <OrderSummaryRows
          className="mt-5"
          totals={quote.totals}
          mrpSavings={mrpSavings(items)}
          deliveryHint={!quote.deliveryPin ? "Enter your PIN code" : quote.checkingDelivery ? "Checking…" : undefined}
          compact
        />
        {code && (
          <div className="mt-3 flex items-baseline justify-between gap-3 text-xs">
            <p role="status" className={quote.discount?.valid === false ? "text-danger" : "text-ink-2"}>
              {quote.discount ? quote.discount.valid ? `Code ${code} applied.` : quote.discount.message : `Checking code ${code}…`}
            </p>
            <button type="button" disabled={pending} onClick={() => quote.prefs.setDiscountCode(null)} aria-label={`Remove code ${code}`} className="min-h-11 shrink-0 text-gold-light underline-offset-4 hover:underline">Remove</button>
          </div>
        )}
      </div>
    </aside>
  );
}
