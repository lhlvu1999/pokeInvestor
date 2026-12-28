import { ImageResponse } from "next/og";
import {
  ICON_VARIANTS,
  MARK_COLOR,
  THEME_DARK,
  isIconVariant,
  markShare,
  type IconVariant,
} from "@/lib/calc/pwa";

/**
 * The home-screen icon, drawn from the same mark as the logo in the page header (a
 * rounded square with a rising line) on the app's dark background, in the value-line
 * orange. One PNG per variant (see `lib/calc/pwa.ts`), generated when the app is built.
 */
export function generateStaticParams() {
  return Object.keys(ICON_VARIANTS).map((variant) => ({ variant }));
}

export const dynamicParams = false;

function Mark({ variant }: { variant: IconVariant }) {
  const { size } = ICON_VARIANTS[variant];
  const mark = Math.round(size * markShare(variant));
  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background: THEME_DARK,
      }}
    >
      <svg width={mark} height={mark} viewBox="0 0 24 24" fill="none">
        <rect
          x="2.5"
          y="2.5"
          width="19"
          height="19"
          rx="5"
          stroke={MARK_COLOR}
          strokeWidth="1.9"
        />
        <path
          d="M7 16 11 10 14 13 17 8"
          stroke={MARK_COLOR}
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      </svg>
    </div>
  );
}

export async function GET(
  _req: Request,
  ctx: { params: Promise<{ variant: string }> },
) {
  const { variant } = await ctx.params;
  if (!isIconVariant(variant)) {
    return new Response("Not found", { status: 404 });
  }
  const { size } = ICON_VARIANTS[variant];
  return new ImageResponse(<Mark variant={variant} />, {
    width: size,
    height: size,
  });
}
