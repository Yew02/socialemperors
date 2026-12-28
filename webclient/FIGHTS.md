# Rules of fights

From the Flash client (SocialEmpires1.4.07sec_fixed.swf), the names in brackets are its methods. This is what `src/game/fight.ts` does.
Flash runs with 30 ticks per second. Range and distance are in tiles, the interval between attacks is in ticks.

## Attack and damage

- Values of a kind: `attack`, `defense`, `life`, `attack_range`, `attack_interval`.
- `IsoEngine.distance`: the larger one of dx and dy, between the nearest tiles of the two footprints.
- A unit attacks if the distance is at most its range and it stands on a tile. With range 1 it has to stand still, units with range 2 and
  more stop as soon as the target is in range (`IsoUnit.updateAttack`). The first attack is up to 4 ticks later by chance (`iDelayAttack`),
  so that a group does not strike at the same moment.
- `calculateDamage`: a random number between -4 and +4 is added to the attack. 10%: critical, (attack + |random| + 1) * 1.5.
  Then minus the defense, rounded, at least 1.
- Siege units (function 81) do half the damage to units, and take 1.25 times the damage from units (both rounded up, before the above).
- Units with range 1 strike at once, others send a projectile that hits when it arrives. It misses if the target is more than
  100 pixels away from where it was aimed at (`endAttack`).
- Nobody attacks neutral things. Units inside a building can not be attacked.

## What the panel shows

`AbstractEpFightingElement.updateStats`: sword `attack`, hourglass `attack_interval` (ticks, 35 is 1.17 s; less is faster), crosshair
`attack_range` (tiles), shield with wings `velocity`. Fights use the same values. What is 0 is not shown.

## Who attacks whom (`IA`, condition "aggressive", also for the units of the player)

- Every 61 ticks (each unit at its own time) a unit without a target looks for one, not while it walks for the player
  (`STATE_FORCE_MOVE`). Range 10 (`AGGRO_RANGE`). The best one is taken (`getElementScore`): minus the square of the distance, units
  +150, town halls +100, buildings that produce something +75, others that attack +50. All other buildings are never attacked by
  themselves. Without an attack a thing counts as 10 further away (on the square).
- Who is attacked and has no target, or one that can not attack, attacks back. It also changes if the attacker is at most half as far
  away as its target (`IA.BeingAttacked`).
- Allies in a distance of 4 tiles come to help, if they have no target and do not walk for the player (`CallForHelp`).
- When the target is dead, the next one in range 10 is taken (`IA.TargetDead`).
- Animals and villagers (`CONDITION_SURVIVE`) do not look for targets. If they are attacked they run 5 tiles towards the middle of the
  map. Villagers only attack when the player tells them to.
- If more enemies attack than twice the number of own soldiers, all of them go back to where they came from (`amOverattacked`).
  The limit of 20 tiles in `IA.Update` is only for attacks on other players.
- Healers (`checkHealerBehaviour`): the weakest own unit in their range, not siege units. `recibirVida`: life + attack, no defense.
  The green number is the whole amount, also if less was missing (one difference: here damage at the same moment does not hide it).

## Special attacks of the player (`IsoSpecialUnit`, `LimitDelegate`)

Ten units are written by hand in `src/game/skills.ts`. The others are in `src/game/original/skills.json`, as steps that
`src/game/recipes.ts` carries out. `convert/skills.py` makes that file from the ActionScript: it runs the methods with symbols instead of a
fight and refuses what it does not know. `convert/by_hand.json` has about 230 skills that were read by a person or an agent instead. In those the
targets are sometimes only similar: cones are circles, some random places are fixed, who is swallowed just dies, and minor bonuses are missing.
Nobody has compared them with the running Flash game. `conditions.ts` has what happens to those who are hit, `battle.ts` what both need from the fights.

- Some units have four skills in the panel. Only a click starts them, enemies never use theirs. All four wait together: 24 s, Manticora 25 s.
  The unit says the name in black, or in red why it is not possible: not ready, no target (a unit in its range), too many minions.
- During most of them the unit stands still and does not attack; it can walk during the whirlwinds of 2094 and 2016.
- LIMIT: is filled with the damage the unit does, 2000 is full, at most one hit in 30 ticks counts, and none during the attack itself. It does
  not wait for the four others. The button is the fifth entry of `arAttacks`: for dragons only the kind with a rider has it, although
  the delegate is the same.
- Minions land around the unit or come out of an egg 4 to 8 tiles ahead. The server never hears of them, they are gone after a reload.
- "Shared" damage is divided by the number of those who are hit. All damage goes through `calculateDamage`.

| Unit | Skills |
|---|---|
| 2094 Elemental Light Colossus | Mega Slash: heals itself by 500. Ultra Fireball: everybody near a line of 13 tiles ahead, push 7, then frozen for 5 s. Hyper Whirlwind: 12 s, up to 10 within 5 tiles, half damage, push 6. God Minions: 3 of 2092, at most 6. LIMIT: up to 15 within 8 tiles, 1.5 times the damage, push 12 |
| 2016 Electric Dynasty Dragon | Blue Rays: 6 s, a quarter of the damage each. Deadly Rain: kills a unit with up to 350 life, others lose 350. Whirlwind: 8 s, up to 10 within 3 tiles, half damage, electrified for 5 s. Spawn Draggies: at most 3 |
| 786 Manticora | Tail: half damage and poison (a third, 6 times every 3 s, goes over to neighbours). Shout: half damage, stuns. Earthquake: half damage, push 2. Energy balls: 10 s |
| 2370 Dark Horror Ancient Dragon | Calls 10 of 2371, 3 of 2372, 2 of 2373, 1 of 2374, never more than that |
| 2256 Diamonds Savage Dragon | Diamond Block: up to 10 in range, shared, push 5. Crystal Rain. Boomerang: 8 times, up to 20 within 10 tiles, 1.6 shared, push 3. Draggy: at most 3 |
| 2018, 2258, 2346, 2375 | The four dragons with a rider: the same skills and a LIMIT. 2018: 50 red beams, one every 0.1 s, 0.2 times the damage, each at one of the 20 nearest in range by chance. 2258: 50 green beams that heal own units, 0.6 times the attack. 2346 and 2375: up to 20 within 8 tiles, 2 times the damage, push 8 |
| 2344 Wolf Ancient Dragon | Berserk Seal: friends in range do 1.5 times the damage for 12 s. X Scratch: 5 times, shared, push 4. Lunatic Explosion: 4 times the damage, shared, push 4. Draggy: at most 3 |

### What happens to units

- Pushed (`pushInAir`): flies away from the attacker for 1 s, 150 px high, to the nearest free tile. Not bosses, and not who is helpless already.
- Stunned: flies up and lies on the ground, only small units (population below 4, sometimes 6 or 8). Frozen, electrified: can do nothing.
- Poisoned, burning: lose life again and again.

## Special attacks without an order (`updateAttack`, `animationSpecialUnits`, delegates)

`src/game/specials.ts`, also for enemies. While a unit attacks, a counter runs; after some ticks of normal attacks a special one lasts for
some ticks, and the function of the unit takes the place of the normal attack. Here the counter stops while the unit walks.

533, 629, 632, 645, 674 whirlwind; 603, 643, 644, 673, 648, 677 wave that stuns; 534, 618, 647, 676 fire ahead; 608-610 only another animation;
649, 671 Furious Dragon; 652, 691 Merlin; 662 Winged Knight; 722 T-Rex; 727 Water Wizard with the whirlpool 728; 771 Antimatter Wizard; 824 Dragon
Rider III; 856 Green Phoenix.

From the quests, each with its kind for the player:

- 675, 646: every 100 ticks for 60. Each attack is 10 burning arrows on different tiles up to 2 away from the target; who stands there is hit.
- 690, 683 Earth Wizard: every 140 for 100, once each time. A crack in the ground (at most twice in its life) that kills units with less
  than 500 life within 3 tiles, no bosses, and always those of the enemy side, also if an enemy makes it. Then 10 boulders.
- 668, 653 Giant Viper: every 360. It eats 5 times, every 0.9 s, the nearest one within 10 tiles, if that is a unit with at most 350 life
  and no boss. No normal attacks for 5.4 s.
- 670, 612 every 210 for 30, 557 for 70: two half transparent copies for 20 s. Copies do not make copies.
- 665, 641 Golden Golem: every 300 for 40, three in turn (`GolemBigDelegate`, `multip` 2). It shakes the ground: 100 damage and push 4 within
  4 tiles, not those in a straight line with it. Stones: half of the 12 x 12 tiles in front of it, 100 damage each. Nine of 537.
- 537 Stone Golem: every 140 for 35, up to four enemies diagonally next to it, push 2.

The waiting time is in real seconds and the same for all four (`tTimer = new Timer(1000)`, `iTimer`, one `state` for the unit). It starts
with the attack, not at its end. 2094 waits half as long while 2350 and 2093 are on the map (`initCombo`, `reduceCooldown`).

### Teleporting

`IsoSpecialUnit.setMove`, `enableTeleport`: the dynasty dragons 2013, 2015, 2016, 2018, 2069, 2071 and the rainbow dragons 2037, 2038 do not
walk when the player sends them somewhere, one click is enough. Animation 6, 0.25 s, then they are at the target, animation 7. Any distance,
also over walls. After that they glow red for 3 s. Who is sent somewhere meanwhile walks and says "Teleport not ready yet", once. An order to
attack is the same, if the target is not in range. They never teleport by themselves.

### Read by a program

`convert/autos.py` runs `onAttack` of a delegate 72 times for every distance to the target, sees which attacks are special ones and after how
many it begins again, and writes the steps (the same as for the skills) into `src/game/original/autos.json`; `src/game/autos.ts` carries them
out, for enemies too. What it does not understand (random numbers, beams, swallowing) was read by hand: `convert/autos_by_hand.json`.
Tests use every one of them once, only some were looked at in the browser. In those written by hand the following is only similar:

- Not there: what changes 735, 791, 879, 2007, 2145, 801, 2055, 2128, 754 for a while. 742, 807: a fixed order instead of a random one.
  702 and others: areas in front are circles.
- 755: its three large attacks come again after 12 attacks, not only once. 717, 741: grabbing or healing by chance, not in turn.
- 731: a frog for 5 s is held. 749: stone for 3 s. 2126 pushes along 5 tiles but stays where it is.

`src/game/powers.ts` has what lasts for a while: larger (giants), no or half the damage (660, 873), stronger (2344, 2346, and faster around 555 and
711), weaker (2369), invisible (2067: enemies do not attack it). 2087 lures ten enemies, until something else happens. 853, 855, 2140, 2142
fly twice their range ahead, if there is room. The shield of 2101 is only a picture in Flash, here only the animation.

### Other sides, other units, eggs

- `turn`: a unit fights for the other side, for some seconds or until it dies. The server never hears of it: after a reload it is an enemy
  again, or back with the player. Who dies while it is turned counts for its real side. 569 (Cleric Monk, four times), the Conversion Seal of 2302 and 2304.
- `become`: another kind at the same place for some seconds, the part of the life stays the same. The Rainbow Dragon 2037 and 2038, 896 Absorbe Powers.
  896 keeps its own skills in the panel.
- `leaves`: 744, 775, 1254 and 1282 leave an egg instead of dying. After 5 s they come back with a quarter of their life, once.
- Flying (`powers.flies`): straight over everything. Only when the player sends them, not while they follow an enemy.
- 2151: Flash never lets the first skill happen as far as the code says; here it tramples those ahead. 2142: the LIMIT without a picture of its own.

### Not ported

- The Limit Wizard 883 (LIMIT twice as fast), `ElementsManager` (1.35 times
  the damage between some elements).
- Some effects are only similar: the wave on the ground, the explosion of the Green Phoenix (a yellow light in Flash).
- `BossIA` (subcat 84 and 85): bosses do not come to help others in Flash.
- The special attacks of the kinds in the next part.

### All 771 kinds of units, 27 December 2026

Read from the class (`IsoSpecialUnit`), the delegate and the numbers in `IsoUnit.checkUnitSpecial`. Not seen in the Flash game one by one.

| In Flash | Kinds | Here | Missing |
|---|---|---|---|
| Skills in the panel, only by a click of the player | 260, 118 of them with a LIMIT | all | 0 |
| Special attacks by themselves, or something that happens when they hit, move or die | 193 | 191 | 2 |
| Only normal attacks (or none); healers; another animation or projectile is not special | 318 | 318 | 0 |

32 kinds of the first row also do something by themselves (for example 684 is only in the second, its rider 833 in the first).
Without a click those of the first row fight with normal attacks, also in Flash. So enemies of these kinds are complete, except those 32.

By themselves on islands (`src/game/giants.ts`): 566, 567 and 657, see "Islands with a boss".
820 and 604 were in this list too, but have only normal attacks.

Only normal attacks, all here:

500-532, 535, 536, 539-544, 546-553, 558-565, 568, 570-574, 576-600, 602, 605-607, 611, 613, 614, 616, 619-622, 624, 626, 627, 633, 634,
636-639, 655, 657-659, 663, 664, 666, 667, 672, 678-682, 685, 688, 689, 692, 693, 696-698, 701, 703, 705, 710, 718-720, 725, 726, 729,
730, 733, 734, 743, 747, 750, 751, 756, 760, 761, 763, 767, 768, 774, 779, 783, 784, 790, 797, 800, 804, 808, 813, 814, 818, 819, 825,
848-850, 854, 857-859, 863, 865, 866, 868, 870, 874, 876, 878, 882, 885, 890, 892, 895, 898, 899, 2001, 2004-2006, 2014, 2017, 2024,
2025, 2027, 2028, 2032-2034, 2040, 2044, 2046, 2049, 2051, 2064, 2066, 2070, 2074, 2076, 2078, 2082, 2084, 2088, 2091, 2092, 2095-2097,
2100, 2103, 2115, 2118, 2119, 2122, 2124, 2130, 2133, 2136, 2141, 2146, 2149, 2158, 2159, 2161, 2163-2166, 2168, 2170, 2172, 2175, 2178,
2181, 2184, 2187, 2189, 2191, 2194, 2197, 2200, 2203, 2206, 2209, 2212, 2215, 2218, 2221, 2224, 2227, 2230, 2233, 2239, 2242, 2245,
2248, 2251, 2254, 2257, 2260, 2276, 2279, 2282, 2285, 2288, 2290, 2293, 2296, 2303, 2306, 2309-2312, 2316, 2319, 2322, 2325, 2328, 2331,
2334, 2337, 2340, 2342, 2343, 2345, 2348, 2352, 2355, 2358, 2361, 2364, 2367, 2371-2374, 2382, 50031; 608-610 with another animation

## Spells (`core/magic`, `MagicManager`)

- Numbers of all spells are in `src/game/spells.ts`. The second star comes after 25 uses, the third after 50.
- A click casts the spell around that tile, at once and everywhere. The caster is nobody on the map, so nobody fights back.
- The area is around the tile. In Flash it is up and left of it for some spells, but the picture is always around it.
- Fire Havoc: 30 balls in 3 seconds, every third one falls on an enemy. Ultimate Hail hits every thing only once, units with a tenth.
- Hell Abyss and Black Hole spare what has `Kind.spared`: bosses, town halls, treasures and their activators. So does Ultimate Hail.
- 2x Range: the unit also looks for enemies as far as it can shoot.
- Units that a spell calls stay until the village is loaded again, like others that are not known by the server.

## Buildings

- Towers (211), castles (231), town halls (135, not level I) and the dragon killer (1711) attack every `attack_interval` ticks.
  They look for the nearest enemy in range and give it up when it is further away than half the range (then they look again).
- The healing spring (137) heals the nearest wounded own unit in range.
- Fortress (469, `FortressDelegate`): attack 35, range 11, every 35 ticks. Up to 6 units with a range above 1 can go inside, no siege units.
  They stand on the towers. With every shot of the fortress each of them shoots one arrow with damage 1 (`DMG_ARROW`), whatever its own attack is,
  at an enemy of its own if there are enough. Enemies can only attack the building.
- A building of the player that loses all of its life sends out everybody who is inside (`popAll`), nobody can go in until it is repaired. It is
  the normal command for leaving, the save has the units in the list of the item as always.
- Ice Tower (384): the target can not move or attack for a while.
- Repair: a villager next to the building adds 25 life every 61 ticks (`updateRepair`), it costs nothing.
- Fire: from 67%, 34% and 0% of the life down, FireMC 1 to 4 (`updateFlamesGraphics`).
- An own building without life stays where it is (`kill`, outside of attacks of other players) and can be repaired.

## Death

- Enemy unit: 5 gold and `collect_xp` (`map_kill_item`), `cmd_kill`.
- Own unit: gone, some go to the graveyard (`checkPutToGraveyard`): not villagers, animals and heroes, those have their own list. `cmd_sell` with KILL.
- Enemy building: only gone, `cmd_kill`.
- Who dies falls once and lies there for 4 s. The animation has only one direction (`IsoUnit.updateDirection` plays the picture from its
  beginning). In the atlases it runs on from one direction to the next, so only direction 0 is used.
- Life is never in a save: after a reload everything has its full life.

## What enemies leave behind

`IsoFightingElement.kill`, `Token` and `CollectableManager.getLoot`; `api/drops.py`, `api/pieces.py`, `src/render/drops.ts`.

- Every enemy unit: 5 gold, `collect_xp` and perhaps a piece of a collection. Buildings that can fight: 5 gold and 2% of a quarter of their price
  in stone as xp, no piece. Other buildings leave nothing.
- They jump out for 1 s and stay until the mouse touches them, then fly to the numbers at the top (0.7 s). If 6 things lie there already, the next
  ones are picked up at once.
- Pieces: an enemy of the other race (and 548, 549) has an epic one with 0.5%, a rare one with 2%, an uncommon one with 1.5%. A boss of
  neither race always has one: 20% epic, otherwise rare. Trolls as players find none.
- Different here: the server gives everything when the enemy dies, only the numbers on the screen wait. So nothing is lost when the page is
  closed. Things appear when the server has answered, up to about a second after the death.
- Trees, stones and gold: an uncommon piece with 1.5%, a rare one with 2%, an epic one with 0.5%, for whom harvests them.
- Five different pieces are exchanged for a decoration or unit (`popupCollections`, `api/trophies.py`, `src/ui/pieces.ts`), it goes to the storage.
  Units only if the player has none. Each set can also be completed once with cash, one less for every piece that is there. Trolls have none.
- `privateState.collections` keeps them, like for the Flash client. Not here: pieces of the Treasure Mine (218), of chests and of attacks on
  other players, which all belong to islands or parts that are missing.

## Projectiles

`webclient/convert/projectiles.py` has the pictures. Speed in pixels per tick and height of the curve: arrows 30 / 0.3, axes 20 / 0.6,
rocks 18 / 0.6, cannon balls 40 / 0.5, boulders 30 / 1, magic 40 / 0.2 (`ProjectileDefinition`).

## Quests on the map

- `idCurrentTreasure` 0 to 29, 18 of them have content: 7 and 13 to 29. A new one comes 4 hours after the last (`TIMER_OGRES_VILLAGE`). Numbers 0-6 and
  8-12 have no content in this version, the next one with content comes instead.
  After 29 it begins again: humans 7, 13, 14 ... 29, 7 ..., trolls only 13 and 14.
- A quest puts activators, a treasure, decorations and enemies on border land. An activator can be collected when all enemies near it
  (7 tiles) are dead. After all of them the boss comes, if there is one, and then the treasure can be collected.
- Reward by level (`finalizeQuest`): up to 5: 250 gold 50 xp, 10: 350/60, 15: 450/70, 20: 550/80, 25: 650/90, 26: 750/100, above: 0 gold.

### Bosses

From `CQuest*`, `IsoFightingElement.recibirAtaque` and `Scene.moveTo`; `src/game/bosses.ts` does it, `status.quest` says which. A scene stops
the whole game: 1 s to get there, the thing disappears, the camera stays, 1 s back, 1 s for the black bars.

- 23, Furious Dragon: never less than 1 life. A hit that takes it below 10% makes it flee: it speaks, waits 2 s, fades for 1.5 s (camera stays
  3.5 s). For the quest and the rewards it is killed. The houses, fields and walls of this quest lose half of their life when the village is loaded.
- 24, Neptune: below 10% he fades for 1 s (camera stays 3.5 s) and counts as killed. One hit that takes all of his life just kills him.
- 24 and 25: when the last enemy of a wave is dead, its door fades for 1.5 s (camera stays 2 s in 24 and 3.5 s in 25).
- 25, Corrupted Ent: hits show their damage, but he loses nothing until the door is gone. The server ignores his death before that too.
- All others (13, 15, 17, 19, 21, 22, 27) simply die. Neptune 678, Balrog 682 and Ent 681 have no
  special attack in the Flash client, nor have the drillers 696 and 697: `IARockdriller` and `IASandDriller` are only for 566 and 567.
  The Evil Mummy 669 has the skills of the Mummy 615, but only a player can start them.

## Islands of trolls (`QuestBase`, `QuestIslaTrollsGeneric`)

- All units on the map are enemies, also the human ones, except the guests on the side of the player: 555 on 100000007, 556 on 100000008,
  554 on 100000012. Towers and other buildings are enemies too, but only the units have to be killed. Then the treasure can be collected, that wins.
- Difficulty n: every enemy unit is there n times. It needs n - 1 stars.
- Gold: `QUEST_GOLD_REWARD` of the island times the factor of the difficulty, less if the player had these stars already. Half of it for the
  enemies, half for the treasure. XP of the enemies, at most `MAX_XP_QUEST`.
- 60 % of the dead come back (`PERCENT_UNITS_RECOVERED_ISLE`, rounded up). Those without attack do not count as dead. Enemies leave nothing on the ground.
- The sea is blocked for everybody, also for units that fly.
- Different from Flash: the player chooses who goes, Flash takes everybody. There is no waiting time after a battle, as long as the islands are tested.
- An island that is not ported is not in the way of the next one.

## Other islands (`rules` in `api/island_data.py`)

There is no treasure to open: the battle is won at once, with the half of the gold that is for the treasure.

- Civilizations (`QuestIslaCivilizacion`): won when the town hall is gone. Everything but the scenery is an enemy, also trees and animals; animals are
  not multiplied. The Yeti of 100000021 is meant as a guest in the Flash client, but it makes him an enemy, so he is one here. On 100000020 the kamikazes
  and fire cannons of the map belong to the player. On 100000023 walls and decorations are neutral.
- Hard ones (`QuestIslaHardGeneric`): won when all units are dead. Everything that dies can leave a piece of the collections 21 to 23: it has to be lucky
  (0.5 % and 2 %) and then every other time. Trolls get none. The player has it at once, however the battle ends.
- Gods (`QuestIslaGodGeneric`): the same without the pieces, at most `MAX_XP_GOD_QUEST`. The Flash client forgets to count the enemies with gold there,
  so that they give nothing with one star and too much with more; here it is like on the other islands.
- 100000046, 100000047 and the gods (`Config.QUESTS_WITH_TEAMS`): at most 20 units, `units_limit` of a kind, and 1 (100000092: 5) of the group god or colossus.
- A boss can leave a piece on every island.

## Islands with a boss (`api/bosses.py`, `src/game/giants.ts`)

The server has the groups, what is opened, who appears and the prizes. What the bosses do is in the browser, like every fight.

- Arctic (Yeti), Desert (Golem), Mineral (Rockdriller): units belong to the nearest of four things. When a group is dead its key, gem or brazier can be
  collected, after four the gate opens or the boss appears. Towers do not count. Two bosses with three stars. The Yeti may be shot over its gate, that wins.
- Rockdriller 566 (`IARockdriller`): does not walk while it fights, and attacks who has hurt it most (the first of the list gets 1.5 times as much). Every 15 s it dives:
  nobody attacks it, it wanders about 40 to 59 and leaves a sanddriller 567. After 300 s it stays, with attack 100 and an attack every 5 ticks. Is its target further than 20 tiles away,
  it goes home, healthy again, and its sanddrillers are gone. Its spit leaves slime for 40 s, in which sanddrillers die.
- Dragon 657 (`IADragon`): 20 s of fight, then one lane per star that burns (5 tiles wide, whoever is there 0.5 s later dies), then two eggs per star with draggies.
- Golden dragons (`QuestBossDragon2`): two guards behind which the rocks go away, then eight eggs. The last dragon 1532 can not be hurt, but loses 3650 with every egg, and dies with the last.
  It comes for whoever attacks an egg, for a new one at most every 20 s.
- Heroes: seven gates open, one after the other, when the units of their area are dead.
- Different from Flash: the red colour of the raging Rockdriller is missing.
