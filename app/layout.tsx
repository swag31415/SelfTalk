import type { Metadata, Viewport } from "next";
import "../public/fonts/fonts.css";
import "./globals.css";

export const metadata: Metadata = { title: "SelfTalk", description: "A private journal that feels like texting yourself.", appleWebApp: { capable: true, title: "SelfTalk", statusBarStyle: "black-translucent" }, icons: { icon: { url: "/telegraph/parrot-home-v2-favicon-32.png", sizes: "32x32", type: "image/png" }, apple: { url: "/telegraph/parrot-home-v2-apple-180.png", sizes: "180x180", type: "image/png" } } };
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#DDA99D" };
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) { return <html lang="en"><body>{children}</body></html>; }
