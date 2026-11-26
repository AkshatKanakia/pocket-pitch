# Changelog

All notable changes to **Pocket Pitch**, grouped by version. Newest first.

## v1.2 — Squad depth & saves that stick

Feedback: progress was lost between sessions, and when simulating a season the same eleven players started every game.

### Saving
- **Saves are written to disk.** While the game runs through `npm run dev` / `npm run preview`, a small endpoint in the Vite server stores each career as JSON in the project's `saves/` folder (git-ignored), so progress survives closing the browser or clearing site data. A browser copy (IndexedDB) is kept as a backup.
- **Export / import:** download a career as a `.json` file from Settings and load it into any empty slot from the title screen — this also keeps progress safe on static hosting such as GitHub Pages, where there is no server.
- Save files are migrated automatically from older versions.

### Smarter coach
- Before every match the coach scouts the opponent and picks the team: their attack against our defence, our attack against theirs, the pace of their forwards and how physical they are.
- He can switch formation — a more defensive shape against a dangerous attack, a more attacking one against a weak defence — and better-rated managers adapt more readily. Formation shape now affects the simulated result.
- Player choice weighs **form** (average rating over the last five games) as well as overall rating, matchups (quick defenders against fast forwards, strong players against physical sides) and the manager's own style (possession sides favour good passers at the back; counter-attacking sides favour pace up front).
- The coach explains his choices on the Home and Lineup screens ("Switches to a 5-3-2…", "X starts ahead of Y: in better form…") and lists who is missing.
- **Coach selection toggle:** let the coach pick before every match (default) — any change you make applies to the next match only — or turn it off to keep your own lineup.

### Squad rotation
- **Form:** every player tracks his last five ratings; in-form players play slightly above their rating in simulated matches and are more likely to be picked.
- **Injuries:** players can be injured in matches or training — minor knocks (days), moderate injuries (weeks) or serious ones (months). Older and less physical players get hurt more often. Clubs average around a dozen injuries a season.
- **Suspensions:** five yellow cards earn a one-match ban; a red card earns one to three matches (one for a second yellow). Cards from matches you play count too.
- **Substitutes:** simulated matches use up to three substitutes (injured players first), so bench players get appearances, ratings and XP.
- Injured and suspended players are marked across the squad, lineup and profile screens and are left out of the lineup automatically.

### Fixes
- Generated squads no longer contain two players with the same name.

## v1.1 — Realism pass

Feedback from the first playtest: tackling felt automatic, stats didn't feel different, set pieces were crowded, players never improved and the transfer market was too easy.

### Match engine
- **Out of bounds fixed:** a player who dribbles over a line now concedes a throw-in, corner, goal kick or goal. AI carriers cross or pass instead of running out.
- **Attributes you can feel:** Pace sets top speed and acceleration; Dribbling keeps the ball closer and protects it; Passing sets accuracy, weight and pace of passes; Shooting sets accuracy and power; Defending wins tackles and interceptions; Physical wins headers and shoulder-to-shoulder duels.
- **Visible tackling:** defenders jockey, then lunge (with an animation you can dodge). Success depends on defending vs dribbling, strength and angle; tackles from behind risk a foul.
- **Physicality:** players can't overlap — stronger players push weaker ones aside, can shoulder-barge them off the ball and knock them down.
- **Interceptions:** passes are checked along their whole path each frame, and defenders need a short reaction time (shorter for better defenders), so lanes can be cut out realistically.
- **Aerial game:** crosses and corners arrive at head height; headers are decided by Physical. Unchallenged receivers chest down long balls.
- **Set pieces:** a dashed 9.15 m circle keeps opponents back until the ball is played; free kicks within range get a defensive wall.
- **Feedback:** popups (TACKLE!, TOO STRONG, INTERCEPTED, WON IN THE AIR…), a stats panel at pause and full time, and the controlled player's attributes on the HUD.

### Management
- **Tougher finances:** budgets scale with reputation (≈ €62M at the top, €2.5M at the bottom). The board sets each season's budget from your finish versus its expectation, only 25% of unspent money carries over, and only 60% of sale fees can be reinvested. Wage budgets leave little headroom.
- **Contracts:** every player has a contract end date. Releasing a player costs half his remaining wages; expiring contracts can be renewed in their last two seasons or the player leaves for free. Sacking a manager costs compensation.
- **Negotiation:** two-stage transfers — agree a fee with the selling club (they counter or walk away), then agree wages and contract length with the player.
- **Player interest:** every player rates your club on prestige, squad quality, playing time, city, history and league. Less interest means higher wage demands; below 25 he won't talk to you. Bids for your players can be countered.
- **Player progression:** players earn XP from good match ratings and gain +1 OVR per 100 XP — fastest when young and far from their potential. Youngsters who don't play stall and lose potential.
- **Generated players** now have position-based attribute profiles and roles (Target Man, Ball-Playing CB, Inside Forward…).
- Academy graduates keep squads at 18+ players; season review includes the board's verdict.

## v1.0 — First playable version

The original scope: a playable arcade football match plus a club-management career.

- **Playable 11v11 match** built in Phaser: scrolling pixel-art pitch with radar, pass/shoot/sprint/tackle controls, throw-ins, corners, goal kicks, fouls, free kicks, penalties and cards.
- **Five fictional European top divisions** (England, Spain, Germany, Italy, France) — 96 clubs with generated crests, 24-man squads and managers. All data lives in editable files.
- **Players and managers:** profiles with attributes, career history and trophies; managers have a formation, play style and rating that affect the team.
- **Transfer market:** search players and managers, sign free agents, bid for players, sell or release your own.
- **Lineups:** the manager auto-picks the XI; the user can swap players or change formation on a pitch view.
- **Season flow:** play, sim or sim-to-date; league tables, stats leaders, fixtures and results for every league.
- **End of season:** champions, Golden Boot, Playmaker, Player of the Season, Golden Glove, Young Player and Team of the Season; players age, develop and retire.
- **Saves:** three career slots with autosave.
