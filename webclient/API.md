# API of the web client

JSON over HTTP, relative to the page: the game server has it at `/web/api/`, `serve.py` (read only) at `/api/`.
The types are in `src/game/types.ts` and `src/net/types.ts`, this file says what they mean. All times are seconds since 1970, server clock.

The client only says what the player wants. The server checks it, calculates prices, times and rewards, and answers with what changed.

## GET players

`{"players": [{"id", "name", "level"}]}`, the newest save first.

## POST open

`{"player": "<id>", "town": 0}` (empty: the newest save, also for `catalog`; see Towns) → `{"session": "<token>", "village": VillageData}`

Whoever opens a village last controls it. From then on commands with an older token get `takenOver`. The Flash client
takes over as well: every request to `command.php` or `get_player_info.php` for that player makes the token invalid.

404 `{"error": "noVillage"}`: there is no such save.

`own` of an item: whether the player can give it orders. Monsters, neutral buildings and buildings that are training units are false.

## POST command

`{"player", "session", "number", "command": Command}` → 200 and a `CommandResult`, also if the command was refused (`ok: false`).
400: not a valid request, 403: from another website, 415: not JSON. 503: could not be saved, nothing was done. 
`number` is 1 for the first command after `open` and then goes up by 1, also after a refusal but not after a 400. The server
does every number only once: the same one again gets the same answer again, because a browser may repeat a request on its own.

A refused command changes nothing, not even a part of it. A successful one is on the disk before the answer is sent.

| Command | Checks | Effect |
|---|---|---|
| `move` | every item exists; buildings: on own land and free; units: not inside a building | position and orientation |
| `collect` | `ready` is reached; farms need wood | resources, xp, new `ready`. Activators and treasures of a quest on the map: see below |
| `build` | in the shop, level, limit, price, own land, free (idle units block as well) | pays, adds the building, xp |
| `sell` | exists and may be sold | removes it, 5% of the price unless it was paid with cash |
| `enter` | the units and the target exist, a free place; workers for work | units are inside. Trees, stones, gold: `ready` is set, `collect` brings the resource and the workers come out |
| `leave` | is inside, free place next to the building | the unit is on the map again |
| `hours` | one of `activity.hours`, workers inside, not working already | works until `ready` |
| `hire` | needs helpers, price | the last one finishes the building |
| `train` | price, population, limit | at the end of the queue |
| `cancelTraining` | something in the queue | gives back what was paid |
| `speedUp`, `finishTraining` | price / `training.ready` is reached | the unit stands next to the building, xp |
| `upgrade` | level, price of the difference | the next building at the same place, keeps orientation and units inside, xp |
| `buyLand` | is offered, price | |
| `store`, `placeStored`, `sellStored` | like `sell`, `build` (without price and level), `sell` | |
| `takeUnit` | is in the unit storage, population | the unit is on the map |
| `trade` | market, price | prices change with every trade |
| `enlargeStorage` | price, largest size | one more place in the building for units |
| `capture` | `animal`, the unit is next to it | the animal is `own` |
| `fight` | every item exists; `killed`: is an enemy, `lost`: is own, a unit | see below. An item that does not exist is skipped, not refused |
| `buyCash {amount}` | one of `CASH_AMOUNTS` | that much cash, for nothing |
| `claimDaily` | `daily.ready` | rewards in `got` |
| `buyTown {resource}` | `towns.offer`, its level and price | the second town, `towns.list` has it then |
| `buyMana` | `resource`: gold or cash | `spellbook.manaAmount` more in `status.magic.mana` |
| `learnSpell` | `id`, `resource` | With gold only from the level of the spell on, with cash always. Brings the mana for the first use |
| `castSpell` | `id` | Takes the mana and counts the use, `status.magic.learned`. What the spell does is calculated by the client |
| `startIsland`, `leaveIsland` | see Islands | |
| `visit`, `assist`, `answerHelper` | see Neighbors | |
| `spy`, `raid`, `endRaid` | see Attacks on other villages | |
| `skipGoal` | an active goal, price | the goal is finished |
| `did` | an active goal with this `watch` | counts for it, otherwise nothing happens |
| `buyPack`, `buyOffer` | price, level, how many are left | units go to the storage, `got` says what was in it |
| `mix` | two units inside, level | free. `training` runs with `kind` null; the two stay inside and come out together with the new one, like in Flash. `activity.result` is what will come out, the client only shows its shadow |
| `powerUp` | two units inside, price `activity.mix` | a better `result`; lost when one of the two is taken out |
| `buyCollected` | `collection`, `kind`: a unit the player never had, for cash | it is in the storage |
| `claimCollection` | `id`, all units of it were owned once | `got`: 1 cash |
| `nest` | see `Nest` | `take`: the unit goes to the storage, the next one can be looked after |

A change of the level belongs to the answer of the command that brought the xp (`levels`), with the reward.

Items have no number in a save, they are named by kind and position. Two identical units on the same tile are interchangeable.

Goals are counted by the server for every command. Finished ones are in `goals` of the answer with their reward already paid,
`status.goals` has the next ones. Chance is always decided by the server.

When a village is opened, trees, stones, gold, animals and enemies come back like in the Flash client.

## GET catalog?player=<id>&town=<number>

`{"entries": CatalogEntry[], "limitedDays", "packs", "offers", "kinds"}`: buildings and decorations that can be bought with `build`, in the order of the shop
(locked ones at the end, by level). `kinds` has everything that the rest only names by number.

An entry also says where it is in the shop of the original and what the bubble there tells (`api/shelves.py`): `shelf` (tab), `group` (button under the tabs),
`isNew`, `xp` for building it, and `info` = `{"text", "facts": [{"fact", "value"}], "trains": {"kind", "facts"} | null, "note"}`. `limitedDays` is for the group `limited`.

`atlas/figure_<image>.webp` is the whole unit, walking on its place, for all that buildings train (`convert/figures.py`).

## GET pictures/<name>

Picture of a goal, a person, a pack or a daily reward. Only names that are in the data of the game.

## GET thumbs/<image>.jpg

Small picture of a kind for the user interface. 404 if there is none.

## Rules worth knowing

- Land for gold needs 1, 3, 5... neighbours like in the Flash client (cash does not). Without them the price in gold is left out.
- A training queue holds 5 units.
- A harvest lives only in the memory of the session. In the save the workers stand next to the tree, Flash would lose them inside.
- `activity` is null for enemies and neutral buildings. A building that trains is not `own`, but has an `activity` and takes the commands of training.
- `kinds` also has what a kind trains and what it can be upgraded to.

- `own` of an animal depends on where it stands: on own land it belongs to the player. `capture` moves it there at once: next to the nearest building with `home` for it, or the town hall. The client lets it walk, and then sends `enter`.
- In a stable a footman or archer takes a horse and becomes a rider.
- A nursery brings no resource: `ready` is null, the young animal comes out by itself with the next command or `open`.
- At most 8 packs at once, more is refused with `limit`.
- `skipGoal` is always refused: the game does not sell goals (`CAN_PAY_FOR_GOALS`).
- The progress of goals is in `webGoals` of the save, Flash never sees it and keeps its own in memory. Every town has its own goals: those of the
  second one are in `webTownGoals`, also the finished ones. Flash only knows the list of the first town and shows it in both.
- The numbers in `accepts` are not in `kinds`, the lists can be long.

## Fights

The rules are in [FIGHTS.md](FIGHTS.md). The client calculates them, the server only does what comes out of it:

- `fight`: for every killed unit 5 gold and `collect_xp`, buildings of enemies only disappear. A lost unit is removed and goes to the
  graveyard like with `cmd_sell` and the reason KILL. Life is not saved, like in the Flash client. The answer never has `notFound`,
  because the client can not take back a fight: what the server does not know (any more) is ignored.
- `enemy` of an item: not `own`, and not neutral (race `n`). `Kind.projectile`, `fights` and so on come from `api/fights.py`.
- `Kind.summons`: kinds that a unit can call in a fight, they are in `kinds` too. They are never sent: units that were called are not saved.
- `did` also takes `repair`, `heal` (healing spring) and `scorpion` (a tower was destroyed by a scorpion).

## Quests on the map

`api/quests.py`. The state is where the Flash client has it: `idCurrentTreasure`, `timestampLastTreasure` and `currentQuestVars` of the
town, and its things are normal items. The Flash client never begins a quest by itself in this version and removes everything on the
border when it loads a village. So `open` puts back what is not done yet; dead bosses stay dead. Only 7 and 13 have no variables and begin again.

- `open` puts a quest on the map if the last one is over for 4 hours. 9 and 11 are left out at once.
- 0-6, 8, 10 and 12 are a single camp of enemies somewhere on the border: `camp` in the variables is its corner, `prisoner` the place of the one to free.
  It is `ready` when no enemy is left on the whole map. This Flash client has their data, but does not begin them any more.
- A town of trolls only has 1, 2, 5, 10, 12, 13 and 14, against humans and with other rewards.
- `status.quest.bosses`, `waves`, `says` and `damaged` tell the client what is special, the rules are in FIGHTS.md. `fight` ignores a boss whose
  guards are still alive.
- `status.quest` is null as long as there was none. Afterwards it is the last one, with `next`, which can be in the past.
- An activator is `ready` (0) as soon as no enemy is within 7 tiles of it, a treasure when all activators are done and the boss is dead.
  Before that `ready` is null. `collect` removes it (with the decorations around it); after the last activator the boss comes.
- `collect` of the treasure finishes the quest: `got` has gold, xp and units, `status.quest.next` says when the next one comes.
- A `fight` can make an activator or treasure `ready`: it is in `changes` then.

## Islands

`GET /web/api/islands?player=` is the map of the world: all islands with stars and locks, the units that can go, and `playable` for those of which
`api/islands.py` has the rules (`PLAYABLE` in `api/island_data.py`, which `webclient/convert/islands.py` reads from the Flash client).

- `startIsland {island, difficulty, army: [{kind, count}]}` goes to `POST command` with the next number like any command, but its answer is
  `{"ok": true, "time", "village"}`: a village as from `open`, with the island, the army and `status.island`. `notAllowed`: locked, not enough stars, or not a `team` as the island wants it.
- The battle is only in the memory of the session. Nothing of it is in the save, until `status.island.result` is there: then gold, xp, honor and stars
  are added (pieces in `drops` at once) and the dead that do not recover (40 %) are gone from the village. The server calculates all of it, the client only says who died.
- `status.island.goal` says what `enemies` counts: `enemies`, `halls`, `keys`, `gems`, `braziers`, or `boss` (nothing is shown). `bosses` and `waves` are like those of `status.quest`.
  `result.prizes: [{kind, count}]` are in the storage. An `added` change can have `after`: seconds until it is seen. `look` of an item: which picture, if not the first.
- On an island there are only `fight` (the last enemy, or the town hall if `goal` is `halls`, wins the battle if there is no treasure), `collect` (the treasure, wins the battle) and `leaveIsland` (retreat), and the three commands for magic, which are saved at once. Everything else is `notAllowed`.
  Items are named by the place where they were at the beginning, `move` does not exist there.
- The battle is lost when the whole army is dead. If the village is opened again, or the Flash client takes over, it counts as a retreat.
  If the server itself stops, the battle never happened.
- After `result` the client opens the village again.

## Neighbors (`api/neighbors.py`, `api/visits.py`, `src/ui/neighbors.ts`)

`GET neighbors?player=<id>&town=<number>` → `{"neighbors": [{"id", "name", "level", "xp", "picture", "assist"}]}`: every other save on this server, the
villages in `friend/`, and Arthur as the last one. His level is 1.2 times the one of the player, and which of his three villages it is depends on it.

`visit {neighbor}` is answered like `startIsland`, with a `VillageData` that is `readOnly` and has `status.visit`. It is made from a copy:
nothing of the neighbor changes, not even trees grow. Resources and level are those of the neighbor, `player` stays the player. Until `open` only
`assist {item}` is possible, for one of `visit.buildings`: 10 gold and 3 xp for the player (`got`), every building once, five for one neighbor, and one
honor point for the fifth. 24 hours after the last one the same neighbor can be helped again. The number of assists that are left is lost with `open`.

If the neighbor is a save of this server, it gets a list of the buildings (`receivedAssists`, the same as from Flash). `status.helpers` shows them,
`answerHelper {id, accept}` takes them away. Accepted, every building that is still there gives a quarter of what it makes and 10 xp.
In Flash a donkey cart waits in the village for that, here a window opens.

## Sandboxes (`api/sandbox.py`, `src/ui/sandbox.ts`)

Villages to try things out, the original has nothing like it. They are saves in `sandbox/`, so the Flash client does not list them and they are nobody's
neighbors. `players` lists them with `sandbox: true`, `status.sandbox` says it for an open one.

`POST create {"name", "from", "sandbox", "level"}` → `{"ok": true, "player"}` or `{"ok": false, "reason": "name"}`. `from`: a village to copy (without enemies
and quests) or null for an empty one. With `sandbox: false` a sandbox becomes a new normal save: map, units, storage and level stay, goals, resources and
honor are those of a new village. No other save is ever changed.

In a sandbox every price is 0 and no level is needed; the resources are filled up after every command. `build` also takes units, `sell` removes units and
trees, nobody has to help with a building, and up to 175 people can live there without houses. There are no goals, xp, daily bonus, packs, islands and
visits, and an attack from there is only practice. `setLevel {level}` is only possible there. The limits for the number of buildings are the normal ones.

## Attacks on other villages (`api/pvp.py`, `src/game/raid.ts`, `src/ui/raids.ts`)

Rivals are the other saves of this server, sandboxes and the villages that come with the game. Only the first village of a rival can be attacked, if it has a town hall.

- `GET rivals?player=<id>&town=<number>`: `rivals` (`type`: `save`, `sandbox` or `preset`; `shield`: until when it can not be attacked), `cost` of a search in gold,
  the `level` that is needed (8), the own `shield`, the `army` (everybody goes) and the last `attacks` on this village.
- `spy {rival}` is answered like `startIsland`, with a `VillageData` that is `readOnly` and has `status.spy`. With an id it is free (the original has no list), with `""` it is a
  search for somebody of about the same level and costs gold. After it only `spy` and `raid` are possible until `open`. `notReady`: the rival has a shield.
- `raid` attacks that village, again answered like `startIsland`: `status.island` has the `goal` `raid` and `island.raid`: `seconds`, `total` and the part of it in every building
  (`loot`). 75 % are in the buildings that make a resource (markets and the coliseum: gold), 25 % in the town halls, by life; all of it there if nothing makes the resource.
  An attack ends the own shield.
- `fight` as on an island. When every building with loot is destroyed the battle is won. `endRaid {hurt: [{kind, x, y, percent}]}` ends it otherwise: the time is over, nobody
  is left, or the player gives up; `percent` is the damage of buildings that still stand, which counts for the loot as well. `open` during the battle ends it without `hurt`.
- The end: `result.stolen: {resources, percent, practice}`, xp for the killed, 15 honor for a victory and 5 otherwise. Of the dead 95 % come back below level 10,
  75 % up to 15 and 50 % from 16 on.
- What the rival loses is only written for a `save`: the resources (no units, no buildings), an entry in its log and a shield for `shield_hours_after_attack_pvp` hours.
  Sandboxes and villages of the game always have the most for their level and lose nothing. An attack from a sandbox is practice: nobody gets or loses anything.

## Towns

A player can have two, humans and trolls (`api/towns.py`). `open` chooses one, all commands of the session are for it, and it is what `towns.current`
says. `catalog`, `collections` and `islands` get the number as `town`. A town that the player does not have is taken for the first one.
Level, resources, items, storage and trades belong to the town. Cash, goals, collections, nests and the progress on the islands belong to the player.

The server puts the map of the second town into every save (`version.fix_troll_empire`). It was bought if `privateState["maps"]` has two entries.
The Flash client has the same window (`PopupRaceSelector`), but its newer versions hide the button for it.

## Differences to the Flash client

- Orc buildings (`ORC_BUILDINGS` in `api/rules.py`) are for sale in both towns, all the time. The config calls them human, and in the Flash client they are
  in the shop of the humans when the rotation chooses the orcs.
- A lost attack on another village gives 5 honor, in the Flash client it can be more than for a victory.
- `Kind.collect` is for one worker and one hour. What was really gained is the difference of the resources.
- A farm without enough wood refuses with `notEnough`, the Flash client destroys the field.

## Collections

`GET /web/api/collections?player=` has the 128 collections of units (`PopupAllUnits`), what is missing and its price. Not part of `open`: the window
loads it again after every purchase. Own is what is in `boughtUnits`, in the storage or on the map.

## The Hell's Forge (`api/forge.py`, `src/ui/forge.ts`)

`status.forge` has the six materials and the prizes of `PopupIslandForge` (`null` on an island). Command `forge {do, id}`: `buy` and `skip` (cash) and `take` (the hammer, every 25 hours)
for a material, `prize` for a dragon, `all` buys the rest. `GET /web/api/islands` has the five islands 100000051 to 055 in `forge`, they need the one before.

- Copper: one for every new star of these islands, `result.found`. There is no gold and no xp. Fangs: of enemies in the village, at most one every 5 minutes. Iron: when a building
  with a choice of hours is collected. Both are more likely the more is missing (`generate`) and lie on the ground like a `piece` of the collection 24. Skulls and horns can only be bought, until there are attacks on players and friends.
- The island 1530 is an item of `open` that is in no save, near the corner of the map. The map of the islands has a button for the window as well.
- Different from Flash: it is always open, there it was an event of some days.

## The survival arenas (`api/survival.py`, `api/arenas.py`, `src/game/survival.ts`, `src/ui/survival.ts`)

A relic is protected as long as possible, for 5, 8, 12 and 15 minutes there is a unit. `status.survival` has what `PopupSurvival` shows (`null` on an island): `lives`
counts all of them, those whose time in `back` is not over yet are used. The way there is a button on the map of the islands. Only two of the five arenas exist, as in the Flash client.

- `startIsland` with the number of an arena, difficulty 1 and an empty `army`: the server takes the 30 strongest. `status.island` has `goal: "relic"` and `survival`:
  the relic, the doors and the waves. **The client makes the enemies**, the server never hears of them. Nobody of the army is lost, there is no gold, xp or honor.
- `survived {seconds}`: the relic is destroyed or the player has enough. More seconds than since the start do not count. `result.survived {seconds, best}`, the unit is in `prizes` and in the storage.
  With `leaveIsland`, or if the village is opened again, there is no prize.
- `buyLife`: one more, for cash.
- Waves: four, then a boss, five times, after that kamikazes from everywhere. While the boss lives there are only two more waves, from all sides. Enemies go to the relic and only
  fight others when they are attacked; a boss does not even do that, and it is slow.
- `TAKES_LIVES` in arenas.py is off while the islands are tested: a battle costs no life. With it, a life is back after 3 hours.

## Special buildings, darts, themes and names (`api/houses.py`, `api/house_orders.py`, `src/ui/houses.ts`, `friends.ts`, `dragons.ts`, `darts.ts`)

`status.houses` has an entry for every special building that the player has, by the name in `Kind.window` (type `Houses`): `graveyard`, `altar`, `fallen` (dead heroes), `time`, `themes`,
`recruits`, `wonder` (more population), `knights`, `allies`, `table`, `riders`, `taming`, `temple`, `sacrifice` (units that give a part of their price back). It is `{}` on an island. Command `house {do, id}`, see `HouseOrder` and `ORDERS`.

- Friends are villagers here, for the price of the original (`worker_cost`), so some buildings cost nothing.
- The platform game of the rider training (`SagaOTDC.swf`) is left out. A step is done like with the original button "Fast train".
- `status.darts`: the 25 balloons of this week, or `null`. The prizes are mixed with the seed of the save, as in Flash.
- `status.terrain`: the ground of the village, changed by the theme. `render/island.ts` draws it with piece 1 everywhere, as the original does.
- Command `rename {name}`: 1 to 30 characters, the name of the town where the player is (`towns.list[].name`).

Left out, because they need Facebook, a shop for real money or a server that is gone: first buy, super offer, viral and mobile gifts, tournaments, helping neighbours, news.

## Waiting times (`api/waits.py`)

`status.waits`: three islands (four with the building 366) can be started one after the other, then 6 hours after the last one; the islands of the Hell's Forge every 20 hours.
`null`: the player has turned them off with `setWaits {on}` (`webWaits` in the save), then there is also no limit for the arenas and the next quest of the map comes at once. Without a time left `startIsland` is refused with `notReady`.
