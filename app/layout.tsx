import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Crónicas da Party",
  description: "Histórias curtas da party, ordenadas pelos votos da mesa.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
