# API of the web client

JSON over HTTP, relative to the page: the game server has it at `/web/api/`, `serve.py` (read only) at `/api/`.
The types are in `src/game/types.ts` and `src/net/types.ts`, this file says what they mean. All times are seconds since 1970, server clock.

The client only says what the player wants. The server checks it, calculates prices, times and rewards, and answers with what changed.

## GET players

`{"players": [{"id", "name", "level"}]}`, the newest save first.

## POST open

`{"player": "<id>"}` (empty: the newest save, also for `catalog`) → `{"session": "<token>", "village": VillageData}`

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
| `collect` | `ready` is reached; farms need wood | resources, xp, new `ready` |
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
| `claimDaily` | `daily.ready` | rewards in `got` |
| `skipGoal` | an active goal, price | the goal is finished |
| `did` | an active goal with this `watch` | counts for it, otherwise nothing happens |
| `buyPack`, `buyOffer` | price, level, how many are left | units go to the storage, `got` says what was in it |
| `mix` | two units inside, price, level | `training` runs with `kind` null; the two stay inside and come out together with the new one, like in Flash |
| `nest` | see `Nest` | `take`: the unit goes to the storage, the next one can be looked after |

A change of the level belongs to the answer of the command that brought the xp (`levels`), with the reward.

Items have no number in a save, they are named by kind and position. Two identical units on the same tile are interchangeable.

Goals are counted by the server for every command. Finished ones are in `goals` of the answer with their reward already paid,
`status.goals` has the next ones. Chance is always decided by the server.

When a village is opened, trees, stones, gold, animals and enemies come back like in the Flash client.

## GET catalog?player=<id>

`{"entries": CatalogEntry[], "packs", "offers", "kinds"}`: buildings and decorations that can be bought with `build`, in the order of the shop.

Also `packs`, `offers` and the `kinds` they name.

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
- The progress of goals is in `webGoals` of the save, Flash never sees it and keeps its own in memory.
- The numbers in `accepts` are not in `kinds`, the lists can be long.

## Differences to the Flash client

- `Kind.collect` is for one worker and one hour. What was really gained is the difference of the resources.
- A farm without enough wood refuses with `notEnough`, the Flash client destroys the field.
