"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { BrandMark } from "./BrandMark";
import { useSiteSettings } from "./SiteSettingsProvider";

export function StoreFrame({ navigation, footer, children }: { navigation: ReactNode; footer: ReactNode; children: ReactNode }) {
  const pathname = usePathname();
  if (pathname === "/checkout") return <CheckoutFrame>{children}</CheckoutFrame>;
  const storefront = (
    <>
      {navigation}
      <main id="main" className="min-h-[60vh]">{children}</main>
      {footer}
    </>
  );
  if (["/login", "/register", "/forgot-password"].includes(pathname)) {
    return <AuthFrame storefront={storefront}>{children}</AuthFrame>;
  }
  return storefront;
}

function AuthFrame({ storefront, children }: { storefront: ReactNode; children: ReactNode }) {
  const params = useSearchParams();
  return params.get("next") === "/checkout" ? <CheckoutFrame>{children}</CheckoutFrame> : storefront;
}

function CheckoutFrame({ children }: { children: ReactNode }) {
  const { logoUrl } = useSiteSettings();
  return (
    <div className="az-checkout flex min-h-dvh flex-col">
      <header className="border-b border-line-soft">
        <div className="az-container flex h-16 max-w-6xl items-center justify-between sm:h-20">
          <BrandMark href="/" logoUrl={logoUrl} wordmarkClassName="text-2xl sm:text-3xl" logoClassName="h-8 max-w-44 sm:h-10 sm:max-w-56" />
          <Link href="/bag" className="inline-flex min-h-11 items-center gap-2 text-sm text-ink-2 hover:text-gold-light">
            <ArrowLeft className="size-4" aria-hidden /> Back to bag
          </Link>
        </div>
      </header>
      <main id="main" className="flex-1">{children}</main>
      <footer className="border-t border-line-soft">
        <div className="az-container flex max-w-6xl flex-wrap items-center gap-x-6 py-3 text-xs text-ink-2">
          <Link href="/contact" className="inline-flex min-h-11 items-center hover:text-gold-light">Contact us</Link>
          <Link href="/privacy" className="inline-flex min-h-11 items-center hover:text-gold-light">Privacy</Link>
          <Link href="/terms" className="inline-flex min-h-11 items-center hover:text-gold-light">Terms</Link>
        </div>
      </footer>
    </div>
  );
}
