# Pocket Pitch ⚽

A retro pixel-art football game with a club-management career, built with **TypeScript**, **Phaser 3** and **Vite**. Take over any club in a 13-league football pyramid across five countries, build the squad, negotiate transfers, chase cups and European nights, and play every match yourself or let the season simulate.

Inspired by the arcade sports-management genre (games like Hoop Land), reimagined for football with its own look and systems. All clubs, players and managers are fictional.

## Features

**On the pitch**
- Full 11v11 matches in a pixel-art stadium, with a radar, pop-ups for tackles, interceptions and headers, goal replays and a stats screen.
- Assisted passing: passes lead the receiver and arrive at a good pace, and the receiver runs to meet the ball. Accuracy still depends on the passer's attributes and the pressure he's under, and the receiver's first touch can let him down.
- Through balls, lofted passes and crosses, one-touch play, attacking runs in behind, and offside.
- Player attributes drive everything: pace, dribbling, passing, shooting, defending and physical strength all change how a player moves and plays.
- Timed standing tackles and slide tackles, shoulder-to-shoulder duels, interceptions, headers, diving goalkeepers, fouls, cards, free kicks with walls, corners and penalties.
- Extra time and penalty shootouts played live in cup ties.
- Players tire during the match; make up to three live substitutions from the pause menu.
- Synthesized sound effects. Keyboard and controller support.

**In the office**
- 266 clubs in 13 professional leagues across five countries, plus non-league football below them, with promotion and relegation (including play-offs) under each country's own rules.
- National cups, a league cup and super cups, and three European competitions with a 36-team league phase, two-legged knockout ties and country coefficients.
- Club records, all-time top-10 lists, a trophy cabinet, your club's alumni, and a watchlist to follow any player's career.
- A coach who scouts every opponent and picks the team on form, matchups and his own style, rotates for cup ties, and explains why. First choices play most games; close rivals share them.
- Managers with four attributes (tactics, motivation, leadership, player development), a style that can suit or clash with each club's philosophy, hidden chemistry and a dressing room that can turn. Highly rated managers can still fail, and AI boards sack managers mid-season.
- Form, fatigue, morale, injuries, suspensions and substitutes, so squad depth matters over a season.
- Transfer market with two-stage negotiation (fee with the club, wages and contract length with the player) and a player-interest system.
- Board-set budgets that depend on results; half of any money left over carries into next season and part of it raises the wage budget. Contracts, release pay-offs and wage budgets.
- A market where the world's best players always find a club, and free agents who ask too much lower their demands until someone signs them. Bigger clubs bid for your stars without being asked.
- XP-based player progression (good young players gain about 5–7 OVR a season), ageing, retirement and academy graduates.
- League tables, stat leaders, fixtures, end-of-season awards, trophy cabinets and career histories for every player and manager.

## Version history

| Version | Focus |
|---|---|
| **v2.1** | Balance update: slower youth development, team quality counts in played matches, manager attributes and failures, first choices play more, money carries over, top players and free agents always find clubs, a sharper text font |
| **v2.0** | Pixel-art redesign; football pyramid with promotion/relegation and play-offs; domestic and European cups; club records, alumni and watchlist; reworked match with assisted passing, through balls, offside, keeper dives, extra time, shootouts, replays, sound and controller support |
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

| Action | Keyboard | Controller |
|---|---|---|
| Move | WASD / arrow keys | Left stick / D-pad |
| Sprint | Shift | RB / RT |
| Pass (with the ball) / switch player (without) | J or Z | A |
| Through ball | L or C | X |
| Lofted pass / cross | I or V | Y |
| Shoot (hold for power, up/down to aim) / tackle | K, X or Space | B |
| Dive (your keeper, facing a penalty) | hold up / down | left stick |
| Pause and substitutions | Esc | Start |
| Sound on/off, hide the controls card | M, H | |

Press a pass or shot button while a pass is on its way to you to play it first time. Assisted passing can be turned off in Settings for fully manual aim.

## Project structure

```
src/
  data/        leagues, non-league and European guest clubs, name pools (edit these to rename anything)
  game/        game logic: world generation, calendar, competitions, coach AI, season and match sim, transfers, saves
  match/       the playable match (Phaser scene)
  ui/          management screens and pixel-art building blocks (kits, icons, bars)
  main.ts      app flow, modals and actions
  style.css    pixel-art UI styling
vite.config.ts dev-server plugin that stores saves in saves/
```

## Publishing a playable version

`npm run build` produces a static site in `dist/` with relative asset paths, so it can be hosted on GitHub Pages, Netlify or itch.io. On static hosting the game saves in the browser (see above).

## Roadmap

Ideas for later versions: training sessions, youth academy management, scouting, international football, and more game modes.

## Disclaimer

Pocket Pitch is a personal project. All clubs, players and managers are fictional and any resemblance to real teams or people is coincidental.
