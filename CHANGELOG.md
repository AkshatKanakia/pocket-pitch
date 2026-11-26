# Changelog

All notable changes to **Pocket Pitch**, grouped by version. Newest first.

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
