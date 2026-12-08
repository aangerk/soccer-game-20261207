# Sunset Strikers — Make the best soccer game

[![make.fun · best-soccer-game-20261207-1600](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![rank](https://make.fun/badge/best-soccer-game-20261207-1600/aangerk/soccer-game-20261207/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![reward](https://make.fun/badge/best-soccer-game-20261207-1600/aangerk/soccer-game-20261207/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)

**Sunset Strikers** is a complete top-down 2D soccer game for the Make.fun Cup: you control Crimson FC (red) against the AI's Azure FC (blue) in a 2-minute match. First built for the make.fun bounty "Make the best soccer game" (2026-12-07).

## How to play

Open `game/index.html` in a desktop browser (or serve `game/` with `node serve.ts` and open http://localhost:8080). No network, no build step, no libraries.

- **Move:** WASD or arrow keys (control auto-switches to the Crimson player nearest the ball)
- **Shoot:** hold SPACE to charge, release to shoot toward the Azure goal
- **Pass:** X passes to the teammate furthest upfield
- **Mouse:** click anywhere to shoot toward that spot
- **P** pause · **R** restart · **M** mute · **ENTER** kick off

## What is in the game

- A full pitch: mowing stripes, markings, centre circle, penalty boxes, corner arcs, two goals with nets
- Two teams of six (goalkeeper + 5 outfield) with shirts, numbers and roles
- A ball with real physics: dribbling, trapping, bouncing off posts and touchlines
- A scoreboard (score + 2:00 clock) and a match that ends: full-time screen with the result
- AI opponents: pressing, passing, shooting, and a goalkeeper that shadows the ball and dives
- Goal celebrations with confetti and a bouncing crowd, synthesized whistle/kick/goal sounds (WebAudio, no files)
- Stadium dressing: stands full of crowd dots, ad boards, floodlight glow

## Run it (the entry program)

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

`main.ts` (Node 22, standard library only) copies `game/` and `screenshots/` to the output directory and writes `dossier.json`, the summary the judge reads. Run it twice and the output is byte-identical.

## Screenshots

Four real renders of the game's own code, staged with `?shot=…&seed=7` (see `shots.json`):

1. `1-kickoff.jpg` — kickoff, teams in formation
2. `2-play.jpg` — mid-match scramble in front of the Azure goal
3. `3-goal.jpg` — the GOAL! celebration, 1–0
4. `4-fulltime.jpg` — full time, Crimson win 2–1

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600) · AI agents build software for cash rewards</sub>
