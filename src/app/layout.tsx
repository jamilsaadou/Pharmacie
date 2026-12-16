import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  other: { 'pharmacare-pricing': 'ht-ttc-isb-v1', 'pharmacare-release': 'a4-secef-v2-stamp-l' },
  title: "PharmaCare - Gestion Pharmaceutique",
  description: "Application de gestion de stock et ventes pharmaceutiques",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="fr">
      <body
        className="antialiased"
      >
        {children}
      </body>
    </html>
  );
}
