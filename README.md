# Suitwright

Armour made to your measurements, ready for your 3D printer.

Armour files on the internet are finished meshes, sized to whoever made them. Scale one to your height and the walls, magnets and strap slots scale too, while the waist still does not fit. In Suitwright a suit is a **recipe in body coordinates**: "this plate runs from the lower ribs to the collarbone, 156° around, 9 mm off the skin, 3 mm thick". Open someone's suit and it is rebuilt on your body. A whole suit fits in a link of about 250 characters.

![The same suit on 159 cm and 193 cm](src/assets/how/fit.jpg)

## What it does

| Step | What you get |
| --- | --- |
| **Discover** | Trending, most popular, new, "built like me", likes, saves, remixes, share links and share pictures |
| **Body** | Two phone photos, a 3D scan (OBJ, STL, PLY, GLB) or a tape measure. Tape always wins. Each value shows where it came from |
| **Shape** | 18 kinds of plate in 5 styles that mix per piece, crests, volume, detail, wall thickness |
| **Fit** | Width, depth and length per piece on top of the automatic refit, next to what plain scaling would have done |
| **Colour** | Four zones and the undersuit, for the whole suit or one piece |
| **Straps** | Real-size webbing slots and strap lengths cut to your body |
| **Cut** | Splits plates for your printer, adds bow-tie keys, pins, magnets or bolts, engraves a code inside every piece |
| **Move** | Bends joints until plates collide, says what you cannot do, and trims the plates in the way |
| **Print** | Weight, time and cost per piece, who prints what, progress, date planning, shopping list |
| **Print shops** | Quotes from real weights. Assign plates to a shop and they are cut again for its bed |
| **Build kit** | One STL per piece, a coloured 3MF, the joints, a parts list and a printable build guide |

## Run it

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # geometry, scanning, pricing, database rules
npm run build      # static site in dist/
npm run build:single   # everything in one HTML file
```

`dist/` is a static site. Any host works, over HTTPS so the camera is allowed. On a phone it can be added to the home screen and keeps working offline.

## How it is built

```
src/engine/   no DOM, no React, runs in Node and in a worker
  measures.ts   20 tape sizes, first guesses, sanity checks
  body.ts       rings, skeleton and poses that hit those sizes exactly
  patch.ts      turns a plate definition into a closed solid, without boolean operations
  parts.ts      the plates: outline, relief per style, strap slots
  refit.ts      maker against wearer, per direction
  cut.ts        splitting, joints, engraved codes, print orientation
  motion.ts     collision test and automatic trimming
  scan.ts       landmarks from a scan or from two silhouettes
  estimate.ts   plastic, time, cost, shop quotes
  export.ts     STL, 3MF, the kit
src/three/    the 3D view and pictures
src/ui/       screens
src/api/      community client, falls back to example data
supabase/     database schema with access rules
```

Boolean operations use [Manifold](https://github.com/elalish/manifold), 3D uses three.js, and the photo outline uses the MediaPipe pose model. The model is copied from `node_modules` and served with the app. Photos never leave the device.

**Add a style:** add it to `STYLES` in `recipe.ts` and give it a case in `limb`, `torso`, `cap`, `band` and `helmSpec` in `parts.ts`. The tests then check that every plate is a closed solid on small and large bodies.

## Connect the community

Without a server the app shows twelve starter suits with example makers and counts, and keeps your work in the browser. To make it shared:

1. Create a [Supabase](https://supabase.com) project and run `supabase/migrations/0001_community.sql`.
2. Copy `.env.example` to `.env.local` and fill in the project URL and the publishable key.
3. Turn on email sign-in and add your site address to the redirect list.

Only recipes, names and the maker's height are stored. Proportions are added when the maker ticks a box. New print shops stay hidden until you set `approved` in the database, and like counts are computed there, so nobody can write their own.

## Good to know

- **Not proven on a printer yet.** The files are checked for being closed, in one piece and within the bed, and the joints are there, but nobody has printed a suit. Print one forearm and one joint first.
- Cost and time come from volume and surface, not from a slicer. Expect up to a quarter of difference.
- Photo and scan measuring was tested on computer-made bodies, with errors up to about 6%. Real people, clothes and hair will be worse. Check chest, waist, thigh, calf and forearm by tape.
- The movement check knows plates, not skin, foam or strap slack.
- Crests are glued on without built-in pins.
- The database accepts builds, reports and print orders with a quote and accept flow. The app can send a print request, but has no screen yet for shops to answer it, for posting build photos or for reporting a suit. Payment is not included.

This makes costumes. It gives no protection.
