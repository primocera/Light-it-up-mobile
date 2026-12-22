# Light It Up — Mobile

Mobile (touch-first, web) version of the cozy light-decorating game, built with **three.js** + **Vite** and deployed on **Vercel**.

## Play / develop

```bash
npm install
npm run dev      # http://localhost:5173 (also exposed on your LAN, open it on your phone)
npm run build    # production build in dist/
npm run preview  # serve the production build
```

## Controls

| Gesture | Action |
| --- | --- |
| Tap | Plant lights / toss a strand to the tapped spot (chains from the last point) |
| Tap same spot twice, or ✂ | Finish the current strand |
| Drag | Orbit the camera |
| Pinch / two-finger drag | Zoom / pan |
| ↶ | Undo the last strand (or the last decoration in decoration mode) |

Glowing dotted lines show the edges each house wants lit. Cover enough of them and the house lights up. Taps near an edge snap onto it, so fat fingers still work.

## Code map

| File | What it does |
| --- | --- |
| `src/main.js` | Renderer, bloom, camera controls, tap handling, game flow, modals |
| `src/town.js` | Procedural houses, the big tree, props, `Landmark` coverage logic, edge snapping |
| `src/levels.js` | Street layouts (houses, trees, lamps, coins, camera) |
| `src/lights.js` | String-light strands: sagging wires, instanced twinkling bulbs, palettes, undo |
| `src/decorations.js` | Wreath / bow / star placement, rotate & scale |
| `src/coins.js` | Collectible coins |
| `src/weather.js` | Sky dome, stars, moon, snowfall |
| `src/hud.js`, `src/style.css` | HTML overlay UI |
| `src/audio.js` | Synthesized SFX + haptics |
| `src/save.js` | localStorage progress |

## Next up

- Replace placeholder procedural art with the studio's models (GLTF) and audio
- Character + story beats, more streets, festival finale
- Haptics/audio polish, PWA offline cache, Capacitor wrapper for App Store / Play Store

## Checking models (preview + screenshots)

- `npm run dev`, then open **/preview.html**: one model at a time on snow, under the game's own lights and bloom. Pick the model, scrub dusk → night, toggle "lit", spin. The bottom bar shows meshes / triangles.
- `npm run shoot` screenshots every model from 4 angles at phone size into `shots/<kind>/`, plus a `sheet.png` with all angles side by side.
  - `npm run shoot -- house ferret`: only these (`--list` shows all kinds)
  - `--lit`, `--night 0.8`: lit / night versions
  - `--ref refs/ref-3-cabin-porch.png`: put a reference picture next to the angles
  - `--game`: the real game on a phone-sized screen
- `refs/` holds look-and-feel reference pictures. The image files are git-ignored (they're screenshots of another game); keep them locally.
- New model kinds: add one line to `PREVIEW` in `src/town.js`.
