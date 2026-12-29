# Suitwright

Armour made to your measurements, ready for your 3D printer.

Armour files on the internet are finished meshes, sized to whoever made them. Scale one to your height and the walls, magnets and strap slots scale too, while the waist still does not fit. In Suitwright a suit is a **recipe in body coordinates**: "this plate runs from the lower ribs to the collarbone, 156° around, 9 mm off the skin, 3 mm thick". Open someone's suit and it is rebuilt on your body. A whole suit fits in a link of about 250 characters.

![The same suit on 159 cm and 193 cm](src/assets/how/fit.jpg)

## What it does

| Step | What you get |
| --- | --- |
| **Discover** | Trending, most popular, new, "built like me", likes, saves, remixes, share links and share pictures |
| **Body** | Two phone photos, a 3D scan (OBJ, STL, PLY, GLB) or a tape measure. Tape always wins. Each value shows where it came from |
| **AI designer** | Describe an idea in words. Claude writes a full suit, plate by plate, while you watch. Change it with words, go back to any version, edit every shape |
| **Sculpt** | Mark pieces in photos from several sides, have Tripo H3.5 or Meshy 7.5 sculpt each one, and get it back hollow and carved to your body. Only the pieces you want |
| **Create** | Bring model files and have them bent to your body, draw your own plates, or change a finished suit. All three mix in one suit |
| **Shape** | 18 kinds of plate in 5 styles plus blank ones, mixed per piece, crests, volume, detail, wall thickness |
| **Draw** | A flat pattern of each plate, true to size. Raise, sink or cut out shapes and logos, pull the outline, trace a picture |
| **Fit** | Width, depth and length per piece on top of the automatic refit, next to what plain scaling would have done |
| **Colour** | Four zones, the undersuit and wear and tear, for the whole suit or one piece |
| **Straps** | Real-size webbing slots and strap lengths cut to your body |
| **Cut** | Splits plates for your printer, adds bow-tie keys, pins, magnets or bolts, engraves a code inside every piece |
| **Move** | Bends joints until plates collide, says what you cannot do, and trims the plates in the way. Ten animated moves show the suit, and each is checked against your plates. Clips save as an upright video |
| **Check** | For pieces from files: can you get in, move, see and breathe, how thick are the walls, where does foam go, what does it weigh |
| **Print** | Weight, time and cost per piece, who prints what, progress, date planning, shopping list |
| **Print shops** | Quotes from real weights. Assign plates to a shop and they are cut again for its bed |
| **Build kit** | One STL per piece, a coloured 3MF with walls and infill per piece (read by PrusaSlicer), the joints, a parts list and a build guide with a connection plan |

## Make your own

**With AI.** Type what you have in mind and watch the plates arrive. The AI does not make a 3D model or a picture. It writes a recipe: which plates, which outlines, which shapes in millimetres on the pattern of each plate, which colours. That is why the result fits, is closed, can be cut and joined like everything else here, and stays editable. "Look at it and improve it" sends a front, back and face view of the result back to the AI, so it can see its own work.

It is told to design something new. Pictures go to the sculpt route, because plates cannot copy one. Everything it writes passes the same check as a share code from a stranger.

**From files.** Drop in STL, OBJ, 3MF, PLY or GLB. The file name says which piece it is, or you pick it. Suitwright finds the right way up out of 24 positions and the unit, lays the file against a blank plate of the same kind and moves its inside to your skin plus padding. The outside follows by the same amount, so walls and details keep their size. Then it is cut, joined and engraved like any other plate. One side can be mirrored to the other. Paint areas by clicking them.

**From nothing.** Start with blank plates that already fit and draw on their pattern. A square on the pattern is a square on the suit. Shapes are cut into the mesh along their exact outline, and the result stays a closed solid.

**A character you know.** Suitwright does not ship suits of existing characters: those designs belong to their makers. Bring files you may use, or draw with an official cosplay guide next to your work. The Create page links to a few of those guides. A shared suit only holds the name and fingerprint of a file, how it sits, its colours and joints. Someone with the same file gets the same setup. The file itself stays on your device.

**Sculpted from pictures.** Plates with shapes on them stay plates. For horns, scars, folds and battered metal you need a sculpture, so this route hands the shape to a 3D generator and does the rest itself:

1. Add up to six pictures: front, back, sides, close-ups. "Find the pieces for me" puts a box around every hard piece and lists what has to be sewn. Drag the boxes, or draw them yourself.
2. Per piece, an image model (Nano Banana Pro) draws it alone from four sides, on a plain ground. You check those before you pay for a sculpt, because whatever is wrong there ends up in 3D. Your own photos work too.
3. Tripo H3.5 (default) or Meshy 7.5 sculpts it, up to two million triangles with colours.
4. A generator delivers a solid lump in no particular size. Suitwright seats it on your body, takes out the body and the padding, hollows whatever is thicker than the wall, closes thin spots from the inside and keeps the outside untouched. Then you move it, resize it, choose the wall, cut eye openings, and it goes to cutting, joints and price like any other plate.

Inside Claude the page uses the viewer's own fal connector (`src/sculpt/fal.ts`): no key, no server. It cannot fetch the finished file there, so you save the model and open it yourself. One picture, or a pose with a weapon, can be drawn again first: upright, arms free, front and back. With a front and a back but no side, Meshy gets the job, because Tripo would ignore the back.

No generator connected? The same screen saves the cropped pictures, you sculpt them on the generator's own site and bring the file back. "Try the example" shows step 4 with three sculpts of our own.

**From a sheet with a whole character.** A turnaround with several figures is recognised and split into its views. You say which side each one shows, a generator turns them into one model, and that model goes through the same door as a file.

**From a whole character.** Drop the zip from a model site as it is, or a GLB, glTF, FBX, DAE or OBJ with its pictures. Suitwright matches loose pictures to materials by name, turns relief pictures the right way up, reads the bone names (Mixamo, Unreal, Maya, 3ds Max, Rigify and lookalikes), stands the figure up straight and sorts every bit of surface into helmet, chest, arms and legs. Skins that run over a joint are cut there in a clean line. Without a skeleton the joints are found from the outline, which needs a figure that stands straight. Blender files have to be exported as .glb first.

You click away skin, cloth and weapons: a piece, a material, one loose part, everything that looks like it, or a whole colour. What remains goes on your body as it is, with all its pictures. The whole figure gets one scale, limbs follow the length of yours, boots grow over your own shoes, and a piece bulges softly where you are wider than the character. A plate that exists on one side only stays on that side. Long hair, hoods and scraps of strap no longer throw off the fit.

### From a character to a costume

**Make the print shapes** does the engineering. The screen keeps showing the original, the Cut page shows what will be printed.

1. **Shape.** Each piece is filled towards the limb and closed. Then the mesh is refined, laid back on the original surface so edges are sharp again, and the relief pictures are turned into real height.
2. **Body.** The body with padding is taken out, and whatever is thicker than the wall is hollowed. A helmet you could not see out of gets eye openings.
3. **Room to move.** Plates that would cross are trimmed where you see it least. Then elbows, knees, hips, shoulders and neck are bent as far as daily life needs, and what collides is cut away. A piece never loses more than half.
4. **Getting in.** The narrowest ring of every closed piece is held against your hand, foot or head. What is too narrow is cut into a front and a back half with magnets in the seam.
5. **Holding on.** Bridges for 25 and 40 mm webbing are printed inside, where each piece hangs or closes. The build guide lists what connects to what.
6. **Check.** Rays through the finished shapes measure walls, gaps, sight and air. The page says what has to change before you print.

Use pictures you made or may use. A design by someone else stays theirs, also as a sculpt. Sharing a suit never shares the file.

## Run it

```sh
npm install
npm run dev        # http://localhost:5173
npm test           # geometry, scanning, pricing, database rules
npm run build      # static site in dist/
npm run build:single   # everything in one HTML file
```

`dist/` is a static site. Any host works, over HTTPS so the camera is allowed. On a phone it can be added to the home screen and keeps working offline.

## Connect the AI

| Where | How |
| --- | --- |
| On your own computer | Put a [Claude API key](https://platform.claude.com) in `.env.local` as `ANTHROPIC_API_KEY=…` and run `npm run dev`. The key stays in that process |
| On a live site | Set up the community below, run `supabase/migrations/0002_ai.sql`, then `npx supabase functions deploy design` and `npx supabase secrets set ANTHROPIC_API_KEY=…`. Build with `VITE_AI=on`. People sign in first and get 15 designs a day, a number you change in that SQL file |
| Sculpts from pictures | Add `FAL_KEY=…` from [fal.ai](https://fal.ai) to the same file. One account covers the views, Tripo and Meshy, and you pay per piece: about $0.30 for the views and $0.55 to $1.60 for the sculpt (December 2026) |
| On a server of your own | Fill in `.env` and run `docker compose up -d`, or `npm run build && npm run serve`. Then your phone can use it too. Without `SUITWRIGHT_PASSWORD` the AI answers only your own network. Set one before you make it reachable from outside, since every sculpt costs you money |
| Without a key | The AI page then offers to copy the question for any AI chat you already use, and builds the answer you paste back |

`SUITWRIGHT_MODEL` picks another model, the default is `claude-sonnet-5-6`. The browser only sends words and pictures. The instructions live on the server in `supabase/functions/_shared/ask.ts`, so the function is of no use for anything but armour. Words and pictures are passed on and not stored.

## How it is built

```
src/engine/   no DOM, no React, runs in Node and in a worker
  measures.ts   20 tape sizes, first guesses, sanity checks
  body.ts       rings, skeleton and poses that hit those sizes exactly
  patch.ts      turns a plate definition into a closed solid, without boolean operations
  marks.ts      drawn shapes as distances to their outline
  flat.ts       the flat pattern of a plate, both ways
  import.ts     brings model files upright, measures them and bends them to the body
  parts.ts      the plates: outline, relief per style, strap slots
  refit.ts      maker against wearer, per direction
  cut.ts        splitting, joints, engraved codes, print orientation
  motion.ts     collision test and automatic trimming
  anim.ts       the moves, and what each asks of your joints
  scan.ts       landmarks from a scan or from two silhouettes
  estimate.ts   plastic, time, cost, shop quotes
  export.ts     STL, 3MF, the kit
src/sculpt/   sculpting from pictures: boxes, jobs, carving, the example
src/ui/figurefile.ts, src/engine/figure.ts   reading a rigged character and taking it apart
server/       a small server for your own computer: the site plus the AI routes
src/ai/       the AI designer: reading its lines, asking, versions
src/three/    the 3D view and pictures
src/ui/       screens
src/api/      community client, falls back to example data
supabase/     database schema with access rules, and the AI function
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

- **AI designs differ in quality.** The files are always closed and in range, but taste is another matter. Eyes and vents can end up in odd places, so look at the helmet before you print, and use the change box.
- **The fal connector inside Claude was never called for real.** It follows fal's published description and is tested against a stand-in that answers in those shapes. The first real run may need a fix.
- **The plate designer works from words only.** It arranges plates and cannot copy a picture, so pictures go to the sculpt route.
- **The sculpt route was built without a real sculpt.** The connection to fal.ai follows its documentation and is tested against a stand-in. Carving is tested on sculpts we computed ourselves: helmets, shoulders, arms, chests, shins and knees with spikes, relief and holes in the mesh. Expect surprises with the first real ones, and look at the inside before you print.
- Whole characters were tested on figures of our own and on several downloaded game characters, with and without a skeleton. Print shapes are built from cells of roughly 1.1 to 1.7 mm on a computer and up to 2.2 mm on a phone, then refined to about 1 mm. Relief narrower than that is lost. Heights from pictures are an estimate: the slider for relief makes them stronger or weaker.
- A full suit in full detail takes minutes to calculate and a lot of memory. Use a computer for that, a phone for looking and planning.
- The strength advice is a rule of thumb per piece, not a calculation. The movement check bends stiff plates and knows no elastic. Sight and air are measured from where eyes and mouth usually are.
- Generators guess what no picture shows. Straps, chain mail, fur, leather and lights are better bought or sewn than sculpted.
- **Not proven on a printer yet.** The files are checked for being closed, in one piece and within the bed, and the joints are there, but nobody has printed a suit. Print one forearm and one joint first.
- Bringing files was tested on our own armour, turned and rescaled, not on files from many different modellers. A file with holes is flagged and has to be repaired first. Seams get joints where the wall is wide enough; loose bits and very narrow seams have to be glued, and the Check page says which. Very thick or very ornate insides fit less closely.
- Cost and time come from volume and surface, not from a slicer. The support part was compared with PrusaSlicer's tree supports on three pieces. Grid supports took two to three times as much. Fine relief prints slower than the estimate says.
- Photo and scan measuring was tested on computer-made bodies, with errors up to about 6%. Real people, clothes and hair will be worse. Check chest, waist, thigh, calf and forearm by tape.
- A hood, scarf or skirt from a character collides as a hard plate. Leave it out and sew it, and the head turns freely again.
- The movement check knows plates, not skin, foam or strap slack.
- Crests are glued on without built-in pins.
- The database accepts builds, reports and print orders with a quote and accept flow. The app can send a print request, but has no screen yet for shops to answer it, for posting build photos or for reporting a suit. Payment is not included.

This makes costumes. It gives no protection.
