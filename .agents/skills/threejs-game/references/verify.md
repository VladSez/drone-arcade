# Checking what the player sees

## The study page

Scripts need a way to stand somewhere, draw one frame and read it. Reuse the project's study or debug page if there is one, or add a page beside the game that uses the **real renderer** without menus, HUD or simulation. It must provide:

```ts
Object.assign(window, {
	study: {
		ready: true, // set only when textures, probes and shaders are ready
		canvas,
		/** position in metres, yaw and pitch in radians; yaw 0 looks along −Z. null keeps the page's own view. */
		pose({ position, yaw, pitch }) {},
		/** Draws exactly one frame and advances effects by dt seconds. draw(0) must be repeatable. */
		draw(dt = 0) {},
	},
})
```

`draw(0)` must give the same picture every time. The usual reasons it doesn't: grain or sway driven by the clock instead of `dt`, `Math.random()` in scatter code (use a seeded generator), auto exposure still adapting, or a texture that loads after `ready`. Prove it first: `shoot` twice into two folders, and `diff` must report 0%.

## Commands

Run them from a folder that has Playwright installed (`npm i playwright && npx playwright install chromium`). It doesn't need to be a dependency of the game.

```bash
V=<this skill's folder>/scripts/visual.mjs
node $V shoot http://127.0.0.1:5173/study.html --poses poses.json --out before
node $V diff before after --out changed --max 0.5
node $V seam http://127.0.0.1:5173/study.html --from=0,1.7,3 --to=0,1.7,1
node $V timing http://127.0.0.1:5173/study.html --poses poses.json
```

`poses.json` maps names to poses: `{ "hall": { "position": [0, 1.7, 9], "yaw": 0, "pitch": 0 } }`. Keep it in the repository with one pose per room, one for each past bug, and the slowest view. Write negative coordinates with `=`, as in `--from=-1,0,0`.

- **diff** reports the share of changed pixels, the worst change, the brightness shift and the area, and writes heat maps. It exits with 1 above `--max` percent. A change of light should move the whole picture a little; a change to one prop should stay inside its box.
- **seam** looks in four directions, 10 µm before and after the middle of the line. A few scattered pixels at edges are normal. A block, a line or a shift in brightness is a real pop.
- **timing** includes the GPU's work. If the renderer is SwiftShader or llvmpipe, there is no GPU, and the numbers only compare builds.

## Reporting and fixing a visual bug

1. Get a screenshot, the position, the direction of movement and the direction of view. If only a screenshot exists, find the spot by matching objects in it.
2. Reproduce it as a pose or a seam check that **fails**.
3. Switch off one system at a time (fog, reflections, probes, shadows, bake) until it disappears. That names the culprit faster than reading shaders.
4. Fix it, rerun the failing check, and then the other poses, for side effects.
5. Keep the check.

## Look at the picture yourself

Open the screenshots and answer: Where does the light come from? Is anything floating, repeating or pure black? Does the far wall read? Would a photograph of this place have more in it? What does the eye land on, and is that where the player should go?
