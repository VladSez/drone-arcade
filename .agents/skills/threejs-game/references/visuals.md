# Making a scene look real

Contents: decide what is live · light · materials · reflections · clutter · camera · speed · faults and causes

## Decide what is live

Write this table for the scene before building it. Everything that never changes can be precomputed at high quality; everything else costs frame time.

| | Usually baked | Usually live |
| --- | --- | --- |
| Sun | bounce and sky fill | direct light, through one shadow map |
| Room | walls, floor, large cover | doors, breakable walls |
| Moving things | light probes give them ambient light | their own shadow |
| View-dependent | – | reflections, glints, fog shafts |
| Player's lamp | – | direct light, plus a cheap one-bounce estimate if it matters |

A moving sun, day and night, or walls the player can remove invalidate a bake. Ask about these early.

## Light

- Keep the scene in HDR (`HalfFloatType` targets) until the final pass, then tone map once. If a custom final pass tone maps, make sure the renderer doesn't do it as well.
- Start with the sun and sky only. Flat light usually means too much ambient or hemisphere light. Remove it, add bounce, then judge again.
- Bounced light carries colour: sunlit wood warms the ceiling, and a green wall tints the floor beside it.
- Auto exposure should adapt quickly towards bright windows and slowly back into the dark. Freeze it for comparisons.
- Light shafts: integrate the sun's shadow map along the view ray at half resolution. With too much scattering, the air hides the walls. Reduce it until the far wall reads clearly.
- A handheld lamp needs the same occlusion everywhere. When adding rooms, check that its bounce doesn't pass through the new walls.

## Materials

- Three.js textures: `SRGBColorSpace` for colour maps, none for roughness, normal and metalness. A washed-out or oily look is often this mistake.
- Ask for **flat, evenly lit, shine-free** source textures, whether scanned or generated. Shine belongs to the shader, through roughness and Fresnel. Highlights painted into a texture don't move with the camera.
- Roughness variation sells a surface more than colour does: fingerprints, worn paths, dried puddles.
- Tiles are a layout, not a picture: compute the grid, recess the grout, vary each tile's tone and roughness slightly.
- **Put wear where the building causes it:** rain streaks below openings, rust below fittings, missing tiles at the waterline, dirt in corners. A single damaged patch that repeats is noticed immediately. Combine two scales of noise with this placement.

## Reflections

- Rough and semi-gloss surfaces: a reflection probe per room, filtered with `PMREMGenerator`. Hide planar water while capturing it.
- Puddles, still water and polished floors: a mirrored camera into a smaller target, only while visible.
- Reflections of a neighbouring room need that room to be visible to the *mirrored* camera, which sits below the floor. Visibility openings that stop at floor level cause popping at doorways.

## Clutter

- Real abandoned or busy places hold thousands of small things. Use `InstancedMesh` per material and room, and hide whole groups by room and by size on screen.
- Only pieces large enough to notice should cast shadows or enter the bake.
- Scatter by cause: rubble below holes, leaves against the windward wall. Keep the walking line clear so that it reads as a path.
- Fill what is visible through windows and holes. An empty backdrop gives the set away.

## Camera and feel

- Time footsteps and head bob from the distance **actually moved after collision**. Walking into a wall must stop both.
- People lengthen their stride more than they quicken it: about 2 steps a second when careful, 2.4 walking and 3.2 sprinting.
- Add sway as roll and offset, not rotation, so that shots still land on the reticle. Shrink all camera motion under `prefers-reduced-motion`.
- Landing, recoil and hits are damped springs, never a linear movement.

## Speed

Measure before optimising: `visual.mjs timing` on a real GPU, in the worst view, not the average one.

- 60 fps leaves 16.7 ms a frame. Aim for a 95% time under 12 ms, so that background work doesn't cause drops.
- Pixels are usually the limit. Cap the total (`setPixelRatio` from a pixel budget) and **show the real render size** in the settings. A hidden cap makes a "4K" option a lie.
- Then draw calls (`renderer.info.render.calls`): merge static geometry by material and instance the rest.
- Compile and upload before play. Draw every enemy and effect once behind the loading screen, or the first one stalls a frame.
- Don't allocate in the frame loop. Reuse vectors, and pool bodies and particles.

## Faults and causes

| Seen | Likely cause |
| --- | --- |
| Shimmering or square gaps where surfaces meet | Two surfaces at the same height. Separate them by at least 2 mm nearby, more far away, or raise the camera's near plane |
| Light, fog or reflection pops in a doorway | Room visibility, probe choice or fog distance switches at the threshold. Blend it, and run `seam` |
| Dark lines at the foot of walls | Shadow bias too low, or buried lightmap texels |
| Light leaks at wall bases | Shadow bias too high, or walls without thickness |
| Glow from the wrong side of a wall | Bounce or probes that don't test for that wall |
| Black bake on one wall | The chart or the surface winding faces the wrong way |
| Everything grey or milky | Tone mapping twice, sRGB applied twice, or too much fog |
| New geometry looks pasted in | Light not baked again after the change |
