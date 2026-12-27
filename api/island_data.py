"""Made by webclient/convert/islands.py from the Flash client, do not edit."""

# number of the quest: its data. name: item with the name of the island; text: literal; ground: frames of 5 x 5 pieces, 5: sea
ISLANDS = {
	'100000002': {'tag': 'QUEST_BOSS_YETI', 'class': 'QuestBossYeti', 'name': 145, 'text': 480, 'terrain': 'ice', 'ground': [14, 11, 5, 5, 5, 8, 9, 5, 5, 5, 8, 9, 5, 5, 5, 8, 3, 6, 6, 11, 12, 7, 7, 7, 13], 'start': (29, 10), 'guests': [(550, 1), (541, 4)]},
	'100000011': {'tag': 'QUEST_BOSS_WORM', 'class': 'QuestBossWorm', 'name': 284, 'text': 481, 'terrain': 'mineral', 'ground': [10, 6, 6, 6, 11, 8, 3, 3, 3, 9, 8, 3, 3, 3, 9, 8, 3, 3, 3, 9, 12, 7, 7, 7, 13], 'start': (49, 5), 'guests': []},
	'100000006': {'tag': 'QUEST_ISLA_TROLLS_1', 'class': 'QuestIslaTrolls1', 'name': 148, 'text': 487, 'terrain': 'desert', 'ground': [5, 5, 5, 5, 5, 5, 10, 6, 11, 5, 5, 12, 7, 13, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5], 'start': (72, 40), 'guests': []},
	'100000007': {'tag': 'QUEST_ISLA_TROLLS_2', 'class': 'QuestIslaTrolls2', 'name': 149, 'text': 487, 'terrain': 'ice', 'ground': [5, 5, 5, 5, 5, 5, 10, 6, 11, 5, 5, 12, 7, 13, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5], 'start': (71, 27), 'guests': [(555, 1)]},
	'100000008': {'tag': 'QUEST_ISLA_TROLLS_3', 'class': 'QuestIslaTrolls3', 'name': 182, 'text': 488, 'terrain': 'mineral', 'ground': [5, 5, 5, 5, 5, 5, 10, 14, 11, 5, 5, 8, 3, 9, 5, 5, 12, 7, 13, 5, 5, 5, 5, 5, 5], 'start': (33, 26), 'guests': [(556, 1)]},
	'100000012': {'tag': 'QUEST_ISLA_TROLLS_4', 'class': 'QuestIslaTrolls4', 'name': 183, 'text': 487, 'terrain': 'jungle', 'ground': [5, 5, 5, 5, 5, 5, 10, 14, 11, 5, 5, 12, 3, 9, 5, 5, 5, 12, 13, 5, 5, 5, 5, 5, 5], 'start': (50, 27), 'guests': [(554, 1)]},
	'100000016': {'tag': 'QUEST_SHIP_2', 'class': 'QuestZeppelin', 'name': None, 'text': 483, 'terrain': 'sea', 'ground': [5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5], 'start': (14, 74), 'guests': []},
	'100000013': {'tag': 'QUEST_ISLA_CHINOS', 'class': 'QuestIslaChinos', 'name': 293, 'text': 489, 'terrain': 'jungle', 'ground': [5, 5, 5, 5, 5, 5, 10, 6, 6, 11, 5, 8, 3, 3, 9, 5, 8, 3, 3, 9, 5, 12, 7, 7, 13], 'start': (88, 88), 'guests': []},
	'100000014': {'tag': 'QUEST_ISLA_AZTECAS', 'class': 'QuestIslaAztecas', 'name': 294, 'text': 490, 'terrain': 'jungle', 'ground': [5, 5, 5, 5, 5, 5, 10, 6, 11, 5, 5, 8, 3, 9, 5, 5, 8, 3, 9, 5, 5, 12, 7, 13, 5], 'start': (71, 91), 'guests': []},
	'100000015': {'tag': 'QUEST_ISLA_HUMANOS', 'class': 'QuestIslaHumanos', 'name': 297, 'text': 491, 'terrain': 'ice', 'ground': [10, 6, 6, 11, 5, 8, 3, 3, 9, 5, 8, 3, 3, 9, 5, 8, 3, 3, 9, 5, 12, 7, 7, 13, 5], 'start': (73, 95), 'guests': []},
	'100000018': {'tag': 'QUEST_ISLA_HEROES', 'class': 'QuestIslaHeroes', 'name': 298, 'text': 492, 'terrain': 'ice', 'ground': [10, 6, 6, 6, 11, 8, 3, 3, 3, 9, 8, 3, 3, 3, 9, 8, 3, 3, 3, 9, 12, 7, 7, 7, 13], 'start': (95, 86), 'guests': []},
	'100000019': {'tag': 'QUEST_ISLA_HUMANOS_2', 'class': 'QuestIslaHumanos2', 'name': 295, 'text': 491, 'terrain': 'jungle', 'ground': [10, 6, 6, 6, 11, 8, 3, 3, 3, 9, 8, 3, 3, 3, 9, 8, 3, 3, 3, 9, 12, 7, 7, 7, 13], 'start': (94, 6), 'guests': []},
	'100000020': {'tag': 'QUEST_ISLA_KAMIKAZES', 'class': 'QuestIslaKamikazes', 'name': 296, 'text': 493, 'terrain': 'jungle', 'ground': [5, 5, 5, 5, 5, 5, 10, 6, 11, 5, 5, 8, 3, 9, 5, 5, 12, 7, 13, 5, 5, 5, 5, 5, 5], 'start': (28, 69), 'guests': []},
	'100000023': {'tag': 'QUEST_ISLA_ATLANTIS', 'class': 'QuestIslaAtlantis', 'name': 433, 'text': 495, 'terrain': 'sea', 'ground': [3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3], 'start': (90, 90), 'guests': []},
	'100000021': {'tag': 'QUEST_ISLA_VIKINGO', 'class': 'QuestIslaVikingo', 'name': 431, 'text': 494, 'terrain': 'jungle', 'ground': [10, 6, 6, 11, 5, 8, 3, 3, 9, 5, 8, 3, 3, 9, 5, 8, 3, 3, 9, 5, 12, 7, 7, 13, 5], 'start': (71, 91), 'guests': []},
	'100000022': {'tag': 'QUEST_ISLA_EGYPT', 'class': 'QuestIslaEgipto', 'name': 432, 'text': 496, 'terrain': 'desert', 'ground': [5, 10, 14, 11, 5, 10, 3, 3, 9, 5, 8, 3, 3, 9, 5, 12, 3, 3, 9, 5, 5, 12, 7, 13, 5], 'start': (70, 10), 'guests': []},
	'100000027': {'tag': 'QUEST_ISLA_EGG1', 'class': 'QuestIslaEgg1', 'name': 436, 'text': 497, 'terrain': 'mineral', 'ground': [5, 5, 5, 5, 5, 5, 10, 11, 5, 5, 5, 12, 13, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5], 'start': (51, 52), 'guests': []},
	'100000026': {'tag': 'QUEST_ISLA_EGG2', 'class': 'QuestIslaEgg2', 'name': None, 'text': 497, 'terrain': 'mineral', 'ground': [5, 5, 5, 5, 5, 5, 5, 10, 11, 5, 5, 5, 12, 13, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5], 'start': (72, 39), 'guests': []},
	'100000028': {'tag': 'QUEST_BOSS_DRAGON_1', 'class': 'QuestBossDragon', 'name': 436, 'text': 914, 'terrain': 'mineral', 'ground': [5, 10, 6, 6, 11, 5, 8, 3, 3, 9, 5, 8, 3, 3, 9, 5, 12, 7, 7, 13, 5, 5, 5, 5, 5], 'start': (66, 54), 'guests': []},
}

# those of which api/islands.py has the rules
PLAYABLE = ('100000006', '100000007', '100000008', '100000012')

# On the map of the islands, in the order of ISLE_ORDER. A page is 723 wide.
PLACES = [(132, 203), (550, 246), (130, 400), (370, 545), (620, 435), (893, 530), (1053, 318), (1311, 214), (1303, 507), (1726, 540), (1586, 270), (2046, 260), (1896, 415), (2066, 543), (2412, 541), (2779, 534), (2519, 320), (2771, 232), (3044, 250), (3500, 250), (3030, 500), (3250, 540), (3510, 490), (3770, 515), (3955, 308), (4496, 265), (4898, 260), (4623, 508)]
# number of the quest: item with the name of the island
NAMES = {'100000006': 148, '100000007': 149, '100000008': 182, '100000012': 183, '100000002': 145, '100000021': 431, '100000022': 432, '100000003': 144, '100000027': 436, '100000028': 436, '100000014': 294, '100000013': 293, '100000020': 296, '100000015': 297, '100000023': 433, '100000019': 295, '100000018': 298, '100000011': 284, '100000033': 435, '100000041': 1384, '100000042': 1385, '100000043': 1386, '100000044': 1387, '100000045': 1388, '100000046': 1489, '100000047': 1490, '100000090': 1506, '100000091': 1507, '100000092': 1511}
