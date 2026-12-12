import Link from "next/link";
import { Breadcrumbs } from "@/components/ui/Breadcrumbs";
import { pageMetadata } from "@/lib/seo";
import { getSiteSettings } from "@/lib/site-settings";

export const metadata = pageMetadata({
  title: "Terms & Conditions",
  description: "Read AZMARO’s terms for orders, payments, delivery, returns, refunds and customer support.",
  path: "/terms",
});

export default async function TermsPage() {
  const { email, phone } = (await getSiteSettings()).contact;
  return (
    <article className="az-container max-w-3xl pt-8 sm:pt-12">
      <Breadcrumbs items={[{ label: "Home", href: "/" }, { label: "Terms & Conditions" }]} />
      <header>
        <h1 className="az-h1">Terms &amp; Conditions</h1>
        <p className="mt-4 text-lg">AZMARO – Online Perfume Store</p>
        <p className="mt-1 text-sm text-ink-2">Effective Date: <time dateTime="2026-12-11">11 December 2026</time></p>
      </header>

      <div className="mt-8 space-y-9 text-base leading-relaxed text-ink-2 [&_a]:text-gold [&_a]:underline [&_a]:underline-offset-4 [&_a:hover]:text-gold-light [&_h2]:text-3xl [&_section]:space-y-4 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-6">
        <p>Welcome to AZMARO. By accessing or purchasing from <a href="https://azmaroperfumes.in">www.azmaroperfumes.in</a>, you agree to the following Terms &amp; Conditions. Please read them carefully before placing an order.</p>

        <section id="about-azmaro">
          <h2>1. About AZMARO</h2>
          <p>AZMARO is an online perfume retail platform offering fragrances from various established international and luxury perfume brands.</p>
          <p>AZMARO operates as an independent retailer and is not necessarily affiliated with, sponsored by, or endorsed by the manufacturers or trademark owners of the products listed on this website.</p>
        </section>

        <section id="acceptance-of-terms">
          <h2>2. Acceptance of Terms</h2>
          <p>By visiting our website, creating an account, or placing an order, you acknowledge that you have read and agreed to these Terms &amp; Conditions.</p>
          <p>AZMARO reserves the right to update or modify these terms whenever necessary. Changes will be published on this page.</p>
        </section>

        <section id="products-authenticity">
          <h2>3. Products &amp; Authenticity</h2>
          <ul>
            <li>We aim to ensure that all perfumes sold through AZMARO are genuine products sourced through our supply channels.</li>
            <li>Product descriptions, images, packaging and fragrance information are provided for customer reference.</li>
            <li>Minor variations in packaging, bottle design or product presentation may occur due to manufacturer updates.</li>
            <li>Fragrance preferences and performance may vary between individuals.</li>
            <li>We do not guarantee that every fragrance will smell or perform identically on every individual.</li>
          </ul>
        </section>

        <section id="pricing-payments">
          <h2>4. Pricing &amp; Payments</h2>
          <ul>
            <li>All prices displayed on our website are in Indian Rupees (INR).</li>
            <li>Prices may change without prior notice.</li>
            <li>Orders are subject to product availability.</li>
            <li>Payments are accepted through the payment methods displayed at checkout.</li>
            <li>Online payments are securely processed through our payment gateway, Razorpay.</li>
            <li>AZMARO does not store customers’ complete card or banking credentials.</li>
          </ul>
        </section>

        <section id="cash-on-delivery-cod">
          <h2>5. Cash on Delivery (COD)</h2>
          <p>AZMARO offers Cash on Delivery on eligible orders.</p>
          <ul>
            <li>A 10% advance payment of the total order value is required to confirm a COD order.</li>
            <li>The remaining 90% must be paid upon delivery.</li>
            <li>The advance payment is adjusted against the total order amount.</li>
            <li>COD orders may be subject to verification before dispatch.</li>
            <li>Repeated refusals or fraudulent orders may result in restrictions on future COD purchases.</li>
          </ul>
        </section>

        <section id="shipping-delivery">
          <h2>6. Shipping &amp; Delivery</h2>
          <ul>
            <li>Orders are shipped to serviceable locations across India.</li>
            <li>Delivery timelines are estimates and may vary depending on the delivery location and courier partner.</li>
            <li>Customers will receive tracking information once the order is dispatched, where available.</li>
            <li>Free shipping is offered on orders above ₹3000.</li>
            <li>Shipping charges for orders below ₹3000 will be displayed during checkout.</li>
            <li>Delays caused by courier partners, weather conditions, operational disruptions or other circumstances beyond our reasonable control may occur.</li>
          </ul>
          <p>Customers are responsible for providing accurate shipping addresses and contact details.</p>
        </section>

        <section id="order-cancellation">
          <h2>7. Order Cancellation</h2>
          <ul>
            <li>Customers may request cancellation before their order is dispatched.</li>
            <li>Once an order has been dispatched, cancellation may not be possible.</li>
            <li>AZMARO reserves the right to cancel orders due to stock unavailability, pricing errors, suspected fraudulent activity or other legitimate reasons.</li>
            <li>If an order is cancelled after payment, the eligible amount will be refunded to the original payment method.</li>
          </ul>
        </section>

        <section id="returns-exchanges">
          <h2>8. Returns &amp; Exchanges</h2>
          <p>Due to the personal-care nature of perfumes and hygiene considerations, AZMARO generally does not accept returns or exchanges for:</p>
          <ul>
            <li>Change of mind.</li>
            <li>Incorrect fragrance selection by the customer.</li>
            <li>Personal dissatisfaction with the fragrance.</li>
            <li>Opened, used or unsealed perfumes, except where a remedy is required by applicable law.</li>
          </ul>
          <p>However, customers may contact us if they receive:</p>
          <ul>
            <li>A damaged product.</li>
            <li>An incorrect product.</li>
            <li>A defective product.</li>
            <li>A product that is materially different from what was ordered.</li>
            <li>A suspected counterfeit or spurious product.</li>
          </ul>
          <p>Such complaints will be reviewed and resolved in accordance with applicable consumer protection laws.</p>
        </section>

        <section id="unboxing-video-requirement">
          <h2>9. Unboxing Video Requirement</h2>
          <p>To help us investigate delivery-related issues:</p>
          <ul>
            <li>Customers must record a continuous, unedited video while opening their package.</li>
            <li>The video should clearly show the shipping label, package condition and product received.</li>
            <li>The issue must be reported to AZMARO within 48 hours of delivery.</li>
            <li>The original packaging and product must be retained until the complaint is resolved.</li>
          </ul>
          <p>The unboxing video will help us verify claims involving damage, missing items or incorrect products.</p>
          <p><strong>Important:</strong> The absence of an unboxing video may make verification more difficult, but it will not remove any consumer rights available under applicable law.</p>
        </section>

        <section id="refund-policy">
          <h2>10. Refund Policy</h2>
          <ul>
            <li>Refunds are considered after the reported issue has been reviewed and approved.</li>
            <li>Approved refunds will generally be processed to the original payment method.</li>
            <li>Refund processing timelines may depend on the payment provider or banking institution.</li>
            <li>COD refunds, where approved, will be arranged through an appropriate verified refund method.</li>
            <li>Shipping charges will be refunded where required by applicable law or where AZMARO determines that the issue warrants a refund.</li>
          </ul>
        </section>

        <section id="customer-responsibilities">
          <h2>11. Customer Responsibilities</h2>
          <p>Customers agree to:</p>
          <ul>
            <li>Provide accurate personal and delivery information.</li>
            <li>Use valid payment methods.</li>
            <li>Avoid fraudulent or misleading orders.</li>
            <li>Not misuse the website or its services.</li>
            <li>Not attempt unauthorized access to the website or its systems.</li>
          </ul>
          <p>AZMARO reserves the right to restrict access or cancel orders in cases of suspected misuse or fraudulent activity, subject to applicable law.</p>
        </section>

        <section id="intellectual-property">
          <h2>12. Intellectual Property</h2>
          <p>All website content, including logos, branding, graphics, photographs, text and website design, belongs to AZMARO or its respective rights holders.</p>
          <p>Unauthorized copying, reproduction, redistribution or commercial use of AZMARO-owned content is prohibited.</p>
          <p>Third-party brand names, trademarks and product images remain the property of their respective owners.</p>
        </section>

        <section id="limitation-of-liability">
          <h2>13. Limitation of Liability</h2>
          <p>AZMARO will make reasonable efforts to provide accurate product information, secure transactions and reliable delivery services.</p>
          <p>To the extent permitted by applicable law, AZMARO shall not be responsible for indirect losses arising from circumstances beyond its reasonable control.</p>
          <p>Nothing in these Terms &amp; Conditions excludes or limits any consumer rights or liabilities that cannot legally be excluded under Indian law.</p>
        </section>

        <section id="privacy-personal-information">
          <h2>14. Privacy &amp; Personal Information</h2>
          <p>Customer information collected through our website may be used for:</p>
          <ul>
            <li>Processing and fulfilling orders.</li>
            <li>Payment verification.</li>
            <li>Shipping and delivery.</li>
            <li>Customer support.</li>
            <li>Order-related communication.</li>
            <li>Improving our website and services.</li>
          </ul>
          <p>Personal information will be handled in accordance with our <Link href="/privacy">Privacy Policy</Link> and applicable data protection laws.</p>
        </section>

        <section id="third-party-services">
          <h2>15. Third-Party Services</h2>
          <p>Our website may use third-party services, including payment gateways, courier companies and technology providers.</p>
          <p>AZMARO is not responsible for independent technical disruptions caused by such third-party services, but will make reasonable efforts to assist customers with order-related concerns.</p>
        </section>

        <section id="governing-law-jurisdiction">
          <h2>16. Governing Law &amp; Jurisdiction</h2>
          <p>These Terms &amp; Conditions shall be governed by the laws of India.</p>
          <p>Any disputes arising in connection with the use of our website or purchases made through AZMARO shall be handled by the competent courts and authorities having jurisdiction, subject to applicable consumer protection laws.</p>
        </section>

        <section id="customer-support-grievance-redressal">
          <h2>17. Customer Support &amp; Grievance Redressal</h2>
          <p>For order-related questions, complaints, returns or other concerns, customers may contact:</p>
          <dl className="space-y-2">
            <div>
              <dt className="inline font-semibold">Business Name: </dt><dd className="inline">AZMARO</dd>
            </div>
            <div>
              <dt className="inline font-semibold">Website: </dt><dd className="inline"><a href="https://azmaroperfumes.in">https://azmaroperfumes.in</a></dd>
            </div>
            {email && (
              <div>
                <dt className="inline font-semibold">Customer Support Email: </dt><dd className="inline"><a href={`mailto:${email}`}>{email}</a></dd>
              </div>
            )}
            {phone && (
              <div>
                <dt className="inline font-semibold">Customer Support Number: </dt><dd className="inline"><a href={`tel:${phone.replace(/[^\d+]/g, "")}`}>{phone}</a></dd>
              </div>
            )}
            <div>
              <dt className="inline font-semibold">Customer Support: </dt><dd className="inline"><Link href="/contact#contact-form">Contact form</Link></dd>
            </div>
          </dl>
          <p>AZMARO will acknowledge consumer complaints within 48 hours and endeavour to resolve them within one month, in accordance with applicable e-commerce requirements.</p>
        </section>

        <footer className="space-y-2 border-t border-line-soft pt-6">
          <p>Thank you for choosing AZMARO.</p>
          <p className="font-serif text-2xl text-gold-light">Discover your signature. Experience AZMARO.</p>
        </footer>
      </div>
    </article>
  );
}
