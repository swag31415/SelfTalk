import type { Metadata, Viewport } from "next";
import "../public/fonts/fonts.css";
import "./globals.css";

export const metadata: Metadata = { title: "SelfTalk", description: "A private journal that feels like texting yourself.", appleWebApp: { capable: true, title: "SelfTalk", statusBarStyle: "black-translucent" }, icons: { icon: "/telegraph/favicon-512.png", apple: "/icon-192.svg" } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#DDA99D" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
