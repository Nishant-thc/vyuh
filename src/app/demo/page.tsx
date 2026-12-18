import type { Metadata } from "next";
import { VyuhDemoDashboard } from "@/components/demo/VyuhDemoDashboard";

export const metadata: Metadata = {
  title: "Vyuh — Presentation Demo Dashboard",
  description:
    "Interactive presentation demo of Vyuh SEO, AEO & GEO intelligence across GSC, GA4, Bing, and Cloudflare.",
};

export default function DemoPage() {
  return <VyuhDemoDashboard />;
}
