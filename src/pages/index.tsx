import dynamic from "next/dynamic";
import Head from "next/head";

import { warmInitialMap } from "~/lib/transit/warm";

const SITE_URL = "https://bmenetrend.vercel.app/";
const TITLE = "BMenetrend – Élő térkép és útvonaltervezés";
const DESCRIPTION =
  "Kövesd a járműveket élőben, nézd meg a következő indulásokat, és tervezz útvonalat a közösségi közlekedéssel.";
const SHARE_IMAGE = new URL("/bmenetrend-share.png", SITE_URL).href;
const SHARE_IMAGE_ALT =
  "Pixelgrafika a Budapest-Kelenföld állomáson álló kék-fehér MÁV Stadler FLIRT motorvonatról, oldalnézetből.";

// The first map view's stops and vehicles load while the app chunk below is still downloading.
warmInitialMap();

// The app reads browser-only state (theme, storage, location) and MapLibre needs WebGL: render it
// on the client only, behind a background that already matches the theme.
const AppShell = dynamic(() => import("~/components/app/app-shell"), {
  ssr: false,
  loading: () => <div className="app-loading" role="status" aria-label="Betöltés…" />,
});

export default function Home() {
  return (
    <>
      <Head>
        <title>{TITLE}</title>
        <meta name="description" content={DESCRIPTION} />
        <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content" />
        <link rel="canonical" href={SITE_URL} />
        <meta property="og:type" content="website" />
        <meta property="og:locale" content="hu_HU" />
        <meta property="og:site_name" content="BMenetrend" />
        <meta property="og:url" content={SITE_URL} />
        <meta property="og:title" content={TITLE} />
        <meta property="og:description" content={DESCRIPTION} />
        <meta property="og:image" content={SHARE_IMAGE} />
        <meta property="og:image:type" content="image/png" />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta property="og:image:alt" content={SHARE_IMAGE_ALT} />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={TITLE} />
        <meta name="twitter:description" content={DESCRIPTION} />
        <meta name="twitter:image" content={SHARE_IMAGE} />
        <meta name="twitter:image:alt" content={SHARE_IMAGE_ALT} />
      </Head>
      <AppShell />
    </>
  );
}
