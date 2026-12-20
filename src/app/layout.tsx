import type { Metadata } from "next";
import { Inter, Newsreader, JetBrains_Mono, Doto } from "next/font/google";
import "./globals.css";
import { AppShell } from "@/components/AppShell";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const newsreader = Newsreader({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-newsreader",
  display: "swap",
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mono-code",
  display: "swap",
});

const doto = Doto({
  subsets: ["latin"],
  weight: ["700", "900"],
  variable: "--font-doto",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Vyuh — SEO & GEO Intelligence Operating System",
  description:
    "Visual-first multi-client SEO, AI visibility, and remote MCP intelligence platform for agency teams.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${inter.variable} ${newsreader.variable} ${jetbrainsMono.variable} ${doto.variable}`}
    >
      <body
        suppressHydrationWarning
        className="antialiased min-h-screen bg-[#F5F3EE] text-[#141413] font-sans"
      >
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
