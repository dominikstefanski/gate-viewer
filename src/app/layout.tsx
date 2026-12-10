import type { Metadata, Viewport } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import type { ReactNode } from "react";
import { SiteNav } from "@/components/site-nav";
import { type ThemeChoice, ThemeToggle } from "@/components/theme-toggle";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "gate-viewer", template: "%s · gate-viewer" },
  description: "Read and compare agent-gate evaluation runs.",
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fcfcfb" },
    { media: "(prefers-color-scheme: dark)", color: "#141518" },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const stored = (await cookies()).get("theme")?.value;
  const theme: ThemeChoice = stored === "light" || stored === "dark" ? stored : "system";
  return (
    <html lang="en" data-theme={theme === "system" ? undefined : theme}>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <header className="site-header">
          <div className="site-header__inner">
            <Link href="/" className="wordmark">
              gate-viewer
            </Link>
            <SiteNav />
            <ThemeToggle initial={theme} />
          </div>
        </header>
        <main id="main">{children}</main>
      </body>
    </html>
  );
}
