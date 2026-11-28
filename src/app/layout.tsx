import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { cookies } from "next/headers";
import { connection } from "next/server";
import { parseTheme, THEME_COOKIE } from "@/lib/theme";
import "./globals.css";

const geistSans = Geist({ variable: "--font-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: { default: "Medical Biller", template: "%s · Medical Biller" },
  description: "Hospital revenue cycle app for outpatient and emergency billing. Demo with fictional data.",
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // Every page renders per request: no PHI in a cache, and the CSP nonce reaches every script.
  await connection();
  const theme = parseTheme((await cookies()).get(THEME_COOKIE)?.value);
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased${theme === "dark" ? " dark" : ""}`}
    >
      <body className="min-h-full bg-background font-sans text-foreground">
        {/* Dropdown list styles. A plain file on purpose: the CSS bundler drops ::picker(select). */}
        {/* eslint-disable-next-line @next/next/no-css-tags -- see the note at the top of public/select.css */}
        <link rel="stylesheet" href="/select.css" precedence="default" />
        {children}
      </body>
    </html>
  );
}
