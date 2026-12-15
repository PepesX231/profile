import type { ReactNode } from "react";
import "./globals.css";

export const metadata = { title: "HamsterHub profile UI kit" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="th"><body>{children}</body></html>;
}
