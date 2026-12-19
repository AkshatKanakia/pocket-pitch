# Changelog

All notable changes to **Pocket Pitch**, grouped by version. Newest first.

## v2.0 — The pixel-art football pyramid

The biggest update so far: a new look for the whole game, a full football pyramid with domestic and European cups, club history, and a reworked 11v11 match.

### New look
- The whole management side is redrawn as **pixel art**: a teal grid background, navy panels with chunky block shadows, pixel fonts (Press Start 2P for headings, Pixelify Sans for text) and block-style bar charts.
- Clubs are shown by **pixel kits** instead of crests, with eight shirt designs (stripes, hoops, halves, sash, centre stripe, chest band, contrast sleeves, plain) in club colours. The same designs appear on the players in matches.
- Pixel icons for trophies, cards, transfers, the watchlist and more.

### The match
- **Assisted passing** (on by default, can be turned off in Settings). A pass is now planned to meet the receiver: it leads him if he is running and is hit hard enough to arrive at a good pace. It is no longer a loose ball in roughly the right direction. Accuracy still comes from the passer's Passing attribute, and pressure from a nearby opponent makes it worse (more so for poor dribblers). A badly weighted or wayward pass can still be cut out.
- **Receiving:** the player you pass to runs to meet the ball by himself, so you no longer run away from your own pass. His **first touch** depends on Dribbling, the pace of the ball, pressure and whether the ball is bouncing, so a heavy touch can still give it away.
- **One-touch play:** press pass, through ball, lob or shoot while a pass is on its way and the receiver plays it first time.
- **Through balls** (L / C) into space ahead of a runner, timed so he arrives with the ball. **Lofted passes and crosses** (I / V) over the top or into the box.
- **Attacking runs:** forwards, wingers and full-backs time runs in behind, bending along the defensive line to stay onside until the ball is played. The AI plays through balls to them when the pass is on.
- **Offside:** anyone beyond the second-last defender when the ball is played (in the opponents' half and ahead of the ball) is caught if he plays it. Throw-ins, corners and goal kicks are exempt. A yellow marker under your passing target turns red when he is offside.
- **Goalkeepers dive** across goal for shots they can't reach on their feet. At penalties they have to guess, and if it's your keeper, you choose the side by holding up or down.
- **Extra time and penalty shootouts** are played live in cup ties that are level on aggregate (no away goals), with a kick-by-kick shootout tracker. The aggregate score is shown under the scoreboard.
- **Goal replays** of the last few seconds before every goal (skip with pass or shoot).
- **Sound:** synthesized kicks, whistles, crowd noise, roars and groans (no audio files). Toggle with M or in Settings.
- **Controller support:** keyboard and controller work at the same time (A pass, X through ball, Y lob, B shoot, RB sprint, Start pause).
- New pixel-art stadium: crowd in the clubs' colours, advertising boards, striped grass, penalty arcs, nets and corner flags. Players are pixel sprites with outlines, running animations, slides, falls and keeper dives.
- AI passing was retuned to choose shorter, safer passes and to avoid closely marked team-mates. In testing, AI teams complete about 70% of their passes (82–84% of short and medium ones), score about 2.5 goals a game and convert 76% of penalties.

### A full football pyramid
- **13 professional leagues** in the five countries (Albion: 4 divisions; Ibérica, Italy and France: 2; Germany: 3), with **266 clubs**, plus non-league pools below them.
- **Promotion and relegation** follow each country's real rules: automatic places, promotion play-offs (Albion's Championship, League One and League Two, Spain's Segunda, Italy's Serie Seconda and more) and relegation play-offs (Germany, Italy and France). League sizes stay fixed from season to season.
- League tables are coloured by zone (champions, promotion, play-offs, Europe, relegation), with the rules written underneath.
- Clubs relegated out of the pyramid drop into non-league; if it happens to you, you are offered jobs elsewhere.

### Cups and Europe
- Every country has its **national cup**, Albion also has a **League Cup**, and every country has a **super cup** between the champions and the cup winners. Lower-division and non-league clubs enter in the early rounds, so giant-killings happen.
- Three **European competitions** — the **Champions Cup**, **Continental Cup** and **Conference Cup** — with a 36-team **league phase**, a knockout play-off, two-legged ties and a one-off final, plus a European **Super Cup**. Places depend on league finish and cup wins. **Country coefficients** build up season by season. 85 made-up clubs from 27 other countries fill out the field.
- Ties are decided by aggregate score, then extra time and penalties where the real competition uses them.
- Prize money for cup runs; half of it goes into your transfer budget.
- The coach **rotates the squad** for less important cup ties and explains it.
- New **Cups** screen with every competition's rounds, ties, league-phase tables, top scorers and past finals. The Home screen shows your position in each competition.

### Club history, alumni and the watchlist
- **Club records:** all-time top-10 lists for appearances, goals, assists and clean sheets, record signing and record sale, biggest win and heaviest defeat, and a season-by-season table with a block chart of league finishes.
- **Trophy cabinet** for every club.
- **Alumni:** every player who has played for your club, with what he is doing now (his current club, or retired).
- **Watchlist:** follow any player (current, former, or a transfer target) and keep track of where he plays and how he is doing. Your academy graduates playing elsewhere are listed automatically.
- **Season review** after every season: how each of your competitions went, the board's verdict, awards, and the champions and cup winners across Europe.

### Under the hood
- The calendar spreads league, cup and European fixtures through the season without clashes or back-to-back matches, and squads tire across congested periods.
- Save files are smaller (rounded numbers, compact player histories), and older saves are upgraded automatically: existing careers move into the new pyramid with their history rebuilt.
- The transfer market can be filtered by country, division or "rest of Europe".

## v1.3 — Fatigue, morale & live substitutions

Completes the squad-management requests from the v1.2 feedback: player fatigue and morale, so a whole season needs a real squad rather than the same eleven.

### Fatigue
- Every player has **match fitness** (0–100%). Playing costs fitness according to minutes, position (wide players and midfielders run the most) and physical strength; age slows recovery. Fitness comes back a little each day, so a weekly match is sustainable for strong centre-backs and goalkeepers but not for every midfielder.
- Tired players play below their rating in simulated matches and are **more likely to get injured**. Injured players return short of match fitness.
- The coach **rests tired players** and says so ("X is tired (74% fitness) and gets a rest"). In a test season the coach made 35 rest decisions, 16 players made 10+ starts and 21 made 5+ appearances.
- Everyone starts the new season fresh after pre-season.

### Morale
- Every player has **morale**, shown as Superb / Good / Okay / Low / Unhappy.
- It rises with appearances, good ratings and wins, and falls when a player of his standing isn't picked (key players feel it most). It drifts back toward normal over time and settles halfway in pre-season.
- High morale gives a small boost in simulated matches; low morale a small penalty. Unhappy players are flagged in the news and ask for more money to sign a new contract.
- New signings arrive with high morale.

### Live substitutions
- In matches you play, **Esc → Substitutions** lets you make up to three changes, with an energy bar for every player on the pitch and on the bench.
- Players **tire during the match** and get slower as they do; substitutes come on fresh. The AI makes its own changes from around the hour mark.
- Substitutes get appearances, ratings, XP and fitness costs for the minutes they played, and cards and stats of substituted players still count.

### Screens
- Squad: fitness and morale columns. Lineup: fitness bars on the pitch and in the bench/reserve lists. Player profile: fitness and morale. Home: squad fitness and morale.
- Saves from older versions are upgraded automatically.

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
