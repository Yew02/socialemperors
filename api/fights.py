"""How the kinds fight: the fields of Kind that the web client needs for webclient/FIGHTS.md. The rules are calculated there."""
import functools

from api.minions import MINIONS
from api.summons import SUMMONS
from constants import Constant

from api import rules

TICKS = 30				# of the Flash client per second
_DEFAULT_INTERVAL = 35	# ticks, for kinds that attack without one
_FREEZE_SECONDS = 4		# MagicParticle.<init>: 120 ticks for MAGIC_TYPE_FREEZE_UNITS
_TOWERS = {rules.TOWER, Constant.SUBCATFUNC_BUILDING_CASTLE, rules.TOWN_HALL, Constant.SUBCATFUNC_BUILDING_DRAGONKILLER}
# IA.checkHealerBehaviour
_HEALERS = {Constant.ID_UNIT_CLERIC_HEALER, Constant.ID_UNIT_TROLL_HEALER, Constant.ID_UNIT_ISIS_HEALER, Constant.ID_UNIT_ANGELICAL_SUPER_HEALER}

# Units that a unit can call in a fight: IsoSpecialUnit.spawnMinion*, the delegates. They are never in a save.
_SUMMONS = {
	641: (537,), 649: (638,), 665: (537,), 671: (638,), 727: (728,), 2016: (2017,), 2018: (2017,), 2094: (2092,), 2256: (2257,), 2258: (2257,), 2344: (2345,), 2346: (2345,),
	2370: (2371, 2372, 2373, 2374), 2375: (2371, 2372, 2373, 2374),
}

# What flies: IsoUnit.shootProjectil, IsoBuilding.Update and the delegates of the special units (DelegatesManager). The names are those
# of ProjectilesNames without "p.". All other kinds with a range shoot arrows. None: IsoUnit.updateAttack strikes directly, or the
# picture of the unit has the whole attack.
_PROJECTILES = {
	"acidGreen": "2138", "antimatter": "771 2098 2111 2194", "axeMonster": "2109", "axes": "530 551 598", "ballTitanHydros": "883",
	"banana": "717 741", "barril": "2046", "beamBlackDragonFire": "723 798 837 844", "beamWater": "727 2132 2134",
	"bicoloredBeam": "2220 2222", "blackBeam": "891 893", "blueBeam": "2190 2192 2211 2213-2214 2216", "blueMagicBeam": "2232 2234",
	"bluePhoenix": "775", "blueWaterRay": "2354 2356", "boulder": "605 635 683 690 2251", "bullDragonBeam": "785 842",
	"cannonBall": "27-28 33 181 270 323-324 348 522 542 583 588 1230-1231 1234 1443", "catapultFireball": "2012 2035 2040 2042 2133",
	"centaurTrident": "2136", "centauroKnife": "756", "cerberusPoisonBeam": "2336 2338", "chorrazo": "426 622 680", "chorrito": "620 689",
	"crystalBall": "790 814 868 890 2017 2049 2203 2215 2221 2227 2230 2233 2239 2248 2254 2257 2260 2290",
	"crystalBeam": "777 841 2183 2185", "darkHorrorBeam": "2370 2375", "destral": "607", "diamondsBeam": "2256 2258",
	"dualPurple": "2044 2115", "easterBeam": "2267-2268", "egyptianBall": "2001",
	"egyptianBeam": "888-889 2000 2002 2013 2015 2039 2041 2081",
	"electricityBeam": "684 821 833 862 864 884 2171 2173 2202 2204 2238 2240 2247 2249 2259 2261 2350", "electricityRedBeam": "740 1532",
	"elfArrow": "2006", "elfCrossbowArrow": "2021", "elfKnight": "2009",
	"energyBall": "2054 2212 2242 2322 2331 2337 2340 2342-2343 2345 2352 2355 2364 2367", "energyBallBullDragon": "784",
	"energyBeam": "793 843 2016 2018", "fireArrow": "646 675", "fireAtlas": "2114",
	"fireBall": "198-199 395 412-414 474 568 638 652 658 672 691 754 769 854 1251 2103 2245 2282 2285 2288 2316 2325 2334 2348",
	"fireBall_02": "813 2007 2175 2206 2361", "fireBeam": "714 836 2023 2026 2043 2045 2208 2210 2369", "fire_01": "2269 2271-2272 2274",
	"fireball_01": "2315 2317", "firebeamBahamut": "853 855 2177 2179 2241 2243-2244 2246 2281 2283 2299 2301", "freezeBeam": "772",
	"galaxyDragon": "2048 2050 2180 2182", "ghostSpit": "2328", "ghostlySkull": "712", "giantFireball": "2153", "gladiatorMace": "2116",
	"gladiatorSpear": "2106", "godKnife": "2169", "goldArrow": "447 1219 1374 1407", "goldenArrow": "865 882",
	"goldenDragon": "708 733 739 835 879 896 2022", "goldenRay": "2217 2219 2278 2280 2357 2359", "greenBeam": "2140 2142 2186 2188",
	"greenPhoenix": "856", "greenRay": "2250 2252", "greenRay_01": "2302 2304", "hellBeam": "2129 2131", "hojarada": "2306", "horror": "2312",
	"horrorBeam": "2308 2313", "horusSpear": "867 869 2036", "hugeFire": "649 657 671 758 832 839", "ink": "548 624", "ironBeam": "2237",
	"lance": "705", "largeArrow": "32 347 376 520 586 602", "largeArrowGold": "634", "laser": "748 751 792",
	"lavaBall_01": "849 1360-1361 2130", "lavaBeam": "847 851", "leafsRay": "2305 2307",
	"lightBall": "850 876 1501 2014 2070 2122 2141 2197 2209 2218 2279 2358",
	"lightBeam": "695 706 736 834 838 875 877 887 2057-2058 2069 2071 2121 2123 2174 2176 2196 2198 2223 2225 2284 2286",
	"lightMiniBeam": "698 710 725 2224", "lightning": "214 550 553 651 692-693 731 1258 2052", "medusaStoneBeam": "749",
	"moonLight": "2330 2332", "multicoloredBeam": "2003 2229 2231", "multicolredEnergyBall": "2004",
	"napalm": "566 637 696 892 2008 2024 2076 2149", "necroBeam": "810 826 830 845-846 852", "necroDoubleSword": "825",
	"necroFire": "820 1309 1318", "necroFireball": "2276 2303 2319", "necroHorseman": "799", "necroSpit": "816 2127", "necroTornado": "2162",
	"orcArrowSmall": "2062", "orcWarriorLance": "2030", "phoenix": "744", "poisonSpit": "653 668", "priestGladiator": "2117",
	"psiquicEnergy": "2275 2277", "pumpkin": "730 1238", "punkEnergyBall": "768 2200 2293 2296", "purpleBall": "2090-2091",
	"purpleEnergyBall": "2055", "purpleRay": "2363 2365", "rainbowBeam": "2037-2038 2205 2207",
	"redArmorBeam": "2347 2349 2351 2353 2360 2362", "redEnergyLaser": "2253 2255", "rock": "521 587 767", "royalArrow": "633",
	"shadowBall": "2161 2170", "shuriken": "719 50031", "snow": "384 546", "solar": "796 2092", "spear": "774", "spiderWeb": "742 2031",
	"spinningAxe": "870", "star": "2064", "starBeam": "2063 2065", "steamBeam": "2193 2195 2292 2294", "thunderForgeLighting": "2339 2341",
	"thunderLightningBolt": "2287", "trident": "2126", "turkSpear": "885", "ulisesArrow": "779", "violetRay": "2199 2201",
	"violetSoul": "2295 2297 2366 2368", "waterBeam": "2321 2323", "waterGodMinion": "2084 2096", "whiteBeam": "2333 2335 2344 2346",
	"whiteFire": "2324 2326", "windArrow": "2156", "windBall": "2159 2172 2178 2181 2184 2187 2191", "wraithBeam": "2318 2320 2327 2329",
	"yellowEnergyRay": "2289 2291", "yellowLightning": "2099", "yellowRedBeam": "2226 2228", "zeusLightning": "778 828",
	None: "502 538 545 569 590 650 655 662 702 707 709 716 724 732 738 745-746 753 755 757 762 764-766 770 773 776 780-782 786-789 791 794-795 797 801-803 805-807 811-812 815 817 827 829 831 840 860-861 866 871 873 880-881 886 2010-2011 2019-2020 2027 2029 2047 2053 2056 2059-2061 2066 2068 2072-2075 2077-2080 2083 2085-2087 2089 2093-2094 2101-2102 2104-2105 2107-2108 2110 2112-2113 2120 2125 2128 2135 2143-2145 2148 2150-2152 2155 2157 2160 2167 2235-2236 2310 2314",
}

@functools.cache
def _projectiles():
	result = {}
	for name, numbers in _PROJECTILES.items():
		for part in numbers.split():
			first, _, last = part.partition("-")
			result.update(dict.fromkeys(range(int(first), int(last or first) + 1), name))
	return result

def _fights(data):
	kind, subcat, attacks = int(data["id"]), rules.subcat(data), rules.number(data, "attack") > 0
	if not rules.is_unit(data):
		if subcat == Constant.SUBCATFUNC_BUILDING_HEALING:
			return "healer"
		return "tower" if attacks and subcat in _TOWERS else None
	if not attacks:
		return None
	if kind in _HEALERS:
		return "healer"
	return "civilian" if subcat == Constant.SUBCATFUNC_UNIT_PEASANT or rules.is_animal(data) else "seeker"

# SpellCrack, SpellBlackHole and SpellStoneRain leave these alone
_SPARED = {Constant.SUBCATFUNC_UNIT_BOSS, rules.TOWN_HALL, Constant.SUBCATFUNC_ACTIVATOR, Constant.SUBCATFUNC_TREASURE}

def fields(data):
	fights, kind = _fights(data), int(data["id"])
	reach = rules.number(data, "attack_range")
	attacks = fights is not None and rules.number(data, "attack") > 0
	return {
		"defense": rules.number(data, "defense"),
		"range": reach,
		"interval": (rules.number(data, "attack_interval") or (_DEFAULT_INTERVAL if attacks else 0)) / TICKS,
		"fights": fights,
		"siege": rules.is_unit(data) and rules.subcat(data) == Constant.SUBCATFUNC_UNIT_SIEGE,
		"freezes": _FREEZE_SECONDS if kind == Constant.ID_BUILDING_TOWER_ICE else 0,
		"projectile": _projectiles().get(kind, "arrow") if attacks and reach > 1 and fights != "healer" else None,
		"population": rules.number(data, "population"),
		"boss": rules.is_unit(data) and rules.subcat(data) == Constant.SUBCATFUNC_UNIT_BOSS,
		"spared": rules.subcat(data) in _SPARED,
		"dragon": data.get("groups") == "dragon",	# DragonHunterDelegate.getDragonTarget
		"summons": sorted({*_SUMMONS.get(kind, ()), *SUMMONS.get(kind, ()), *MINIONS.get(kind, ())}),
	}
