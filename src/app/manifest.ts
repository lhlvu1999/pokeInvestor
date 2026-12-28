import type { MetadataRoute } from "next";
import { buildManifest } from "@/lib/calc/pwa";

/**
 * The web app manifest: what makes "Add to Home Screen" give the app its own icon and
 * window instead of a browser tab. See `lib/calc/pwa.ts` for what it says.
 */
export default function manifest(): MetadataRoute.Manifest {
  return buildManifest();
}
