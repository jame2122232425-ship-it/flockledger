import type { Metadata } from "next";
import { Suspense, type ReactNode } from "react";
import { connection } from "next/server";
import { Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";
import "./inventory-alerts.css";
import { ConfirmationProvider } from "@/contexts/confirmation-context";

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-sans",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "FlockLedger",
  description: "Farm batch, flock, health, and financial records.",
  icons: {
    icon: "/icon.svg",
  },
};

async function RequestRenderedContent({ children }: Readonly<{ children: ReactNode }>) {
  await connection();
  return children;
}

export default async function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${plusJakartaSans.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col" suppressHydrationWarning>
        <ConfirmationProvider>
          <Suspense fallback={<div className="min-h-screen" aria-busy="true" />}>
            <RequestRenderedContent>{children}</RequestRenderedContent>
          </Suspense>
        </ConfirmationProvider>
      </body>
    </html>
  );
}
