import type { Metadata } from "next";
import { TopBar } from "@/components/TopBar";
import { LangProvider } from "@/lib/i18n";
import "./globals.css";

export const metadata: Metadata = {
  title: "LocaShot",
  description: "Commission real-world footage with an AI-planned shot list.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="zh-CN">
      <body>
        <LangProvider>
          <TopBar />
          <main>{children}</main>
        </LangProvider>
      </body>
    </html>
  );
}
