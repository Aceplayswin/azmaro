import { EditorialArtwork } from "@/components/ui/Artwork";
import { ButtonLink } from "@/components/ui/Button";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { content } from "@/data/content";
import { EDITORIAL_IMAGES } from "@/data/editorial-images";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "About AZMARO",
  description: "Discover AZMARO’s vision and curated collection of perfumes from international fragrance houses and emerging brands.",
  path: "/about",
});

export default function AboutPage() {
  const { about } = content;
  return (
    <div className="az-container pt-6">
      <EditorialArtwork
        slot="Brand story image · real campaign, sourcing or packaging photography"
        motif="wordmark"
        images={[...EDITORIAL_IMAGES.aboutStory]}
        sizes="(min-width: 640px) 25vw, 50vw"
        priority
        className="h-56 border border-line-soft sm:h-72 lg:h-96"
      />

      <header className="mx-auto max-w-3xl pt-14 sm:pt-20">
        <p className="az-eyebrow">About AZMARO</p>
        <h1 className="az-h1 mt-5">{about.headline}</h1>
        <div className="mt-6 space-y-4 text-base leading-relaxed text-ink-2">
          {about.story.map((paragraph) => <p key={paragraph}>{paragraph}</p>)}
        </div>
      </header>

      <section className="mt-14 grid overflow-hidden border border-line-soft bg-card lg:grid-cols-2" aria-labelledby="vision-title">
        <div className="self-center p-7 sm:p-12">
          <SectionHeading id="vision-title" title="Our Vision" />
          <p className="max-w-prose text-base leading-relaxed text-ink-2">{about.vision}</p>
        </div>
        <EditorialArtwork
          slot="Editorial image · real packaging / material / store photography"
          motif="arch"
          images={[EDITORIAL_IMAGES.aboutEditorial]}
          sizes="(min-width: 1024px) 45vw, 100vw"
          className="min-h-64 lg:min-h-80"
        />
      </section>

      <section className="pt-14 sm:pt-20" aria-labelledby="offer-title">
        <SectionHeading id="offer-title" title="What We Offer" />
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {about.offers.map((offer) => (
            <li key={offer.title} className="az-panel p-6">
              <h3 className="text-2xl text-gold-light">{offer.title}</h3>
              <p className="mt-3 text-base leading-relaxed text-ink-2">{offer.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <div className="grid gap-10 pt-14 sm:pt-20 lg:grid-cols-2 lg:gap-16">
        <section aria-labelledby="philosophy-title">
          <SectionHeading id="philosophy-title" title="Our Philosophy" />
          <p className="max-w-prose text-base leading-relaxed text-ink-2">{about.philosophy}</p>
        </section>
        <section aria-labelledby="commitment-title">
          <SectionHeading id="commitment-title" title="Our Commitment" />
          <p className="max-w-prose text-base leading-relaxed text-ink-2">{about.commitment}</p>
        </section>
      </div>

      <div className="mt-12 border-t border-line-soft pt-10 text-center">
        <p className="font-serif text-2xl text-gold-light">{about.signature}</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <ButtonLink href="/shop">Explore the collection</ButtonLink>
          <ButtonLink href="/contact" variant="secondary">Talk to us</ButtonLink>
        </div>
      </div>
    </div>
  );
}
