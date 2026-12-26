# Home-screen icon assets

The new `parrot-home-v2-*` URLs follow NomNomNom commit
`418116138da8b5a069664a2ccd9d185738f486f7`: opaque, square, full-bleed
backgrounds, separate `any` and `maskable` manifest entries, and fresh filenames.
No baked-in rounded corners, white backing or transparent adaptive padding.

`assets/telegraph/bird2.py` is the unchanged approved Front Desk
`selftalk-ui/assets/bird2.py`. `scripts/render-icons.py` reuses the same open-beak,
no-tail/no-feet bird, colors, keyline and two text bars from approved `logo.py`.
It scales/repositions the composition to keep the entire bird and bars inside
Android's centered 80%-diameter safe circle. The background stays full bleed.
Normal, maskable and Apple icons share this framing; no bird is cut by the mask.
The original portrait assets remain available for existing UI references.

To reproduce, from the repository root, use Python with Pillow and CairoSVG
(and system Cairo; on Homebrew macOS set `DYLD_FALLBACK_LIBRARY_PATH=/opt/homebrew/lib`):

```sh
python scripts/render-icons.py
```

The renderer checks every foreground pixel against the safe circle before writing
RGB PNGs. `npm test` also checks manifest purposes, referenced files, dimensions
and absence of PNG transparency.

`public/sw.js` is network-first and does not precache icons or the manifest, so it
needs no cache version change. The generated `/manifest.webmanifest` points at new
URLs. Apple metadata now uses a 180px PNG instead of the obsolete purple S SVG;
favicon metadata uses the matching 32px PNG.

After a separately approved installation/deployment, Android/Chrome controls the
installed WebAPK update schedule. New URLs permit refresh but cannot force an
immediate home-screen update. Open the installed app online and allow Chrome time
to update; removing and re-adding the shortcut may be needed. iOS home-screen
icons generally require removing and re-adding the shortcut. No device refresh
or production deployment is performed by this PR.
