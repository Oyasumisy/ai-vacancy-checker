import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Navbar } from "@/components/Navbar";
import { CloudSyncBanner } from "@/components/CloudSyncBanner";
import "./globals.css";
import { Suspense } from "react";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "AI Vacancy Checker — разбор вакансий и трекер откликов",
  description:
    "SaaS-инструмент для проверки IT-вакансий под профиль, генерации писем и подготовки к собеседованиям.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ru" className="dark">
      <body
        className={`${geistSans.variable} ${geistMono.variable} min-h-screen bg-zinc-950 text-zinc-100 antialiased`}
      >
        <Suspense>
          <Navbar />
          <CloudSyncBanner />
          {children}
        </Suspense>
      </body>
    </html>
  );
}