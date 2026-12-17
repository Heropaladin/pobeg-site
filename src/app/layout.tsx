import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { Toaster } from "@/components/ui/toaster";
import { THEME_BOOTSTRAP_SNIPPET } from "@/lib/theme";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin", "cyrillic"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin", "cyrillic"],
});

export const metadata: Metadata = {
  title: "Битва за булочки Галлины — учите языки и соревнуйтесь с друзьями",
  description:
    "Языковая дуэль в булочной Галлины: уроки со словами и грамматикой, соло-практика и битвы 1-на-1 с одинаковыми вопросами в реальном времени. Победитель забирает булочки!",
  keywords: ["языки", "дуэли", "булочки", "Галлина", "испанский", "английский", "викторина", "обучение"],
};

export const viewport: Viewport = {
  themeColor: "#14b8a6",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ru" suppressHydrationWarning>
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased bg-background text-foreground`}
      >
        {/* Тема до гидрации: инлайн-скрипт читает настройку из localStorage и сразу
            вешает .dark — без вспышки светлой темы у игроков с ночной темой */}
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP_SNIPPET }} />
        {children}
        <Toaster />
      </body>
    </html>
  );
}
