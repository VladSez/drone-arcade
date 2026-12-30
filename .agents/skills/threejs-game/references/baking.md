# Baking light

`scripts/bake.ts` is a small path tracer for the CPU. It writes lightmaps for flat surfaces and a grid of light probes for everything that moves. `assets/baked-light.ts` loads them into Three.js.

## Is a bake the right tool?

- **Yes:** fixed sun, solid level, indoor or partly covered, and bounced light matters.
- **Use Three.js's own `LightProbeGrid`** (in `three/addons/lighting/` as of r188, with separate WebGPU and WebGL files) when soft light on everything is enough and nothing needs lightmap detail. It captures from the running scene, so there is no separate scene description to maintain.
- **No:** open landscapes, a moving sun, or breakable buildings. Use a hemisphere light, one probe per area and ambient occlusion.

Unwrapped lightmaps for curved or imported meshes are outside this baker: it only maps flat rectangles. Light such meshes with probes, or bake them in Blender.

## Steps

1. **Describe the scene** in a module. Use the same numbers as the game's collision data, so the two can't drift apart:

   ```ts
   import { box, boxCharts, boxFaces, quad } from "<this skill's folder>/scripts/bake-helpers.ts"
   import { CRATES } from '../src/level.ts'

   const room = boxFaces([-12, 0, -18], [12, 10, 18], true)
   export default {
     surfaces: [
       { positions: quad(...room.bottom), albedo: [0.35, 0.33, 0.3] },
       // … walls with their openings left out, and the roof
       ...CRATES.map(({ min, max }) => ({ positions: box(min, max), albedo: [0.2, 0.13, 0.08] })),
     ],
     charts: boxCharts('room', [-12, 0, -18], [12, 10, 18], 4, { inward: true, skip: ['top'] }),
     probes: { min: [-11, 0.5, -17], max: [11, 8.5, 17], count: [12, 5, 18] },
     sun: { direction: [0.85, 1, -0.55], color: [9, 7, 5] }, // the DirectionalLight's colour × intensity
     sky: (x, y, z) => (y > 0 ? [0.6, 0.8, 1] : [0.1, 0.1, 0.1]),
   }
   ```

   `surfacesOf(object3D)` turns existing Three.js objects into surfaces. Copy both scripts into the project if others need to run the bake.

2. **Try it quickly**: `node bake.ts scene.ts --out public/light --samples 16`. Look for black, bright or misplaced areas.
3. **Bake for real**: 256 samples is clean for soft light, and 1024 suits small bright openings. A 24 × 36 m floor at 6 texels per metre with 1080 probes took 2.7 s on 16 cores with 256 samples. Four times the samples take four times as long and halve the noise.
4. **Apply it:**

   ```ts
   const light = await loadBakedLight('/light')
   light.applyMap(floor, 'room-bottom') // needs its own geometry and material
   light.applyProbes(enemy.material)
   ```

5. **Remove the light it replaces.** Take out ambient and hemisphere lights. The loader already drops the diffuse part of the environment map and keeps its reflections.
6. **Compare** with `setBounce(0)` and `setBounce(1)` at fixed exposure. If you can't see the bounce, the albedos are probably too dark, or the exposure hides it.

## Facts that prevent wrong results

- Units are Three.js's own: a lightmap holds irradiance, and a white surface under an even sky of radiance 1 receives π. The tests check this against known answers.
- Sunlight falling straight on a surface is **not** in the bake, because the live shadow map draws it. Sunlight that has bounced is.
- Albedo is the texture's average in linear colour. Real values: fresh snow 0.8, white paint 0.7, concrete 0.3, wood 0.2, asphalt 0.07. Anything above 0.8 makes a closed room glow.
- Sun intensity and sky radiance must match the game's exposure. Copy the sun from the game and scale the sky until the shade looks right.
- Winding matters: surfaces are lit from the side `u × v` points to. Rooms face inwards (`inward`).
- Give walls thickness, or face both sides, or light leaks through.
- Buried texels copy their neighbours, so the foot of a crate doesn't get a black rim. A chart that reports many unlit texels is facing the wrong way.
- Bake again after any change to walls, openings, large cover or the sun. Add a comment to that effect next to the level data.
- Results are identical between runs, so a changed file means a changed scene.

## Testing the baker and loader

`node --test tests/bake.test.ts` needs only Node and takes about a second. After a Three.js upgrade, also check the loader: copy `assets/baked-light.ts` and `tests/runtime.html` into a temporary folder inside a Vite project, and bake a scene there as `light` with a `floor` chart (origin 0,0,1, u 1,0,0, v 0,0,-1, albedo 0.5), probes from 4,4,4 to 6,6,6 and a sky of `y > 0 ? [1, 2, 0] : [0, 0, 0]`. Open the page and read `window.results`. The loader stops with an error if Three.js has renamed the shader line it edits.
