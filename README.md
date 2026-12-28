![Social Empires](templates/img/logo.png "Social Empires logo")

Social Empires, playable again in a normal browser, **without Flash**.

This is a fork of the [Social Emperors](https://github.com/AcidCaos/socialemperors) preservation project (based on its `nerroth-rewrite` branch).
Thanks to its [contributors](https://github.com/AcidCaos/socialemperors/graphs/contributors) and the [Discord group](https://discord.gg/zW5gSbQJBw), who made this possible.

[![Tests](../../actions/workflows/tests.yml/badge.svg)](../../actions/workflows/tests.yml)

## What is different here

- **New web client** (TypeScript and PixiJS) in place of the Flash client, with the original graphics and layout. It uses the same saves as the Flash client, which still works.
- Village, shop, training, dragons, magic, collections, the troll village, the quests of the map, the islands with their bosses, the survival arenas and the Hell's Forge.
- **Neighbors**: visit and help the other villages on your server.
- **Offline PvP**: attack your other saves, sandboxes and the villages that come with the game.
- **Sandbox**: villages where everything is free, to design something or to try out a battle.
- A switch for the waiting times of islands, arenas and quests (button with the wheels).
- Safer saves: lost progress on logout is fixed, there are backups, and less is written to the disk.

## How to play

You need [Python](https://www.python.org/downloads/) (tested with 3.14).

1. Download this repository (*Code > Download ZIP*, or `git clone`).
2. Download the zip files of the web client from the [Releases](../../releases) and extract all of them in the folder of the repository. Then there are `webclient/atlas/` and `webclient/dist/`.
3. In that folder:

		pip install -r requirements.txt
		python server.py

4. Create a village at http://127.0.0.1:5050/reg (this page needs no Flash), then play it at http://127.0.0.1:5050/web/

Your villages are in `saves/`. To play with Flash as before, open http://127.0.0.1:5050/ in a [browser with Flash](FLASH.md) ([GNU/Linux](LINUX.md)).

## Older versions

| Tag | What it is |
| --- | --- |
| [`before-cleanup`](../../tree/before-cleanup) | With the first prototype of the web client |
| [`flash-only`](../../tree/flash-only) | The last version without the web client |
| [`0.04a-original`](../../tree/0.04a-original) | The original project when this fork began. Its downloads are [here](https://github.com/AcidCaos/socialemperors/releases) |

## Development

	cd webclient && npm ci && npm run build		# makes webclient/dist
	python webclient/testserver.py				# http://127.0.0.1:5052/web/ with copies of your saves
	python -m unittest tests.test_api tests.test_server tests.test_storage tests.test_webclient
	cd webclient && npm test

See [webclient/README.md](webclient/README.md), [API.md](webclient/API.md) and [ARCHITECTURE.md](webclient/ARCHITECTURE.md) (Chinese).

## On archives and accessibility to digital heritage

- [Exemption to PCCPSACT](https://www.federalregister.gov/documents/2018/10/26/2018-23241/exemption-to-prohibition-on-circumvention-of-copyright-protection-systems-for-access-control), exemptions to the provision of the Digital Millennium Copyright Act (“DMCA”). 
- [EFGAMP](https://efgamp.eu/), the European Federation of Video Game Archives, Museums and Preservation projects.
- [UNESCO PERSIST Programme](https://unescopersist.org/), helps ensure that digital information can continue to be accessed in the future.
- [The Internet Archive](https://archive.org/), a digital library of Internet sites and other cultural artifacts in digital form.
- [BlueMaxima's Flashpoint](https://bluemaxima.org/flashpoint/), the webgame preservation project.
- [Adobe Flash Player Archive](https://archive.org/download/flashplayerarchive/), the Adobe Inc. archive.org Flash Player Archive.

---

## License [![GPL v3](https://img.shields.io/badge/GPL%20v3-blue)](http://www.gnu.org/licenses/gpl-3.0)

```
Social Empires preservation project.
Copyright (C) 2022  The Social Emperors team
See the GNU General Public License <https://www.gnu.org/licenses/>.
```
