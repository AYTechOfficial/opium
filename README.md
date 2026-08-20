# NPC 1 — three.js open world

Third-person open world built around the `npc_1` Character Creator / AccuRig character
and the sixteen ActorCore clips that ship beside it.

```bash
npm install
npm run dev      # http://127.0.0.1:5173
npm run build    # production bundle in dist/
```

On boot you pick a quality tier — **Medium**, **High** or **Realistic** — which sets
resolution scale, shadow resolution, terrain detail, grass density and radius, tree
count, and whether the water does a real reflection pass. `?q=high` skips the menu.

## Controls

| | |
|---|---|
| `W A S D` | walk (the `walk-*` clips) |
| `Shift` | catwalk while held |
| `C` | catwalk on / off |
| `T` | let her walk on her own (the relaxed walk) |
| `E` | sit on the bench by the pond, or stand up |
| `F` | dance — press again for the next of three |
| `G` | change pose |
| `V` | close-up camera |
| `H` | hide the key list |
| mouse | orbit, wheel zooms; click to capture the pointer |

On a phone or tablet the on-screen controls appear automatically: an analogue
thumbstick bottom-left, drag anywhere to look, action buttons bottom-right, and a
two-finger pinch to zoom. On a laptop or desktop they never appear — including on a
Windows laptop with a touchscreen, because the test is whether the *primary*
pointer is a finger, not whether the panel can be touched. `?touch=1` forces them
on for testing on a desktop, `?touch=0` forces them off on a phone.

Leave her alone for twelve seconds and she starts wandering by herself, strolling
between spots she picks on reachable ground. Any movement key takes control back
immediately and switches her to the normal walk. That split is deliberate: the
relaxed walk is the gait an NPC uses, and `src/wander.js` is written so another
character can be dropped in with the same component.

## The world

A 512 m valley: rolling meadow in the middle, mountains around the rim, and a river
that comes down out of the hills into a pond. Terrain, river and pond all come from
one height function in `src/terrain.js`, and only the river channel and pond basin sit
below the water line — so a single water plane renders exactly the wet parts.

Grass, tree canopies and reeds share one set of wind uniforms (`src/vegetation.js`),
so everything sways to the same gust. Grass is geometry rather than alpha-tested
quads, placed on a jittered grid that re-centres on the player; tufts keep their world
position between refreshes so nothing crawls as you walk. Trees are two instanced
meshes per species — bark and leaf cards — with the canopy bending more than the trunk.

Textures are generated, not shipped: `python tools/make-textures.py` writes tiling
bark, leaves, ground, rock and water-normal maps into `public/assets/gen`.

Press `E` near the bench and the camera lifts off, skims across the pond for three
seconds and settles behind her while she sits — the hand-back is a continuous move
rather than a cut, because the cinematic ends on the pose the third-person rig resumes
from.

## What the character loader has to fix

Four problems in the source assets are handled in code rather than by hand-editing the
files. Each has a check under `tools/`.

**FBXLoader duplicates this skeleton.** `npc_1.fbx` shares one 101-bone skeleton across
six skinned meshes, which the loader does not support: it emits six nested copies, 601
bones instead of 101. A clip bound by bone name then drives only one copy while the
nesting compounds transforms. `src/skeletonFix.js` keeps the first copy, rebinds every
mesh onto it preserving bone order and `boneInverses`, and detaches the rest.
`node tools/verify-skeleton.mjs` confirms it.

**The character has no colour or normal maps.** `npc_1.fbx` embeds only metallic maps,
and its own texture folder is roughness/AO/metallic. The diffuse and normal maps live
in `Female2_Tpose_Nude.fbm`, which is the same mesh and UV layout — its baked AO maps
are pixel-identical — so `src/materials.js` wires them up per material name. Body UVs
span six UDIM columns, which `RepeatWrapping` resolves.

**The clips are in-place.** The root bone barely moves, so ground speed has to come out
of the animation. `Character.measureGaits` counts the steps in each loop and takes the
widest stance as the step length; steps × step length / duration is the speed the clip
implies. The clip is then time-scaled towards a target pace and she moves at exactly the
scaled speed, so the feet do not skate. The source clips step at 70–94 per minute, well
under a natural 100–110, so the walk gets a mild ×1.27 rather than a large speed-up.
`node tools/measure-locomotion.mjs` prints the raw numbers.

**69 MB of FBX for the animations.** `tools/bake-animations.mjs` drops the constant
scale tracks, flattens the static position tracks to two keys, resamples to 30 fps and
writes JSON: 69 MB becomes 16 MB with no FBX parsing at load.
`node tools/verify-baked-clips.mjs` samples both versions on the real skeleton and
reports the worst bone deviation — currently 1.11 cm, on the fastest dance gesture.

Two failures found while building this are worth knowing about, because both are silent:

- `AnimationClip.parse` copies `json.uuid`, and baked clips have none. `AnimationMixer`
  keys its action cache by clip uuid, so every clip resolved to the same action and only
  the first one ever played. The loader now assigns a fresh uuid; the verifier asserts
  distinct actions.
- `Skeleton.pose()` is not safe here. Each mesh's skeleton omits `RL_BoneRoot`, so
  pose() rebuilds the hip against whatever the root matrix happens to be and can leave a
  bogus scale behind — and nothing resets it, because the baked clips have no scale
  tracks. The character rendered as nothing at all. `restPose()` no longer calls it.

## Phones and tablets

It runs. iOS 15+ Safari, iPadOS and Android Chrome all have the WebGL 2 features
this uses, and there is no pointer lock involved on touch — looking around is a
drag, so nothing is blocked by Safari's gesture rules. Picking a quality tier also
applies a touch profile on top: device pixel ratio capped at 1.25, shadow map at
1024, fewer trees and reeds, a tighter grass radius, and plain water unless you
explicitly choose Realistic. An M-series iPad holds 60 fps on High; a mid-range
phone wants Medium.

The honest caveat is the download. A cold visit pulls about 67 MB — 40 MB of
character textures, 16 MB of animation clips (2.3 MB after gzip, which Vercel does
for JSON), and 9.6 MB for the character mesh. That is fine on wifi and slow on
cellular. Halving it is a texture pass away: most maps in `public/assets/tex` are
2048², and 1024² is plenty for a character seen from a few metres.

## Deploying to Vercel

The deploy root is this `game/` directory, not the repository root — the folder
above holds the raw source art (`characters/`, `animations/`, `textures/`), which
is far larger than Vercel's upload limit and is not needed at runtime.

From `game/`:

```bash
npx vercel        # first run links the project and asks a few questions
npx vercel --prod
```

`vercel.json` sets the Vite build, the `dist` output and long cache lifetimes for
the generated textures and clips, so repeat visits do not re-download them.

Deploying through Git instead: push the repo, import it in Vercel, and set
**Root Directory** to `game`. Vercel's CLI upload limit is 100 MB on Hobby and
this project is about 67 MB, so the CLI path works today but will not survive many
more assets — Git-based deploys have no such limit. Hobby also includes 100 GB of
transfer a month, which is roughly 1,500 cold visits at the current payload.

## Debug hooks

`?demo=walk|catwalk|stroll|dance|sit` drives her without a held key, `?autostop=N`
releases it after N seconds, and `?dist=`, `?yaw=`, `?pitch=` place the orbit camera.
Runtime errors are printed into a panel in the page as well as the console, and the HUD
shows the live clip plus the last transitions. `window.__game` exposes the character,
terrain and quality tier.

## Notes

The source character is an unclothed base body; `Female_Angled` turned out to be part of
the hair, not clothing. `../animations` holds the original FBX exports and `../characters` the
character; neither is served — only the baked clips in `public/assets/clips` and
the character in `public/assets/character` are.
