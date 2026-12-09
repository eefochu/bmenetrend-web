import { Head, Html, Main, NextScript } from "next/document";
import { WORKER_URL } from "~/lib/transit/worker-url";

// Keep in sync with the <Icon> names used in src/components (Google Fonts requires alphabetical order).
const ICONS = [
  "add",
  "arrow_back",
  "arrow_forward",
  "calendar_month",
  "cancel",
  "check",
  "chevron_right",
  "close",
  "delete",
  "directions_bus",
  "directions_railway",
  "directions_walk",
  "expand_less",
  "expand_more",
  "favorite",
  "info",
  "keyboard_arrow_down",
  "location_on",
  "map",
  "more_vert",
  "my_location",
  "near_me",
  "open_in_new",
  "refresh",
  "route",
  "schedule",
  "search",
  "search_off",
  "sensors",
  "settings",
  "subway",
  "swap_vert",
  "train",
  "tram",
  "trip_origin",
  "tune",
  "warning",
  "wifi_off",
];

// Applies the saved light/dark choice before first paint, so the page never flashes the other theme.
// It also preloads the map style the app is about to request, so MapLibre finds it already loaded.
const THEME_BOOTSTRAP = `var p={};try{p=JSON.parse(localStorage.getItem("bmenetrend:preferences")||"{}");if(p.themeMode==="light"||p.themeMode==="dark")document.documentElement.dataset.theme=p.themeMode}catch(e){}try{var d=p.themeMode==="dark"||(p.themeMode!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches),l=document.createElement("link");l.rel="preload";l.as="fetch";l.crossOrigin="anonymous";l.href=d?"/map/google-dark.json":"/map/google-light.json";document.head.appendChild(l)}catch(e){}`;

export default function Document() {
  return (
    <Html lang="hu">
      <Head>
        <meta name="theme-color" content="#f6f7f9" />
        <link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48 64x64" />
        <link rel="icon" type="image/png" sizes="512x512" href="/icon.png" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        {/* The transit Worker and the map tiles are needed before the app chunk has even loaded. */}
        <link rel="preconnect" href={WORKER_URL} crossOrigin="anonymous" />
        <link rel="preconnect" href="https://tiles.openfreemap.org" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Google+Sans+Flex:wght@400..700&display=swap" />
        <link
          rel="stylesheet"
          href={`https://fonts.googleapis.com/css2?family=Material+Symbols+Rounded:opsz,wght,FILL,GRAD@20..48,400,0..1,0&icon_names=${ICONS.join(",")}&display=block`}
        />
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
      </Head>
      <body>
        <Main />
        <NextScript />
      </body>
    </Html>
  );
}
