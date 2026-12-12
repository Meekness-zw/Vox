import type { MetadataRoute } from "next";
import { SITE_DESCRIPTION } from "@/lib/site";

/** /manifest.webmanifest: name and icons when added to a home screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Auvryx",
    short_name: "Auvryx",
    description: SITE_DESCRIPTION,
    start_url: "/dashboard",
    display: "standalone",
    background_color: "#f1f1ee",
    theme_color: "#0a0a0a",
    icons: [
      { src: "/icon.png", sizes: "any", type: "image/png" },
      { src: "/apple-icon.png", sizes: "180x180", type: "image/png" },
    ],
  };
}
