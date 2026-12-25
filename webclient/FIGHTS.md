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

`src/game/skills.ts` has the units, `conditions.ts` what happens to those who are hit, `battle.ts` what both need from the fights.

- Some units have four skills in the panel. Only a click starts them, enemies never use theirs. All four wait together: 24 s, Manticora 25 s.
  The unit says the name in black, or in red why it is not possible: not ready, no target (a unit in its range), too many minions.
- During most of them the unit stands still and does not attack; it can walk during the whirlwinds of 2094 and 2016.
- LIMIT: is filled with the damage the unit does, 2000 is full, at most one hit in 30 ticks counts, and none during the attack itself. It does
  not wait for the four others. Of the units here only 2094 has one.
- Minions land around the unit or come out of an egg 4 to 8 tiles ahead. The server never hears of them, they are gone after a reload.
- "Shared" damage is divided by the number of those who are hit. All damage goes through `calculateDamage`.

| Unit | Skills |
|---|---|
| 2094 Elemental Light Colossus | Mega Slash: heals itself by 500. Ultra Fireball: everybody near a line of 13 tiles ahead, push 7, then frozen for 5 s. Hyper Whirlwind: 12 s, up to 10 within 5 tiles, half damage, push 6. God Minions: 3 of 2092, at most 6. LIMIT: up to 15 within 8 tiles, 1.5 times the damage, push 12 |
| 2016 Electric Dynasty Dragon | Blue Rays: 6 s, a quarter of the damage each. Deadly Rain: kills a unit with up to 350 life, others lose 350. Whirlwind: 8 s, up to 10 within 3 tiles, half damage, electrified for 5 s. Spawn Draggies: at most 3 |
| 786 Manticora | Tail: half damage and poison (a third, 6 times every 3 s, goes over to neighbours). Shout: half damage, stuns. Earthquake: half damage, push 2. Energy balls: 10 s |
| 2370 Dark Horror Ancient Dragon | Calls 10 of 2371, 3 of 2372, 2 of 2373, 1 of 2374, never more than that |
| 2256 Diamonds Savage Dragon | Diamond Block: up to 10 in range, shared, push 5. Crystal Rain. Boomerang: 8 times, up to 20 within 10 tiles, 1.6 shared, push 3. Draggy: at most 3 |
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

The waiting time is in real seconds and the same for all four (`tTimer = new Timer(1000)`, `iTimer`, one `state` for the unit). It starts
with the attack, not at its end. 2094 waits half as long while 2350 and 2093 are on the map (`initCombo`, `reduceCooldown`).

### Teleporting

`IsoSpecialUnit.setMove`, `enableTeleport`: the dynasty dragons 2013, 2015, 2016, 2018, 2069, 2071 and the rainbow dragons 2037, 2038 do not
walk when the player sends them somewhere, one click is enough. Animation 6, 0.25 s, then they are at the target, animation 7. Any distance,
also over walls. After that they glow red for 3 s. Who is sent somewhere meanwhile walks and says "Teleport not ready yet", once. An order to
attack is the same, if the target is not in range. They never teleport by themselves.

### Not ported

- Units inside a Fortress 469 stand on it and shoot (`FortressDelegate`).
- The LIMIT of the dragons with a rider (2018, 2258, 2346, 2375); their four skills are here.
- The Limit Wizard 883 (LIMIT twice as fast), `ElementsManager` (1.35 times
  the damage between some elements).
- Some effects are only similar: the wave on the ground, the explosion of the Green Phoenix (a yellow light in Flash).
- About 540 other kinds with a class or delegate of their own. They fight with normal attacks. From the quests: Golden Golem 665, Giant Viper 668,
  Evil Mummy 669, Earth Wizard 683 and 690, Stormy Dragon 684, Infernal Kamikaze 686, Rhino Rider 687, Rockdriller 696 and the kinds from 694 to 814
  that are not above. Then most dragons, titans, gods and riders from 500 to 897, and nearly everything from 2000 on.

## Buildings

- Towers (211), castles (231), town halls (135, not level I) and the dragon killer (1711) attack every `attack_interval` ticks.
  They look for the nearest enemy in range and give it up when it is further away than half the range (then they look again).
- The healing spring (137) heals the nearest wounded own unit in range.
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

## Projectiles

`webclient/convert/projectiles.py` has the pictures. Speed in pixels per tick and height of the curve: arrows 30 / 0.3, axes 20 / 0.6,
rocks 18 / 0.6, cannon balls 40 / 0.5, boulders 30 / 1, magic 40 / 0.2 (`ProjectileDefinition`).

## Quests on the map

- `idCurrentTreasure` 0 to 29. A new one comes 4 hours after the last (`TIMER_OGRES_VILLAGE`). Numbers 0-6 and
  8-12 have no content in this version, the next one with content comes instead.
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
  special attack in the Flash client. The Rockdriller 696 has one (`IARockdriller`), it is not ported.
