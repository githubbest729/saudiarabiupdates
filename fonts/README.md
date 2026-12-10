# Self-hosting web fonts

Self-hosting avoids third-party requests (better privacy, no extra DNS lookups, works offline).

## 1. Get the font files (both are SIL Open Font License, free to self-host)

| Family | Used for | Download |
| --- | --- | --- |
| Inter (variable) | Latin text | https://github.com/rsms/inter/releases (use the web `.woff2`) |
| IBM Plex Sans Arabic | Arabic text, weights 400 and 700 | https://github.com/IBM/plex/releases (`IBM-Plex-Sans-Arabic`) |

Convert TTF/OTF to WOFF2 if needed:

```bash
npx ttf2woff2 < InterVariable.ttf > fonts/inter-var-latin.woff2
```

## 2. Expected file names

```
fonts/inter-var-latin.woff2
fonts/ibm-plex-sans-arabic-400.woff2
fonts/ibm-plex-sans-arabic-700.woff2
```

## 3. Switch them on

1. Add `<link rel="stylesheet" href="/fonts/fonts.css">` after `styles.css` in `index.html`.
2. Add `/fonts/fonts.css` to `PRECACHE` in `service-worker.js` (font files are cached on first use).
3. In `css/styles.css` change `--font` to `"Inter", "IBM Plex Sans Arabic", system-ui, ...`.
4. Optional: preload the Latin file for faster first paint:
   `<link rel="preload" href="/fonts/inter-var-latin.woff2" as="font" type="font/woff2" crossorigin>`

`font-display: swap` is already set, so text stays visible while fonts load. `_headers` serves
`/fonts/*` with a one-year immutable cache.
