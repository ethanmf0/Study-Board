import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Study Board", short_name: "Study", start_url: "/", display: "standalone",
    background_color: "#070a12", theme_color: "#070a12",
    icons: [
      { src: "/icon.svg?v=2", sizes: "any", type: "image/svg+xml" },
      { src: "/icon-192.png?v=2", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png?v=2", sizes: "512x512", type: "image/png" },
    ],
  };
}
