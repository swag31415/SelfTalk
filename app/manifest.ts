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
      {
        src: "/telegraph/favicon-512.png",
        sizes: "512x512",
        type: "image/png",
      },
      {
        src: "/telegraph/icon-1024.png",
        sizes: "1024x1024",
        type: "image/png",
        purpose: "any",
      },
    ],
  };
}
