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

Items have no number in a save, they are named by kind and position. Two identical units on the same tile are interchangeable.

## GET catalog?player=<id>

`{"entries": CatalogEntry[]}`: buildings and decorations that can be bought with `build`, in the order of the shop.

## GET thumbs/<image>.jpg

Small picture of a kind for the user interface. 404 if there is none.

## Differences to the Flash client

- The level does not go up here, only xp. The Flash client does the level-up with its rewards at its next xp.
- Workers, the hours of mines and mills, and helpers for a building can only be set in the Flash client. Until then `ready` is null.
- `Kind.collect` is for one worker and one hour. What was really gained is the difference of the resources.
- A farm without enough wood refuses with `notEnough`, the Flash client destroys the field.
