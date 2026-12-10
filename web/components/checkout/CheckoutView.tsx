"use client";

import { ArrowRight, LockKeyhole, Plus, Truck } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { addressesFromOrders, type DeliveryDetails } from "@/components/account/AccountView";
import { useOrderQuote } from "@/components/cart/useOrderQuote";
import { Field, SelectField } from "@/components/forms/Field";
import { Button, ButtonLink } from "@/components/ui/Button";
import { EmptyState, LoadingState, Notice } from "@/components/ui/States";
import { apiFetch } from "@/lib/api/client";
import type { ProductSummary } from "@/lib/catalogue/summary";
import { confirmationHref, loadRazorpay, needsPayment, rememberOrder } from "@/lib/payments/razorpay";
import { loginHref, signOut, useSession } from "@/lib/session";
import { useHydrated } from "@/lib/store/persistent-store";
import { cn, formatPrice } from "@/lib/utils";
import { INDIAN_STATES, validateEmail, validatePhone, validatePin, validateRequired } from "@/lib/validation";
import type { Order, PaymentMethod, ServiceabilityResult, SessionUser } from "@/types/api";
import { CheckoutSummary } from "./CheckoutSummary";

const PAYMENT_LABELS: Record<PaymentMethod, string> = {
  upi: "UPI",
  card: "Credit or debit card",
  netbanking: "Net banking",
  cod: "Cash on delivery",
};

interface CheckoutProps {
  products: ProductSummary[];
  testMode: boolean;
  availableMethods: PaymentMethod[];
  codLimit: number | null;
}

type Errors = Partial<Record<keyof DeliveryDetails | "email", string | null>>;

function newAddress(fullName: string, pin: string): DeliveryDetails {
  return { fullName, pin, phone: "", addressLine: "", landmark: "", city: "", state: "" };
}

export function CheckoutView(props: CheckoutProps) {
  const hydrated = useHydrated();
  const user = useSession();
  const router = useRouter();

  useEffect(() => {
    if (user === null) router.replace(loginHref("/checkout"));
  }, [user, router]);

  if (!hydrated || !user) return <LoadingState label="Preparing checkout" />;
  return <CheckoutForm key={user.email} user={user} {...props} />;
}

function CheckoutForm({ user, products, testMode, availableMethods, codLimit }: CheckoutProps & { user: SessionUser }) {
  const router = useRouter();
  const params = useSearchParams();
  const [reviewReady, setReviewReady] = useState(false);
  const [payment, setPayment] = useState<PaymentMethod>(availableMethods[0] ?? "cod");
  const [saved, setSaved] = useState<DeliveryDetails[]>([]);
  const [draft, setDraft] = useState<DeliveryDetails | null>(null);
  const [landmarkOpen, setLandmarkOpen] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [placed, setPlaced] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const paymentStep = params.get("step") === "payment";
  const isDelivery = !paymentStep || !reviewReady;
  const previousStep = useRef(isDelivery);
  // Before a method is chosen, include PINs served only by cash on delivery.
  const checkCod = isDelivery ? availableMethods.includes("cod") : payment === "cod";
  const quote = useOrderQuote(products, draft?.pin ?? saved[0]?.pin, checkCod);
  const details = draft ?? saved[0] ?? newAddress(user.name, quote.prefs.pin ?? "");
  const items = quote.purchasable;
  const payOnline = payment !== "cod" && !testMode;

  useEffect(() => {
    let cancelled = false;
    apiFetch("/api/orders", { cache: "no-store" })
      .then((r) => r.ok ? r.json() : null)
      .then((data: { orders?: Order[] } | null) => {
        if (!cancelled && data?.orders) setSaved(addressesFromOrders(data.orders));
      })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!isDelivery && payOnline) loadRazorpay().catch(() => undefined);
  }, [isDelivery, payOnline]);

  // Delivery details stay in memory. A reload or direct link starts with the form.
  useEffect(() => {
    if (paymentStep && !reviewReady) {
      const url = new URL(window.location.href);
      url.searchParams.delete("step");
      window.history.replaceState(null, "", url);
    }
    if (previousStep.current !== isDelivery) {
      previousStep.current = isDelivery;
      headingRef.current?.focus({ preventScroll: true });
      headingRef.current?.scrollIntoView({ block: "start" });
    }
  }, [paymentStep, reviewReady, isDelivery]);

  if (placed) return <LoadingState label="Opening your order" />;
  if (!items.length) {
    const empty = !quote.count;
    return (
      <EmptyState title={empty ? "Your bag is empty" : "Your items are unavailable"} description={empty ? "Add a fragrance to your bag to check out." : "Review your bag to choose an available fragrance."}>
        <ButtonLink href={empty ? "/shop" : "/bag"}>{empty ? "Shop fragrances" : "Review bag"}</ButtonLink>
      </EmptyState>
    );
  }
  if (!availableMethods.length) {
    return (
      <EmptyState title="Checkout is temporarily unavailable" description="Contact us for help placing your order.">
        <ButtonLink href="/contact">Contact us</ButtonLink>
      </EmptyState>
    );
  }

  const update = (key: keyof DeliveryDetails) => (event: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
    const value = key === "pin" ? event.target.value.replace(/\D/g, "").slice(0, 6) : event.target.value;
    setDraft({ ...details, [key]: value });
    setReviewReady(false);
    if (key === "landmark") setLandmarkOpen(true);
    if (errors[key]) setErrors((previous) => ({ ...previous, [key]: null }));
    if (key === "pin" && !validatePin(value)) quote.prefs.setPin(value);
  };

  const focusField = (name: string) => formRef.current?.querySelector<HTMLElement>(`[name="${name}"]`)?.focus();
  const deliveryUnavailable = quote.delivery?.status === "unserviceable";
  let codReason: string | null = null;
  if (codLimit !== null && quote.totals.total > codLimit) codReason = `Available for orders up to ${formatPrice(codLimit)}.`;
  else if (quote.delivery?.status === "serviceable" && quote.delivery.codAvailable === false) codReason = "Unavailable for this PIN code.";
  const couponInvalid = quote.discount?.valid === false;
  const checkingTotal = quote.checkingDelivery || Boolean(quote.prefs.discountCode && !quote.discount);
  const canPlaceOrder = availableMethods.includes(payment) && !checkingTotal && !deliveryUnavailable && !couponInvalid && !(payment === "cod" && codReason);
  let orderLabel = "Place order";
  if (pending) orderLabel = "Placing order…";
  else if (checkingTotal) orderLabel = "Checking total…";
  else if (testMode) orderLabel = "Place test order";
  else if (payOnline) orderLabel = quote.totals.delivery === null ? "Continue to Razorpay" : `Pay ${formatPrice(quote.totals.total)}`;
  else if (quote.totals.delivery !== null) orderLabel = `Place order · ${formatPrice(quote.totals.total)}`;

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pending) return;
    setSubmitError(null);
    if (isDelivery) {
      const nextErrors: Errors = {
        email: validateEmail(user.email),
        fullName: validateRequired(details.fullName, "full name"),
        phone: validatePhone(details.phone),
        addressLine: validateRequired(details.addressLine, "address", 5),
        city: validateRequired(details.city, "city"),
        pin: validatePin(details.pin) ?? (deliveryUnavailable ? "Enter a different PIN code for delivery." : null),
        state: details.state ? null : "Please choose your state.",
      };
      setErrors(nextErrors);
      const firstInvalid = Object.keys(nextErrors).find((name) => nextErrors[name as keyof Errors]);
      if (firstInvalid) {
        focusField(firstInvalid);
        return;
      }
      setDraft(details);
      quote.prefs.setPin(details.pin);
      setReviewReady(true);
      const url = new URL(window.location.href);
      url.searchParams.set("step", "payment");
      window.history.pushState(null, "", url);
      return;
    }
    if (!canPlaceOrder) return;

    setPending(true);
    try {
      const { phone, ...address } = details;
      const res = await apiFetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: user.email, phone, address, paymentMethod: payment,
          discountCode: quote.prefs.discountCode,
          lines: items.map(({ slug, sizeMl, qty }) => ({ slug, sizeMl, qty })),
        }),
      });
      const data = (await res.json()) as { ok: boolean; order?: Order; message?: string };
      if (!res.ok || !data.ok || !data.order) {
        setSubmitError(data.message ?? "We couldn’t place your order. Please try again.");
        return;
      }
      setPlaced(true);
      let destination = confirmationHref(data.order.orderNumber);
      try {
        rememberOrder(data.order, { pay: needsPayment(data.order) });
      } catch {
        // The order is saved even if this browser blocks session storage.
        destination = "/account";
      }
      quote.clear();
      quote.prefs.setDiscountCode(null);
      router.push(destination);
    } catch {
      setSubmitError("We couldn’t reach the server. Check your connection and try again.");
    } finally {
      setPending(false);
    }
  };

  const savedIndex = saved.indexOf(details);
  const feedback = !validatePin(details.pin) ? (
    <DeliveryFeedback delivery={quote.delivery} checking={quote.checkingDelivery} testMode={testMode} />
  ) : null;

  return (
    <>
      <header className="mb-5 sm:mb-8">
        <p className="mb-2 flex items-center gap-2 text-xs font-semibold text-ink-2 sm:text-sm">
          <LockKeyhole className="size-3.5 text-gold" aria-hidden /> Secure checkout
          <span aria-hidden className="mx-1 h-3 border-l border-line" />
          Step {isDelivery ? "1" : "2"} of 2
        </p>
        <h1 ref={headingRef} tabIndex={-1} className="az-h1 outline-none">{isDelivery ? "Delivery details" : "Review and pay"}</h1>
      </header>

      {testMode && <Notice tone="demo" className="mb-5">Test checkout. Payments and deliveries are simulated.</Notice>}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,0.68fr)] lg:gap-14">
        <CheckoutSummary quote={quote} pending={pending} />
        <form ref={formRef} onSubmit={submit} noValidate aria-label={isDelivery ? "Delivery details" : "Review and pay"} className="min-w-0 lg:col-start-1 lg:row-start-1">
          {isDelivery ? (
            <>
              <div className="mb-5 flex flex-wrap items-center justify-between gap-x-4 border-b border-line-soft pb-4">
                <div className="min-w-0">
                  <p className="text-xs text-ink-2">Order email</p>
                  <p className="text-sm font-medium wrap-anywhere">{user.email}</p>
                  {errors.email && <p className="text-xs text-danger">{errors.email}</p>}
                </div>
                <button type="button" name="email" onClick={() => void signOut()} className="min-h-11 text-sm text-gold-light underline-offset-4 hover:underline">
                  Switch account
                </button>
              </div>

              {saved.length > 0 && (
                <div className="mb-5">
                  <label className="az-field-label" htmlFor="saved-address">Saved address</label>
                  <select
                    id="saved-address"
                    className="az-input"
                    value={savedIndex === -1 ? "current" : savedIndex}
                    onChange={(event) => {
                      const selected = saved[Number(event.target.value)] ?? newAddress(user.name, "");
                      setDraft(selected);
                      setReviewReady(false);
                      setLandmarkOpen(false);
                      setErrors({});
                    }}
                  >
                    {saved.map((address, index) => (
                      <option key={`${address.addressLine}-${address.pin}`} value={index}>{address.addressLine}, {address.city} {address.pin}</option>
                    ))}
                    {savedIndex === -1 && <option value="current" hidden>{details.addressLine ? "Edited address" : "New address"}</option>}
                    <option value="new">Enter a new address</option>
                  </select>
                </div>
              )}

              <div className="grid gap-x-4 gap-y-4 sm:grid-cols-2">
                <Field label="Full name" name="fullName" autoComplete="name" maxLength={120} value={details.fullName} onChange={update("fullName")} error={errors.fullName} required />
                <Field label="Mobile number" name="phone" type="tel" inputMode="tel" autoComplete="tel-national" prefix="+91" placeholder="10-digit number" value={details.phone} onChange={update("phone")} error={errors.phone} required />
                <Field label="Street address" name="addressLine" autoComplete="address-line1" maxLength={255} placeholder="Flat or house number, street and locality" value={details.addressLine} onChange={update("addressLine")} error={errors.addressLine} wrapperClassName="sm:col-span-2" required />
                {landmarkOpen || details.landmark ? (
                  <Field label="Landmark (optional)" name="landmark" maxLength={120} value={details.landmark} onChange={update("landmark")} wrapperClassName="sm:col-span-2" />
                ) : (
                  <button
                    type="button"
                    onClick={() => { setLandmarkOpen(true); requestAnimationFrame(() => focusField("landmark")); }}
                    className="-my-2 inline-flex min-h-11 items-center gap-1.5 justify-self-start text-sm text-gold-light hover:underline sm:col-span-2"
                  >
                    <Plus className="size-4" aria-hidden /> Add a landmark (optional)
                  </button>
                )}
                <div className="grid grid-cols-2 gap-x-4 gap-y-4 sm:col-span-2 md:grid-cols-[1fr_0.8fr_1.4fr]">
                  <Field label="City" name="city" autoComplete="address-level2" maxLength={80} value={details.city} onChange={update("city")} error={errors.city} required />
                  <Field label="PIN code" name="pin" inputMode="numeric" autoComplete="postal-code" maxLength={6} value={details.pin} onChange={update("pin")} error={errors.pin} required />
                  <div className="col-span-2 min-w-0 md:col-span-1">
                    <SelectField label="State or union territory" name="state" autoComplete="address-level1" value={details.state} onChange={update("state")} error={errors.state} options={INDIAN_STATES} placeholder="Select state" required />
                  </div>
                </div>
                {feedback && <div className="sm:col-span-2">{feedback}</div>}
              </div>

              <Button type="submit" block className="mt-5 sm:mt-7">
                Continue to payment <ArrowRight className="size-4" aria-hidden />
              </Button>
            </>
          ) : (
            <>
              <section aria-labelledby="delivery-review" className="mb-6 border-b border-line-soft pb-5">
                <div className="mb-2 flex items-center justify-between gap-3">
                  <h2 id="delivery-review" className="font-serif text-2xl">Deliver to</h2>
                  <button type="button" disabled={pending} onClick={() => window.history.back()} className="min-h-11 text-sm text-gold-light underline underline-offset-4">Edit details</button>
                </div>
                <address className="text-sm leading-relaxed text-ink-2 not-italic wrap-anywhere">
                  <span className="font-semibold text-ink">{details.fullName}</span><br />
                  {details.addressLine}{details.landmark && `, ${details.landmark}`}<br />
                  {details.city}, {details.state} {details.pin}<br />
                  {details.phone} · {user.email}
                </address>
                <div className="mt-3">{feedback}</div>
              </section>

              <fieldset disabled={pending}>
                <legend className="mb-3 font-serif text-2xl">Payment method</legend>
                <div className="overflow-hidden rounded-md border border-line">
                  {availableMethods.map((method) => {
                    const reason = method === "cod" ? codReason : null;
                    const selected = payment === method && !reason;
                    return (
                      <label key={method} className={cn(
                        "flex min-h-12 items-center gap-3 border-b border-line-soft px-4 py-3 text-sm last:border-0 focus-within:ring-1 focus-within:ring-gold focus-within:ring-inset",
                        reason ? "cursor-not-allowed text-ink-2" : "cursor-pointer hover:bg-card",
                        selected && "bg-card",
                      )}>
                        <input type="radio" name="payment" value={method} checked={selected} disabled={Boolean(reason)} onChange={() => { setPayment(method); setSubmitError(null); }} className="size-4 shrink-0 accent-gold" />
                        <span><span className={cn(selected && "font-semibold")}>{PAYMENT_LABELS[method]}</span>
                          {reason && <span className="mt-0.5 block text-xs text-ink-2">{reason}</span>}
                        </span>
                      </label>
                    );
                  })}
                </div>
                {deliveryUnavailable ? (
                  <p className="mt-2 text-sm text-danger">
                    {payment !== "cod" && availableMethods.includes("cod") && !codReason
                      ? "Try cash on delivery or edit your delivery address."
                      : "Edit your delivery address to use another PIN code."}
                  </p>
                ) : !testMode && (
                  <p className="mt-2 text-sm text-ink-2">
                    {payment === "cod" ? (codReason ? "Select an available payment method or update your order." : "Pay in cash when your order arrives.") : "You’ll complete your payment securely with Razorpay."}
                  </p>
                )}
              </fieldset>

              {couponInvalid && (
                <Notice tone="error" className="mt-4">
                  {quote.discount?.message}{" "}
                  <button type="button" onClick={() => quote.prefs.setDiscountCode(null)} className="text-gold-light underline">Remove code</button>
                </Notice>
              )}
              {submitError && <Notice tone="error" className="mt-4">{submitError}</Notice>}
              <Button type="submit" block disabled={pending || !canPlaceOrder} className="mt-6">{orderLabel}</Button>
              <p className="mt-3 text-center text-xs text-ink-2">
                By placing your order, you agree to our <Link href="/terms" target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-gold-light">terms</Link>.
              </p>
            </>
          )}
        </form>
      </div>
    </>
  );
}

function DeliveryFeedback({ delivery, checking, testMode }: { delivery: ServiceabilityResult | null; checking: boolean; testMode: boolean }) {
  let message = "We’ll confirm delivery before dispatch.";
  if (checking) message = "Checking delivery…";
  else if (delivery) message = [delivery.courier, delivery.estimate].filter(Boolean).join(" · ") || delivery.message;
  return (
    <p role="status" className={cn("flex items-start gap-2 text-sm leading-snug", delivery?.status === "unserviceable" ? "text-danger" : "text-ink-2")}>
      <Truck className="mt-0.5 size-4 shrink-0" aria-hidden />
      <span>{delivery?.demo && !testMode && "Test estimate · "}{message}</span>
    </p>
  );
}
