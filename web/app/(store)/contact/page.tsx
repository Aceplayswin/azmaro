import Link from "next/link";
import { AtSign, Mail, MessageCircle, Phone } from "lucide-react";
import { ContactForm } from "@/components/forms/ContactForm";
import { Accordion } from "@/components/ui/Accordion";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { SectionHeading } from "@/components/ui/SectionHeading";
import { whatsappHref } from "@/config/site";
import { pageMetadata } from "@/lib/seo";
import { getSiteSettings } from "@/lib/site-settings";

export const metadata = pageMetadata({
  title: "Contact & help",
  description: "Get in touch with AZMARO about a fragrance, an order or delivery. Shipping, returns, payments and FAQs.",
  path: "/contact",
});

export default async function ContactPage() {
  const { contact, social } = await getSiteSettings();
  const { whatsapp, email, phone } = contact;
  const wa = whatsappHref(whatsapp, "Hello AZMARO, I have a question.");

  const methods = [
    {
      id: "whatsapp",
      label: "WhatsApp",
      icon: MessageCircle,
      detail: whatsapp ? "Message our team on WhatsApp." : "WhatsApp support details will be published here soon.",
      cta: "Chat on WhatsApp",
      href: wa,
      external: true,
    },
    {
      id: "email",
      label: "Email",
      icon: Mail,
      detail: email ?? "Support email to be confirmed.",
      cta: "Send an email",
      href: email ? `mailto:${email}` : null,
      external: false,
    },
    {
      id: "phone",
      label: "Phone",
      icon: Phone,
      detail: phone ?? "Business number to be confirmed.",
      cta: "Call us",
      href: phone ? `tel:${phone.replace(/[^\d+]/g, "")}` : null,
      external: false,
    },
  ];

  const faqs = [
    {
      id: "authenticity",
      title: "Authenticity and product details",
      content: (
        <p>
          AZMARO focuses on Middle Eastern fragrance houses. Product details on each page are drawn from brand and specialist
          listings. Where a brand has not published a verified note pyramid we label the notes as a scent impression, so you always
          know what is confirmed. For questions about a specific bottle, send us a message.
        </p>
      ),
    },
    {
      id: "shipping",
      title: "Shipping and delivery",
      content: (
        <p>
          We deliver to serviceable locations across India. See our{" "}
          <Link href="/terms#shipping-delivery" className="text-gold underline underline-offset-4">shipping and delivery terms</Link>{" "}
          for charges, delivery estimates and tracking.
        </p>
      ),
    },
    {
      id: "returns",
      title: "Returns and refunds",
      content: (
        <p>
          For an issue with your delivery, review the{" "}
          <Link href="/terms#returns-exchanges" className="text-gold underline underline-offset-4">returns and exchanges policy</Link>,{" "}
          <Link href="/terms#unboxing-video-requirement" className="text-gold underline underline-offset-4">unboxing video requirement</Link>{" "}
          and <Link href="/terms#refund-policy" className="text-gold underline underline-offset-4">refund policy</Link>.
        </p>
      ),
    },
    {
      id: "payments",
      title: "Payment methods",
      content: (
        <p>
          Checkout supports UPI, credit and debit cards, net banking and cash on delivery (subject to eligibility). Card and bank
          details are entered only with our payment partner – AZMARO never stores them.
        </p>
      ),
    },
    {
      id: "tracking",
      title: "Order tracking",
      content: (
        <p>
          Use{" "}
          <Link href="/track-order" className="text-gold underline-offset-4 hover:underline">
            Track order
          </Link>{" "}
          with your order number and the email or phone used at checkout. Shipment updates appear once our courier partner
          records them.
        </p>
      ),
    },
  ];

  return (
    <div className="az-container pt-8 sm:pt-12">
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Contact & help" }]} />
      <header className="mb-10">
        <h1 className="az-h1">How can we help?</h1>
        <p className="mt-3 text-sm text-ink-2">Get in touch about a fragrance, an order or delivery. Choose the quickest support route.</p>
      </header>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,24rem)_1fr] lg:gap-12">
        <ul className="grid gap-4 self-start">
          {methods.map((m) => {
            const Icon = m.icon;
            return (
              <li key={m.id} className="az-panel p-6">
                <div className="flex items-center gap-3">
                  <Icon className="size-4 text-gold" strokeWidth={1.5} aria-hidden />
                  <h2 className="az-label text-gold">{m.label}</h2>
                </div>
                <p className="mt-3 text-sm break-words text-ink-2">{m.detail}</p>
                {m.href ? (
                  <a
                    href={m.href}
                    {...(m.external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
                    className="az-btn az-btn-secondary az-btn-sm mt-5"
                  >
                    {m.cta}
                  </a>
                ) : (
                  <p className="mt-5 text-[0.62rem] font-bold tracking-[0.2em] text-muted uppercase">Coming soon · use the form</p>
                )}
              </li>
            );
          })}
          {social.length > 0 && (
            <li className="az-panel p-6">
              <div className="flex items-center gap-3">
                <AtSign className="size-4 text-gold" strokeWidth={1.5} aria-hidden />
                <h2 className="az-label text-gold">Follow us</h2>
              </div>
              <ul className="mt-5 flex flex-wrap gap-2" aria-label="AZMARO on social media">
                {social.map((s) => (
                  <li key={s.id}>
                    <a href={s.href} target="_blank" rel="noopener noreferrer" className="az-btn az-btn-secondary az-btn-sm">
                      {s.label}
                    </a>
                  </li>
                ))}
              </ul>
            </li>
          )}
        </ul>
        <ContactForm />
      </div>

      <section id="faqs" className="scroll-mt-28 pt-20" aria-labelledby="faq-title">
        <SectionHeading id="faq-title" eyebrow="Quick answers" title="Frequently asked questions" />
        <div className="grid gap-x-8 lg:grid-cols-2">
          {faqs.map((f) => (
            <div key={f.id} id={f.id} className="scroll-mt-28">
              <Accordion items={[f]} className="border-t-0" />
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
