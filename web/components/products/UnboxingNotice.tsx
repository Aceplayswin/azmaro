import { CircleAlert } from "lucide-react";

/** Claim policy shown on every product page: transit claims need an unboxing video. */
export function UnboxingNotice() {
  return (
    <div role="note" className="flex gap-3 border border-line bg-card px-4 py-4 sm:px-5">
      <CircleAlert className="mt-0.5 size-5 shrink-0 text-gold" aria-hidden />
      <p className="text-sm leading-relaxed text-ink-2">
        <strong className="font-bold text-ink">Important Notice:</strong> Unboxing video is mandatory for any claims related
        to transit damage, missing items, or leaks.
      </p>
    </div>
  );
}
