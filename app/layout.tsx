import type { Metadata, Viewport } from "next";
import "./globals.css";
import SiteNav from "@/components/SiteNav";

export const metadata: Metadata = {
  title: { default: "Filtros passivos em voz", template: "%s · Filtros passivos" },
  description: "Simulação de filtros RC, RL e RLC aplicados a sinais de voz, com FFT antes e depois.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="pt-BR">
      <body>
        <SiteNav />
        {children}
      </body>
    </html>
  );
}
