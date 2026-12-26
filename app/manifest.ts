import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "SelfTalk",
    short_name: "SelfTalk",
    description: "A private journal that feels like texting yourself.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#DDA99D",
    theme_color: "#C8704A",
    icons: [
      { src: "/telegraph/parrot-home-v2-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/telegraph/parrot-home-v2-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/telegraph/parrot-home-v2-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
