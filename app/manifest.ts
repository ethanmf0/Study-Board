import type { MetadataRoute } from "next";
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Study Board", short_name: "Study", start_url: "/", display: "standalone",
    background_color: "#f6f7f9", theme_color: "#1f3a5f",
    icons: [{ src: "/icon.svg", sizes: "any", type: "image/svg+xml" }],
  };
}
