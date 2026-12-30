---
name: pr-description
description: Open or update a pull request for Dead Air (drone-arcade) with a clear title and description. It puts a short summary first, then before/after screenshots and a clip captured from the running game, a small diagram when it helps, and collapsed risks and technical notes for reviewers. Use this whenever a pull request is being created or changed in this repo, including "open a PR", "create a PR", "ship this", "write the PR description", "PR title" or "update the PR", even if the user doesn't mention screenshots.
---

# Pull requests for Dead Air

A description is read by the reviewer deciding whether to open the diff, and months later by someone asking why the game behaves this way. Put what changed for the player first and a picture before a paragraph. Leave the mechanism at the bottom.

## Workflow

1. **Read the change against `origin/main`.** Run `git fetch origin` first, because a local `main` can be behind.
   - Committed work: `git log --oneline origin/main..HEAD` and `git diff origin/main...HEAD`.
   - Uncommitted work: `git diff HEAD`, and `git status --short` for new files, which no diff shows.
   - Read the conversation and any linked issue for the why.
2. **Check that the branch is ready.**
   - It isn't `main`. If it is, create a branch first.
   - `pnpm test`, `pnpm build` and `npx prettier --check` on the changed files pass.
   - Runtime loads of files in `public/` go through `asset()` or `texture()` from `src/materials.ts`, with no leading slash. A path such as `/bounce.bin` works locally but returns 404 on GitHub Pages, where the game sits in a subfolder.
   - Uncommitted work is committed or deliberately left out. Ask if that's unclear.
   - If the change touches what a player sees or reads (menus, HUD, prompts, copy, styles), run the `llm-ui-smell` skill on it. Fix what it finds and commit the fixes before capturing media, so the pictures match the branch. If the skill isn't listed, read `~/.claude/skills/llm-ui-smell/SKILL.md`. If that file is missing too, say the review was skipped.
3. **Capture media** for anything a player can see. See [Capturing media](#capturing-media).
4. **Write the title and body** to `$MEDIA/body.md`, next to the media, because `gh` resolves image paths from that folder.
5. **Get a yes before pushing**, unless the user already asked you to open the PR. Show the title, the body and the media list. Mention anything odd the captures revealed, so it can be fixed first.
6. **Push and open the PR.** Attach each file the body references once, and nothing else.
   ```bash
   git push -u origin HEAD
   gh pr create --base main --title "<title>" --body-file "$MEDIA/body.md" --attach "$MEDIA/after.png"
   ```
   If `gh pr view --json number,url` finds an existing PR, use `gh pr edit <number>` with the same `--title`, `--body-file` and `--attach` options.
7. **Verify the uploads.** `gh pr view --json body -q .body` should contain a `user-attachments` URL for each file and no `](./` paths. Then delete the media folder you created. If an upload failed, keep the folder and retry.
8. **Check the preview.** The `PR preview` workflow comments a link to a playable build of the branch. It runs for branches in this repo, not forks. Once the link is posted, open it and check that the game loads.
9. **Report** the PR link, the preview link and what to look at first. If the preview isn't ready yet, say so.

## Title

Say what the player now gets, in sentence case, with no `feat:` prefix and under about 70 characters.

- Good: "Hear enemies from where they are"
- Avoid: "feat(audio): update spatial.ts"

## Body

Size it to the change. Outside the collapsed block, aim for about 150 words for a fix, 300 for a feature and 500 at most. Leave out sections the PR doesn't need.

~~~markdown
**Summary**

- <What a player or maintainer now gets, one sentence per headline change.>
- <The one thing you need from the reviewer, if any.>

![<what the clip shows>](./clip.gif)

## <Heading that names the benefit>

- **<Hook>:** <a fact the summary left out, such as a key, a number or what stayed the same>

## Screenshots

| Before | After |
| --- | --- |
| ![<alt>](./before.png) | ![<alt>](./after.png) |

## How it works

```mermaid
flowchart LR
  ...
```

<details>
<summary><b>Details for reviewers</b></summary>

### Risks

- **Not checked:** <what wasn't verified or needs a person's eye>
- **<Area>:** <the check that covers it>
- **UI smells:** <for a UI change: what the review removed, what was kept and why, "none found" or "skipped">

### Technical overview

<The mechanism in three sentences at most.>

- `src/<file>`: <why to read it closely>
- **Checks:** <each command, its result and where it ran>

</details>

<attribution line, if your environment asks for one>
~~~

- **Summary:** no file paths, test counts or mechanism. Mention every headline change, fixes and tooling included.
- **Sections:** four at most, and only when one sentence isn't enough.
- **Diagram:** only when a flow, state or ownership changed. Draw the change, not the whole game, in a dozen nodes or fewer.
- **Nothing to see:** for tests, tooling or refactors, show command output in a fenced block and skip the screenshots.
- **Honesty:** report only checks that ran. A claim such as "balance is unchanged" needs the diff to support it.

Risks worth checking in this game:

| Change | Look at |
| --- | --- |
| Combat, waves or pickups | Every difficulty, shell supply, restarting mid-run, dying while pausing |
| Rendering or models | Bodycam on and off, frame time, flicker while moving |
| Sound | Mute, pausing, many enemies at once. Say if nobody has listened to it. |
| Menus or HUD | Start, briefing, pause and end screens; 1440x810, 844x390 and 390x844; keyboard focus |
| Assets or build | The PR preview loads with no 404s, and the size of `dist/` |
| Saved state | `dead-air-*` localStorage keys from older versions |

## Capturing media

`scripts/capture.mjs` serves a built folder, drives headless Chrome and writes PNGs, plus an MP4 and a GIF for each recording. It needs Node 22+, Chrome (or `CHROME=/path/to/chrome`) and ffmpeg. Frame rates recorded on a machine without a GPU are slow, so never use those clips to judge smoothness.

Keep media outside the repo. Run from the repo root:

```bash
MEDIA=$(mktemp -d)/pr-media && mkdir -p "$MEDIA"
pnpm build
node .agents/skills/pr-description/scripts/capture.mjs --dir dist --scenario "$MEDIA/after.json" --out "$MEDIA"
```

For "before" pictures, build `origin/main` in a throwaway worktree:

```bash
BASE=$(mktemp -d)/base && git worktree add --detach "$BASE" origin/main
(cd "$BASE" && pnpm install --frozen-lockfile && pnpm build)
node .agents/skills/pr-description/scripts/capture.mjs --dir "$BASE/dist" --scenario "$MEDIA/before.json" --out "$MEDIA"
git worktree remove --force "$BASE"
```

A scenario moves the game to the state worth showing:

```json
{
  "viewport": [1440, 810],
  "scale": 1,
  "storage": { "dead-air-best": "61.4", "dead-air-camera": "bodycam" },
  "steps": [
    { "waitFor": "!document.querySelector('#start').disabled" },
    { "screenshot": "start.png" },
    { "click": "#start" },
    { "waitFor": "!document.querySelector('#briefing').hidden" },
    { "click": "#go" },
    { "waitFor": "!document.querySelector('#hud').hidden" },
    { "wait": 3000 },
    { "record": "clip", "steps": [{ "key": "KeyW", "hold": 1500 }, { "key": "KeyJ" }, { "wait": 1500 }] },
    { "key": "KeyP" },
    { "waitFor": "!document.querySelector('#menu').hidden" },
    { "screenshot": "paused-footer.png", "selector": "footer", "pad": 24 }
  ]
}
```

| Step | Fields |
| --- | --- |
| Wait | `wait` in ms, or `waitFor` with a JS expression and an optional `timeout` |
| Act | `click` or `hover` with a selector, `key` with an optional `hold` in ms, or `eval` with JS |
| Screenshot | `screenshot` with a file name; `selector` and `pad` crop it |
| Record | `record` with a base name and nested `steps` |

- Wait a few seconds after starting a run before recording. The first frames are slow to draw, above all without a GPU, and the clip would show the briefing.
- `KeyJ` fires and the arrow keys look around, so a scenario needs no mouse.
- To show one effect, object or robot in a fixed pose, use the study pages listed in the README instead. They run from the dev server.
- The viewport is set once per scenario. Use a second scenario with `[390, 844]` when a menu changes.
- Keep clips to 3 to 6 seconds, and each file under GitHub's 10 MB limit. The script prints sizes.
- Open every image, and a few frames of every clip, before using them.
- Put the GIF under the summary, because it plays by itself. Put an MP4 in Screenshots as `![](./clip.mp4)`, alone on its own line.
