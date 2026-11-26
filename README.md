# Pocket Pitch ⚽

A retro arcade football game with a club-management career, built with **TypeScript**, **Phaser 3** and **Vite**. Pick a club in one of five European leagues, build the squad, negotiate transfers, and play every match yourself — or let the season simulate.

Inspired by the arcade sports-management genre (games like Hoop Land), reimagined for football with its own look and systems. All clubs, players and managers are fictional.

## Features

**On the pitch**
- Full 11v11 matches on a scrolling pixel-art pitch with a radar, popups for tackles, interceptions and headers, and a stats screen.
- Player attributes drive everything: pace, dribbling, passing, shooting, defending and physical strength all change how a player moves and plays.
- Timed standing tackles and slide tackles, shoulder-to-shoulder duels, interceptions, headers, fouls, cards, free kicks with walls, corners and penalties.

**In the office**
- 96 clubs across five leagues, each with a generated crest, squad and manager.
- Transfer market with two-stage negotiation (fee with the club, wages and contract length with the player) and a player-interest system.
- Board-set budgets that depend on results, contracts, release pay-offs and wage budgets.
- XP-based player progression, ageing, retirement and academy graduates.
- League tables, stat leaders, fixtures, end-of-season awards, trophy cabinets and career histories for every player and manager.

See **[CHANGELOG.md](CHANGELOG.md)** for the version-by-version history of the project.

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

## Controls

| Action | Keys |
|---|---|
| Move | WASD / arrow keys |
| Sprint | Shift |
| Pass (with the ball) / switch player (without) | J or Z |
| Shoot (hold for power, up/down to aim) / tackle | K, X or Space |
| Pause | Esc |

## Project structure

```
src/
  data/        league and club data, name pools (edit these to rename anything)
  game/        game logic: world generation, season sim, transfers, saves
  match/       the playable match (Phaser scene)
  main.ts      management screens and app flow
  style.css    UI styling
```

## Roadmap

Planned for later versions: offside rule, live substitutions, domestic cups and a European competition, training, youth academy management, morale and fatigue, promotion and relegation, and more game modes.

## Disclaimer

Pocket Pitch is a personal project. All clubs, players and managers are fictional and any resemblance to real teams or people is coincidental.
