
import { CmsAnchor } from "@/components/cms/anchor";
import { pageMetadata } from "@/lib/cms/metadata";

import { Copy } from "@/components/cms/content-provider";
import type { Metadata } from "next";
import Link from "@/components/cms/link";
import { Download } from "lucide-react";

import { PolicyPage } from "@/components/content/policy-page";
import { store } from "@/config/store";
import { makeCancellationForm, policyRobots } from "@/lib/policies";

const baseMetadata: Metadata = { title: "Returns & Exchanges", description: "SEEN ABAYAS' 14-day returns policy, return conditions and refund information.", robots: policyRobots };

export default function ReturnsPage() {
  return (
    <PolicyPage
      title="Returns & Exchanges"
      introduction={<p><Copy text={"At SEEN ABAYAS, we offer a 14-day return policy from the date you receive your order."} /></p>}
      sections={[
        {
          id: "return-conditions",
          title: "Return Conditions",
          content: <>
            <p><Copy text={"All items must be:"} /></p>
            <ul>
              <li><Copy text={"Unworn, unwashed and in their original condition."} /></li>
              <li><Copy text={"Free from makeup, perfume, stains and signs of wear."} /></li>
              <li><Copy text={"Returned with all original tags attached."} /></li>
              <li><Copy text={"Returned in their original packaging where possible."} /></li>
            </ul>
          </>,
        },
        {
          id: "request-return",
          title: "Return Process",
          content: <>
            <p><Copy text={"To request a return, please "} /><Link href="/contact"><Copy text={"contact us"} /></Link><Copy text={" within 14 days of receiving your order, quoting your order number. You will then have a further 14 days to return your item."} /></p>
            <p><Copy text={"Return postage costs are the responsibility of the customer unless the item is faulty or incorrect."} /></p>
          </>,
        },
        {
          id: "refunds",
          title: "Refunds",
          content: <>
            <p><Copy text={"Once your return has been received and inspected, eligible refunds will be issued to your original payment method within the statutory timeframe."} /></p>
            <p><Copy text={"We reserve the right to make deductions where items have been handled beyond what is necessary to inspect or try them on."} /></p>
            <p><Copy text={"Nothing in this policy affects your statutory consumer rights."} /></p>
            <p><Copy text={"Thank you for shopping with SEEN ABAYAS."} /></p>
          </>,
        },
        {
          id: "cancellation-form",
          title: "Your cancellation request",
          content: <>
            <p><Copy text={"You can notify us at "} /><CmsAnchor href={`mailto:${store.supportEmail}?subject=Cancellation%20request`}><Copy text={store.supportEmail} /></CmsAnchor><Copy text={". This form is not a requirement to cancel and does not submit anything automatically."} /></p>
            <CmsAnchor className="text-link" href="/returns-exchanges/cancellation-form" download="seen-cancellation-form.txt"><Copy text={"Download cancellation form"} /><Download size={16} strokeWidth={1.3} aria-hidden="true" /></CmsAnchor>
            <details className="cancellation-disclosure"><summary><Copy text={"Read the cancellation form"} /></summary><pre className="cancellation-template"><Copy text={makeCancellationForm()} /></pre></details>
          </>,
        },
      ]}
    />
  );
}

export async function generateMetadata(): Promise<Metadata> { return pageMetadata(baseMetadata); }
