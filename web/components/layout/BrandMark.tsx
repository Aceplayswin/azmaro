import Link from "next/link";
import { siteConfig } from "@/config/site";
import { cn } from "@/lib/utils";

/**
 * The store logo uploaded in the admin panel, or the AZMARO text wordmark when
 * there is none. With `href` it links home.
 */
export function BrandMark({
  logoUrl,
  href,
  wordmarkClassName,
  logoClassName,
}: {
  logoUrl: string | null;
  href?: string;
  /** Classes for the text wordmark (added to az-wordmark). */
  wordmarkClassName?: string;
  /** Size classes for the logo image, e.g. "h-10 max-w-56". */
  logoClassName?: string;
}) {
  const className = logoUrl ? "inline-flex shrink-0 items-center" : cn("az-wordmark", wordmarkClassName);
  const content = logoUrl ? (
    // Admin-uploaded file of unknown dimensions, served as-is from /public (or nginx in production).
    // eslint-disable-next-line @next/next/no-img-element
    <img src={logoUrl} alt={siteConfig.name} className={cn("block w-auto object-contain", logoClassName)} />
  ) : (
    "Azmaro"
  );
  if (!href) return <span className={className}>{content}</span>;
  return (
    <Link href={href} aria-label={`${siteConfig.name} home`} className={className}>
      {content}
    </Link>
  );
}
