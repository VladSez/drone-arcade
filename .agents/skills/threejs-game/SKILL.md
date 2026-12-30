---
name: threejs-game
description: Build and improve browser 3D games and real-time graphics with Three.js, from first playable scene to final polish. Covers lighting and baked global illumination, materials, reflections, HDR, spatial audio and ready-to-paste sound prompts for ChatGPT, game feel, visual regression checks and frame timing. Use this whenever the user works on a Three.js or WebGL/WebGPU game, a walkable 3D scene, a shader, realistic lighting, game sound or 3D audio, or reports a visual bug such as flicker, popping, flat light, repeating textures or a slow frame, even if they never say "Three.js" or "graphics". Not for 2D web page animation, videos, or CAD.
---

# Three.js games: from idea to polish

A game is judged by walking through it, looking and listening. You can't do any of that by reading code, so the core of this skill is a loop in which every change is seen or measured:

**brief → early playable → play notes → change → check the same view → repeat**

Files in this skill. Paths are relative to the folder this file is in; use its full path when running a script from a project:

| Read or run | When |
| --- | --- |
| `references/visuals.md` | Before changing light, materials, reflections, clutter or performance |
| `references/baking.md` | Before baking light, or deciding whether to |
| `references/audio.md` | Before adding or changing any sound |
| `references/verify.md` | Before the first visual change in a project, and for any visual bug |
| `scripts/visual.mjs` | Screenshots, before/after comparison, doorway flicker, frame timing |
| `scripts/bake.ts`, `scripts/bake-helpers.ts` | Path trace lightmaps and light probes |
| `scripts/check-sounds.mjs` | Find silent, late, clipped or badly looping sound files |
| `scripts/test-audio.mjs` | Measure what each ear hears from the audio kit |
| `scripts/compare-mix.mjs` | Compare the loudness of every game event before and after an audio change |
| `scripts/listen.mjs` | Optional: have ChatGPT's model hear clips without pasting. Only when the user asks for it |
| `assets/spatial-audio.ts` | Copy into a game: 3D sound, occlusion, room echo, mixing |
| `assets/baked-light.ts` | Copy into a game: loads and applies baked light |
| `tests/` | Known answers for the baker, loader and seam check. Run after changing them |

## 1. Look at the project first

Follow what the game already does: its study pages, sound names, units and code style. Run its tests and take baseline screenshots **before** the first change. Without a "before", you can't show that something improved, or that nothing else moved.

For work that isn't a small fix, settle these in one short round of questions, with a recommendation for each:

- **Place, time and mood** in one sentence, with a real reference: "abandoned swimming hall, late sun through broken windows, body camera".
- **What changes during play**: does the sun move, do walls break, do doors open? This decides what can be baked, and it's expensive to reverse.
- **Target**: desktop or phone, frame rate and resolution.
- **What the player does and feels**, and what must *not* be there, such as music or a pursuer.

## 2. Get something playable early

Build one small room that can be walked through, with correct scale, final light direction and tone mapping, before adding detail. Give the user the link at that point. Their notes from playing are worth more than a longer specification, and later steering is cheap while the scene is small.

For a new area, write a room-by-room plan first: size, light source, route, what is heard before it is seen, and what draws the player on. Get a yes before building it. Good progressions change one thing steadily, such as cleaner, wetter or brighter with every room.

## 3. Improve in the order the eye notices

1. **Light**: direction, contrast between sun and shade, bounced colour, exposure.
2. **Scale and silhouette**: door heights, ceiling, what is visible through every opening.
3. **Surface**: roughness variation, wear placed where the building would cause it.
4. **Clutter**: many small things near walls and corners, few in the walking path.
5. **Motion and sound**: camera weight, dust, footsteps, room echo.
6. **Effects**: bloom, grain, lens dirt. They flatter a good image and can't rescue a flat one.

"It looks fake" is usually item 1 or 3. Details are in `references/visuals.md`.

## 4. Check every change

- **Visual change:** `visual.mjs shoot` before and after from the same poses, then `diff`. Open the pictures and look at them; a passing number says that something changed, not that it's better.
- **Compare one thing at a time.** Hold camera, exposure, time and random seed still, or the comparison shows nothing.
- **Visual bug:** ask where the player stood, which way they moved and looked. Reproduce that exact movement, fix it, and repeat the *same* movement. Keep the pose as a permanent check, because the same fault returns in the next room.
- **Doorways and zone borders:** `visual.mjs seam`. It steps 10 µm either side, where nothing visible should change.
- **Sound:** you probably can't hear it. Measure files with `check-sounds.mjs` and the mix with `compare-mix.mjs`. Then give the user a prompt to paste into ChatGPT with the clips attached, as `references/audio.md` describes. Say plainly what no person has listened to yet.
- **New sounds:** write prompts for the user to paste into ChatGPT, then check the files they save. Don't generate sounds through other services unless asked.
- **Speed:** time it on a real GPU, usually the user's own machine. Numbers from a cloud sandbox without a GPU only compare two builds.
- **Any check that has never failed is unproven.** Break the thing on purpose once and see the check catch it.

## 5. Where work runs

Heavy jobs (light bakes, browser tests, many screenshots) suit a many-core sandbox. If the user has a sandbox skill or a stated preference, follow it. Bakes scale with cores, and Chromium draws WebGL in software there, so screenshots are correct but slow. Keep the study viewport at 1280 × 720 or less.

## 6. Hand over

Say what changed, what it looks or sounds like now, and where each check ran. Include before and after pictures for visual work, and a link or command to play it. List what needs the user's own eyes, ears or graphics card.

## Where this comes from

The workflow and many of the lessons come from two OpenAI articles, checked and extended with tests on a real game: [building Afterlight](https://developers.openai.com/blog/building-afterlight-with-astra) and [better sound for 3D worlds](https://developers.openai.com/blog/how-to-make-your-3d-worlds-sound-better). The articles give no code, mixing levels or speed budgets. Those parts are this skill's own, so adjust them when a project shows better numbers.
