# Pocket Pitch ⚽

A retro arcade football game with a club-management career, built with **TypeScript**, **Phaser 3** and **Vite**. Pick a club in one of five European leagues, build the squad, negotiate transfers, and play every match yourself — or let the season simulate.

Inspired by the arcade sports-management genre (games like Hoop Land), reimagined for football with its own look and systems. All clubs, players and managers are fictional.

## Features

**On the pitch**
- Full 11v11 matches on a scrolling pixel-art pitch with a radar, popups for tackles, interceptions and headers, and a stats screen.
- Player attributes drive everything: pace, dribbling, passing, shooting, defending and physical strength all change how a player moves and plays.
- Timed standing tackles and slide tackles, shoulder-to-shoulder duels, interceptions, headers, fouls, cards, free kicks with walls, corners and penalties.
- Players tire during the match; make up to three live substitutions from the pause menu.

**In the office**
- 96 clubs across five leagues, each with a generated crest, squad and manager.
- A coach who scouts every opponent and picks the team on form, matchups and his own style — and explains why.
- Form, fatigue, morale, injuries, suspensions and substitutes, so squad depth matters over a season.
- Transfer market with two-stage negotiation (fee with the club, wages and contract length with the player) and a player-interest system.
- Board-set budgets that depend on results, contracts, release pay-offs and wage budgets.
- XP-based player progression, ageing, retirement and academy graduates.
- League tables, stat leaders, fixtures, end-of-season awards, trophy cabinets and career histories for every player and manager.

## Version history

| Version | Focus |
|---|---|
| **v1.3** | Fatigue and match fitness, player morale, live substitutions in played matches |
| **v1.2** | Saves to disk and save export/import; a coach who adapts to each opponent; form, injuries, suspensions and substitutes |
| **v1.1** | Realism pass: attributes that matter, visible tackling and physical duels, set-piece space, tougher finances, transfer and wage negotiation, contracts, XP progression |
| **v1.0** | First playable version: 11v11 arcade match, five leagues, transfer market, lineups, season simulation, awards and saves |

The full list of changes in each version is in **[CHANGELOG.md](CHANGELOG.md)**.

## Getting started

Requires [Node.js](https://nodejs.org/) 18 or newer.

```bash
npm install
npm run dev
```

Then open http://localhost:5173.

| Command | What it does |
|---|---|
| `npm run dev` | Start the development server |
| `npm run build` | Type-check and build a static site into `dist/` |
| `npm run preview` | Serve the production build locally |

## Saving your progress

The game autosaves after every match and transfer, into one of three career slots.

- **Running locally** (`npm run dev` or `npm run preview`): saves are written as JSON files to the `saves/` folder in the project, so they survive closing the browser. The folder is git-ignored, so your careers never end up in the repository.
- **Static hosting** (for example GitHub Pages): there is no server, so saves live in the browser. Use **Settings → Export save file** to keep a backup and **Import file** on the title screen to load it again — on any computer.

## Controls

| Action | Keys |
|---|---|
| Move | WASD / arrow keys |
| Sprint | Shift |
| Pass (with the ball) / switch player (without) | J or Z |
| Shoot (hold for power, up/down to aim) / tackle | K, X or Space |
| Pause and substitutions | Esc |

## Project structure

```
src/
  data/        league and club data, name pools (edit these to rename anything)
  game/        game logic: world generation, coach AI, season sim, transfers, saves
  match/       the playable match (Phaser scene)
  main.ts      management screens and app flow
  style.css    UI styling
vite.config.ts dev-server plugin that stores saves in saves/
```

## Publishing a playable version

`npm run build` produces a static site in `dist/` with relative asset paths, so it can be hosted on GitHub Pages, Netlify or itch.io. On static hosting the game saves in the browser (see above).

## Roadmap

Planned for later versions: offside rule, domestic cups and a European competition (more fixtures to rotate for), training, youth academy management, promotion and relegation, and more game modes.

## Disclaimer

Pocket Pitch is a personal project. All clubs, players and managers are fictional and any resemblance to real teams or people is coincidental.
