// Every text the player sees. `texts` at the end is the language that is used.
// The English ones have the words of the Flash client where it had a text for the same thing.
import type { CatalogEntry, ShopFact, Refusal, Resource } from "../game/types.ts";
import type { Message } from "./types.ts";

type ErrorReason = Extract<Message, { type: "error" }>["reason"];

export interface Texts {
	readonly language: string;	// for the lang attribute
	readonly unknownValue: string;
	readonly panel: string;
	readonly fps: string;
	readonly slowest: string;
	readonly cpu: string;
	readonly things: string;
	readonly kinds: string;
	readonly memory: string;
	readonly memoryHint: string;
	readonly gpu: (name: string) => string;
	readonly unknownGpu: string;
	readonly milliseconds: (value: string) => string;
	readonly count: (all: number, visible: number) => string;
	readonly megabytes: (used: string, budget: string) => string;
	readonly animation: string;
	/** The position is the animation. */
	readonly animations: readonly string[];
	readonly addUnits: (count: number) => string;
	readonly footprints: string;
	readonly waits: string;
	readonly waitsHint: string;
	readonly islandsLeft: (left: string, most: string) => string;
	readonly nextIsland: (time: string) => string;
	readonly islandsWait: (time: string) => string;
	readonly budget: string;
	readonly budgetAuto: string;
	readonly budgetValue: (megabytes: number) => string;
	readonly budgetHint: string;
	readonly loading: string;
	readonly loaded: (seconds: string) => string;
	readonly missing: (names: readonly string[], more: number) => string;
	readonly retrying: (attempt: number) => string;
	readonly errors: Readonly<Record<ErrorReason, string>>;

	readonly number: (value: number) => string;
	readonly duration: (seconds: number) => string;
	readonly resources: Readonly<Record<Resource, string>>;
	readonly resourceHints: Readonly<Record<Resource, string>>;
	readonly status: string;
	readonly noName: string;
	readonly level: (level: string) => string;
	readonly experience: (xp: string, next: string) => string;
	readonly experienceShort: (xp: string, next: string) => string;
	readonly highestLevel: string;
	readonly fullScreen: string;
	readonly readOnly: string;
	readonly readOnlyHint: string;

	readonly choosePlayer: string;
	readonly choosePlayerHint: string;

	readonly close: string;
	readonly cancel: string;
	readonly build: string;
	readonly shelves: Readonly<Record<CatalogEntry["shelf"], string>>;
	readonly groups: Readonly<Record<CatalogEntry["group"] | "new" | "special" | "packs", string>>;
	/** The word for a value in the bubble, for screen readers if there is a picture */
	readonly facts: Readonly<Record<ShopFact["fact"], string>>;
	readonly canTrain: string;
	readonly xpGained: string;
	readonly exp: (amount: string) => string;
	readonly isNew: string;
	readonly limited: (days: string) => string;
	readonly all: string;
	readonly previous: string;
	readonly next: string;
	readonly cost: string;
	readonly catalogLoading: string;
	readonly catalogError: string;
	readonly catalogEmpty: string;
	readonly retry: string;
	readonly free: string;
	readonly sizeLabel: string;
	readonly size: (width: number, height: number) => string;
	readonly leftLabel: string;
	readonly needsLevel: (level: string) => string;
	readonly needsMore: (resource: string) => string;
	readonly limitReached: string;

	readonly selection: string;
	readonly life: string;
	readonly attack: string;
	readonly attackDamage: string;
	readonly attackDelay: string;
	readonly attackRange: string;
	readonly limitHint: string;
	readonly speed: string;
	readonly unitSpeed: string;
	readonly earns: string;
	readonly timer: string;
	readonly produces: (amount: string, resource: string, time: string) => string;
	readonly ready: string;
	readonly readyIn: (time: string) => string;
	readonly collect: string;
	readonly move: string;
	readonly sell: string;
	readonly selected: (count: string) => string;
	readonly walkHint: string;
	readonly sellQuestion: (amount: string, resource: string) => string;
	readonly sellNothing: string;
	readonly yes: string;
	readonly no: string;

	readonly population: string;
	readonly populationHint: string;
	readonly capacity: (inside: string, capacity: string) => string;
	readonly callWorker: string;
	readonly noWorker: string;
	readonly sendOut: (name: string) => string;
	readonly needsWorkers: string;
	readonly needsUnits: string;
	readonly harvestHint: string;
	readonly open: string;

	readonly selectTime: string;
	/** Names of the choices, from the shortest one. */
	readonly timeNames: (resource: string) => readonly string[];
	readonly time: string;
	readonly collects: string;
	readonly select: string;

	readonly helpersHint: (building: string) => string;
	readonly hire: string;
	readonly hired: string;
	readonly helpersHired: (hired: string, all: string) => string;

	readonly train: string;
	readonly inTraining: (count: string) => string;
	readonly speedUp: string;
	readonly cancelTraining: string;
	readonly fullPopulation: string;
	readonly fullQueue: string;

	readonly upgrade: string;
	readonly upgradeQuestion: (name: string) => string;
	readonly upgradeLevel: (level: string) => string;

	readonly store: string;
	readonly storage: string;
	readonly storageEmpty: string;
	readonly fromStorage: string;
	readonly unitStorage: string;
	readonly unitStorageHint: string;
	readonly unitStorageEmpty: string;
	readonly slotsUsed: string;
	readonly slotsEmpty: string;
	readonly useUnit: string;

	readonly expand: string;
	readonly expandHint: string;
	readonly expandWith: (piece: string) => string;
	readonly noLand: string;
	readonly landForCash: string;
	/** The map has 5 x 5 pieces, these are the names of the first 4 in the first 4 rows. */
	readonly landNames: readonly (readonly string[])[];
	readonly landNumber: (number: string) => string;

	readonly market: string;
	readonly buy: string;
	readonly tradesLeft: string;
	readonly marketEmpty: string;
	readonly marketReset: (time: string) => string;
	readonly trade: (verb: string, amount: string, resource: string) => string;

	readonly levelTitle: (level: string) => string;
	readonly rank: (name: string) => string;
	readonly levelReward: string;
	readonly unlocked: string;
	readonly ok: string;

	readonly needsAnimals: string;
	readonly breedHint: string;
	readonly catchHint: string;
	readonly enlarge: string;

	readonly goals: string;
	readonly goalInfo: string;
	readonly spellbook: string; readonly openBook: string; readonly castSpell: string; readonly selectSpell: string; readonly cancelSpell: string; readonly noSpells: string;
	readonly manaPoints: string; readonly manaCost: string; readonly buyMana: string; readonly manaBank: string; readonly manaHint: string; readonly buyNow: string; readonly spellCost: string;
	readonly unlockAt: string; readonly learnSpell: string; readonly spellLearned: string; readonly page: (page: number, of: number) => string;
	readonly spellUses: (count: number) => string; readonly spellHelp: (second: number, third: number) => string;
	readonly spellStates: Readonly<Record<"learned" | "available" | "locked", string>>;
	readonly spell: { readonly area: string; readonly damage: string; readonly freezes: string; readonly heals: string; readonly life: string; readonly lasts: string; readonly less: string; readonly once: string;
		readonly seconds: (count: number) => string; readonly infects: (count: number) => string };
	readonly newGoal: string;
	readonly impossible: string;
	readonly units: string;
	readonly unitsHint: string;
	readonly unitsOnMap: string;
	readonly collections: string;
	readonly collected: (count: string, all: string) => string;
	readonly collectionDone: string;
	readonly collectionsError: string;
	readonly pieces: string;
	readonly piecesShort: string;
	readonly piecesHint: string;
	readonly piecesMissing: string;
	readonly piecesError: string;
	readonly noPieces: string;
	readonly unknownPiece: string;
	readonly onlyOne: string;
	readonly completeFor: string;
	readonly getReward: string;
	readonly noUnits: string;
	readonly mouse: string;
	readonly fastCollect: string;
	readonly remove: string;
	readonly multiTool: string;
	readonly world: string;
	readonly tourney: string;
	readonly pvp: string;
	readonly quests: string;
	readonly gifts: string;
	readonly squareTool: string;
	readonly squareToolHint: string;
	readonly progress: string;
	readonly reward: string;
	readonly complete: string;
	readonly goalDone: (title: string) => string;
	readonly goalsDone: (count: string) => string;
	readonly goalReward: (reward: string) => string;

	readonly stars: (count: number) => string;
	readonly enterIsle: string;
	readonly isleLater: string;
	readonly isleLocked: string;
	readonly islandsError: string;
	readonly towns: string;
	readonly raid: Readonly<Record<"title" | "army" | "rivals" | "log" | "choose" | "look" | "search" | "next" | "attack" | "rules" | "practice" | "ownShield" | "hasShield" | "nobody" | "noAttacks"
		| "wasWon" | "wasLost" | "error" | "toSteal" | "stolen" | "time" | "endsShield" | "retreat" | "end" | "defender" | "attacker" | "lost" | "nothingWon", string>>
		& { readonly types: Readonly<Record<"save" | "sandbox" | "preset", string>>; readonly damage: (percent: string) => string };
	readonly sandbox: Readonly<Record<"title" | "here" | "tag" | "unlimited" | "intro" | "rules" | "fresh" | "empty" | "emptyHint" | "copy" | "copyHint" | "keep" | "keepHint" | "other" | "otherHint" | "name" | "nameRule" | "levelRule" | "setLevel" | "create" | "failed" | "find", string>>;
	readonly selectTown: string;
	readonly races: Readonly<Record<"humans" | "trolls", string>>;
	readonly travel: string;
	readonly townHere: string;
	readonly townLevel: (level: string) => string;
	readonly unlockTown: string;
	readonly unlockTownHint: string;
	readonly starLocked: (stars: string) => string;
	readonly difficulty: string;
	readonly isleRule: string;
	readonly unitsChosen: (count: string) => string;
	readonly everybody: string;
	readonly nobody: string;
	readonly allOrNone: string;
	readonly fewer: string;
	readonly more: string;
	readonly fewUnits: string;
	readonly noArmy: string;
	readonly startBattle: string;
	readonly back: string;
	readonly retreat: string;
	readonly allies: string;
	readonly addAlly: string;
	readonly addAllyHint: string;
	readonly allyBack: string;
	readonly allyOn: string;
	readonly alliesBack: string;
	readonly alliesOn: string;
	readonly levelWord: string;
	readonly visit: string;
	readonly assist: string;
	readonly backToTown: string;
	readonly assistsLeft: (count: string) => string;
	readonly noAssists: string;
	readonly someAlly: string;
	readonly wantsToHelp: (count: string) => string;
	readonly accept: string;
	readonly selectAll: string;
	readonly selectSpecials: string;
	readonly retreatText: string;
	readonly teamRule: (most: string) => string;
	readonly teamGods: (count: string) => string;
	readonly godsChosen: (count: string) => string;
	readonly enemiesAlive: (count: string) => string;
	readonly hallsLeft: (count: string) => string;
	readonly arenas: string;
	readonly buyLife: string;
	readonly nextLife: (time: string) => string;
	readonly lives: (count: string) => string;
	readonly noLife: string;
	readonly bestTime: (time: string) => string;
	readonly surviveAndWin: string;
	readonly minutes: (count: string) => string;
	readonly survivalTime: string;
	readonly killed: string;
	readonly relicAttacked: string;
	readonly relicLost: string;
	readonly bossComes: (number: string) => string;
	readonly waveComes: (number: string) => string;
	readonly leaveArena: string;
	readonly arenaWon: string;
	readonly arenaLost: string;
	readonly arenaTime: string;
	readonly arenaPrize: string;
	readonly newRecord: string;
	readonly forge: string;
	readonly forgeText: string;
	readonly forgeIslands: string;
	readonly forgeHammer: string;
	readonly forgeTake: string;
	readonly forgeAll: string;
	/** The windows of the buildings in houses.ts, friends.ts and dragons.ts, and the darts */
	readonly house: Readonly<Record<"graveyard" | "noDead" | "potions" | "resurrect" | "altar" | "altarText" | "getHero" | "fallen" | "fallenText"
		| "time" | "timeText" | "buy" | "use" | "cost" | "youHave" | "themes" | "unlock" | "apply" | "chosen"
		| "recruits" | "recruitsNone" | "recruitsReady" | "recruitsWait" | "getReward" | "villager" | "friend" | "hireFriend"
		| "wonder" | "wonderDone" | "knights" | "knightsText" | "callKnights" | "allies" | "alliesText" | "alliesChoose" | "earns" | "collectIn" | "collectNow" | "changeGoods"
		| "table" | "tableText" | "tableRewards" | "hero" | "riders" | "chooseRider" | "ridersFit" | "train" | "getRider" | "trainText" | "recovered" | "recoverNow"
		| "taming" | "putRider" | "putDragon" | "takeOut" | "ride" | "rideNeeds" | "rideReady" | "rideWrong" | "gains" | "obtain"
		| "temple" | "templeText" | "templeDone" | "offer" | "sacrifice" | "nextStep" | "getDragon" | "offered" | "missing"
		| "darts" | "dartsText" | "dartsThrow" | "dartsPlay" | "dartsFree" | "dartsExtra" | "dartsEnd" | "dartsNew" | "balloon" | "rename" | "ok" | "sacrificeAltar" | "sacrificeText" | "sacrificeGives" | "noVictims" | "powerUp" | "losePowerUps", string>>;
	readonly tools: string;
	readonly mixResult: string;
	readonly addCash: string;
	readonly moreCash: string;
	readonly moreCashText: string;
	readonly yourCash: string;
	readonly forwards: (duration: string) => string;
	readonly recruitsNeeded: (count: string) => string;
	readonly wonderText: (each: string, needed: string) => string;
	readonly wonderSteps: (more: string, left: string) => string;
	readonly accepts: (count: string) => string;
	readonly riderGives: (attack: string, life: string) => string;
	readonly sureToSacrifice: (name: string) => string;
	readonly buyOne: string;
	readonly keysLeft: (count: string) => string;
	readonly gemsLeft: (count: string) => string;
	readonly braziersLeft: (count: string) => string;
	readonly prizes: string;
	readonly openChest: string;
	readonly battleResult: string;
	readonly battleWon: string;
	readonly battleLost: string;
	readonly collectedShort: string;
	readonly honor: (points: string) => string;
	readonly unitsLost: (count: string) => string;
	readonly noUnitsLost: string;
	readonly recovered: (count: string) => string;
	readonly goHome: string;

	readonly quest: string;
	readonly questCompleted: string;
	readonly showPlace: string;
	readonly nextQuest: (time: string) => string;
	readonly questWaits: string;
	readonly treasure: string;
	readonly alarm: string;
	readonly alarmText: string;
	readonly help: string;

	readonly daily: string;
	readonly dailyText: string;
	readonly day: (number: string) => string;
	readonly today: string;
	readonly tomorrow: string;
	readonly claimed: string;
	readonly getPrize: string;

	readonly rewards: Readonly<Record<Resource | "xp" | "mana" | "potions", string>>;
	readonly congratulations: string;
	readonly youWon: string;
	readonly inStorage: string;
	readonly openStorage: string;
	readonly buyAgain: string;

	readonly packs: (count: number) => string;
	readonly packsLeft: (count: string) => string;
	readonly packUnits: string;
	readonly packRest: string;
	readonly packAny: string;
	readonly offer: string;
	readonly pickOne: string;
	readonly pickFirst: string;
	readonly surprise: string;

	readonly nests: Readonly<Record<"dragons" | "monsters", { readonly title: string; readonly take: string; readonly hint: string }>>;
	readonly nestStart: string;
	readonly nestHint: string;
	readonly nestEmpty: string;
	readonly takeCare: string;
	readonly finishesIn: string;

	readonly mixer: string;
	readonly mixerHint: string;
	readonly chooseSouls: string;
	readonly noSoul: string;
	readonly selectSoul: string;
	readonly startMixing: string;
	readonly remaining: string;

	readonly placement: string;
	readonly placingNew: string;
	readonly placingUnit: string;
	readonly placingMove: string;
	readonly allowed: string;
	readonly notAllowed: string;
	readonly waiting: string;
	readonly rotate: string;
	readonly place: string;

	readonly gained: (amount: string, resource: string) => string;
	readonly found: (name: string, collection: string, owned: string) => string;
	readonly and: string;
	readonly refusals: Readonly<Record<Refusal, string>>;
	readonly missingResource: (resource: string) => string;
	readonly takenOverTitle: string;
	readonly offlineTitle: string;
	readonly reload: string;
}

const SIZES = [86400, 3600, 60, 1];
/** For what is counted down all the time: 1:02:05 */
export function clock(seconds: number) {
	const total = Math.max(0, Math.ceil(seconds)), two = (value: number) => String(Math.floor(value)).padStart(2, "0");
	return `${total >= 3600 ? `${Math.floor(total / 3600)}:` : ""}${two(total % 3600 / 60)}:${two(total % 60)}`;
}

/** Rounded up to whole seconds, only the two largest units. */
const duration = (units: readonly string[]) => (seconds: number) => {
	const total = Math.max(0, Math.ceil(seconds));
	const first = SIZES.findIndex(size => total >= size);
	if (first < 0) return `0 ${units.at(-1)}`;
	return SIZES.slice(first, first + 2)
		.map((size, i) => ({ count: Math.floor(i ? total % SIZES[first]! / size : total / size), unit: units[first + i] }))
		.filter(({ count }) => count > 0)
		.map(({ count, unit }) => `${count} ${unit}`)
		.join(" ");
};

const grouped = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });	// the same in Taiwan

export const zhTW: Texts = {
	language: "zh-Hant-TW",
	unknownValue: "–",
	panel: "效能",
	fps: "每秒格數",
	slowest: "最慢的 5% 畫格",
	cpu: "每格 CPU 時間",
	things: "物件（畫面內）",
	kinds: "單位與建築種類",
	memory: "圖片記憶體（同種共用）",
	memoryHint: "同一種單位共用同一份圖片，多放幾隻不會增加",
	gpu: name => `顯示卡：${name}`,
	unknownGpu: "未知",
	milliseconds: value => `${value} ms`,
	count: (all, visible) => `${all}（${visible}）`,
	megabytes: (used, budget) => `${used} / ${budget} MB`,
	animation: "動作",
	animations: ["待機", "走動", "攻擊"],
	addUnits: count => `再放 ${count} 隻大型單位`,
	footprints: "顯示佔地格子",
	waits: "原版的等待時間",
	waitsHint: "島嶼、競技場和地圖任務。關掉後可以一直玩。",
	islandsLeft: (left, most) => `剩餘任務：${left}/${most}`,
	nextIsland: time => `下一個任務：${time}`,
	islandsWait: time => `你的士兵需要休息，下一個任務：${time}`,
	budget: "圖片記憶體預算",
	budgetAuto: "自動",
	budgetValue: megabytes => `${megabytes} MB`,
	budgetHint: "調高可以減少重新載入圖片。畫面上的圖片一定會保留。",
	loading: "載入中…",
	loaded: seconds => `載入 ${seconds} 秒`,
	missing: (names, more) => `，缺少素材：${names.join("、")}${more ? `，還有 ${more} 個` : ""}`,
	retrying: attempt => `連不上伺服器，正在重試（第 ${attempt} 次）…`,
	errors: {
		offline: "連不上伺服器。請先執行 python webclient/serve.py 啟動伺服器，再重新載入這個頁面。",
		noVillage: "找不到存檔。請先在遊戲裡建立一座村莊，再重新載入這個頁面。",
		badData: "伺服器與網頁的版本不相符。請重新載入這個頁面；如果還是不行，請把伺服器和網頁都更新到最新版。",
		graphics: "瀏覽器無法啟動 WebGL 2，所以不能顯示遊戲畫面。請在瀏覽器設定中開啟硬體加速，並更新瀏覽器和顯示卡驅動程式，再重新載入這個頁面。",
		unknown: "發生未預期的錯誤。請重新載入這個頁面；如果一直出現，請回報下面的訊息。",
	},

	number: value => grouped.format(value),
	duration: duration(["天", "小時", "分", "秒"]),
	resources: { gold: "金幣", wood: "木材", stone: "石頭", food: "食物", cash: "現金" },
	resourceHints: { gold: "金幣：用來支付軍事單位", wood: "木材：用來蓋基本建築", stone: "石頭：用來蓋防禦建築", food: "食物：用來養活單位", cash: "現金" },
	status: "村莊狀態",
	noName: "村莊",
	level: level => `等級 ${level}`,
	experience: (xp, next) => `經驗值 ${xp} / ${next}`,
	experienceShort: (xp, next) => `${xp}/${next}`,
	highestLevel: "已達最高等級",
	fullScreen: "切換全螢幕",
	readOnly: "唯讀",
	readOnlyHint: "這個伺服器不接受變更，所以只能觀看村莊，不能建造、搬移、收集或出售。",

	choosePlayer: "選擇村莊",
	choosePlayerHint: "你想開啟哪一座村莊？",

	close: "關閉",
	cancel: "取消",
	build: "建造",
	shelves: { news: "新品", buildings: "建築", decorations: "裝飾", defense: "防禦", army: "軍事", units: "單位", wonders: "奇觀" },
	groups: {
		houses: "房屋", resources: "資源", village: "雜項", investigation: "研究", turrets: "塔樓", walls: "城牆", castles: "城堡", refuges: "避難所",
		infantry: "步兵", archers: "弓兵", cavalry: "騎兵", siege: "攻城武器", elite: "特殊", trees: "樹木", flowers: "花卉", flags: "旗幟", statues: "雕像",
		others: "其他", wonders: "奇觀", limited: "限時商品", new: "新品", special: "特殊商品", packs: "單位包",
	},
	facts: {
		life: "生命", attack: "攻擊", range: "射程", interval: "攻擊間隔", people: "人口", speed: "速度", xp: "經驗", time: "時間", capacity: "容量", discount: "折扣", healing: "治療",
		gold: "金", wood: "木材", stone: "石頭", food: "食物", cash: "鈔票",
	},
	canTrain: "可以訓練：",
	xpGained: "獲得經驗：",
	exp: amount => `${amount} 經驗`,
	isNew: "新",
	limited: days => `限時 剩 ${days} 天`,
	all: "全部",
	previous: "上一頁",
	next: "下一頁",
	cost: "價格：",
	catalogLoading: "正在載入商店…",
	catalogError: "無法載入商店，請再試一次。",
	catalogEmpty: "目前沒有可以建造的東西。",
	retry: "再試一次",
	free: "免費",
	sizeLabel: "佔地",
	size: (width, height) => `${width} × ${height}`,
	leftLabel: "還能蓋",
	needsLevel: level => `需要等級 ${level}`,
	needsMore: resource => `${resource}不夠`,
	limitReached: "已達數量上限",

	selection: "選取的東西",
	life: "生命",
	attack: "攻擊",
	attackDamage: "攻擊力",
	attackDelay: "攻擊間隔",
	attackRange: "攻擊距離",
	limitHint: "造成傷害會累積；滿了之後點一下，就會施放必殺技",
	speed: "速度",
	unitSpeed: "移動速度",
	earns: "產出：",
	timer: "時間",
	produces: (amount, resource, time) => `每 ${time}產出 ${amount} ${resource}`,
	ready: "可以收集",
	readyIn: time => `${time}後可以收集`,
	collect: "收集",
	move: "搬移",
	sell: "出售",
	selected: count => `已選取 ${count} 個`,
	walkHint: "點一下地面，就會走過去",
	sellQuestion: (amount, resource) => `真的要出售，換取 ${amount} ${resource}嗎？`,
	sellNothing: "真的要出售嗎？你不會得到任何東西！",
	yes: "是",
	no: "否",

	population: "人口",
	populationHint: "人口：蓋更多房屋，就能擁有更多單位",
	capacity: (inside, capacity) => `容量 ${inside}/${capacity}`,
	callWorker: "叫村民來",
	noWorker: "沒有閒著的村民。",
	sendOut: name => `${name}：請出來`,
	needsWorkers: "派村民進去才會生產資源",
	needsUnits: "先選單位，再點這座建築，就能讓他們進去",
	harvestHint: "選一位村民再點這個資源，就能採收",
	open: "開啟",

	selectTime: "選擇時間",
	timeNames: resource => [`一些${resource}`, resource, `更多${resource}`, `大量${resource}`],
	time: "時間：",
	collects: "收集：",
	select: "選擇",

	helpersHint: building => `「${building}」需要人手，請雇用工人。`,
	hire: "雇用",
	hired: "已雇用",
	helpersHired: (hired, all) => `人手 ${hired}/${all}`,

	train: "訓練",
	inTraining: count => `訓練中：${count}`,
	speedUp: "加速",
	cancelTraining: "取消最後一個",
	fullQueue: "訓練佇列已滿。",
	fullPopulation: "住不下更多人了，請多蓋一些房屋。",

	upgrade: "升級",
	upgradeQuestion: name => `要升級成${name}嗎？`,
	upgradeLevel: level => `等級 ${level} 才能升級這座建築。`,

	store: "收進倉庫",
	storage: "倉庫",
	storageEmpty: "倉庫是空的。",
	fromStorage: "從倉庫取出",
	unitStorage: "單位倉庫",
	unitStorageHint: "把單位收在這裡，隨時都能再用",
	unitStorageEmpty: "選單位再點倉庫，就能把他們收進來。",
	slotsUsed: "已使用：",
	slotsEmpty: "空位：",
	useUnit: "使用單位",

	expand: "擴張",
	expandHint: "選一塊想買的土地",
	expandWith: piece => `購買「${piece}」土地：`,
	landForCash: "需要更多鄰居才能用黃金購買。",
	noLand: "已經沒有土地可以買了。",
	landNames: [["最北", "遠東北一", "遠東北二", "最東"], ["遠西北一", "北", "東北", "東"], ["遠西北二", "西北", "中央", "東南"], ["最西", "西", "西南", "南"]],
	landNumber: number => `第 ${number} 塊`,

	market: "市場",
	buy: "購買",
	tradesLeft: "今天還能交易：",
	marketEmpty: "市場的資源已經用完了。",
	marketReset: time => `${time}後價格重新開始`,
	trade: (verb, amount, resource) => `${verb} ${amount} ${resource}`,

	levelTitle: level => `等級 ${level}！`,
	rank: name => `你已成為${name}`,
	levelReward: "升級獎勵",
	unlocked: "已解鎖！",
	ok: "好",

	needsAnimals: "放動物進去才會生產食物",
	breedHint: "放一對相同的動物進去，就會生寶寶",
	catchHint: "派一個單位過去，就能抓到牠",
	enlarge: "多一個位置",

	goals: "目標",
	goalInfo: "目標說明",
	spellbook: "魔法書", openBook: "打開魔法書", castSpell: "施放法術", selectSpell: "選擇法術", cancelSpell: "取消施法", noSpells: "還沒學會法術",
	manaPoints: "你的魔力", manaCost: "魔力消耗", buyMana: "購買魔力", manaBank: "巫師的資源銀行", manaHint: "取得魔力，\n釋放你的力量！", buyNow: "立即購買！", spellCost: "費用",
	unlockAt: "解鎖等級", learnSpell: "學習這個法術：", spellLearned: "已學會這個法術", page: (page, of) => `第 ${page} / ${of} 頁`,
	spellUses: count => `使用 ${count} 次`, spellHelp: (second, third) => `法術用得越多越強：使用 ${second} 次得到第二顆星，${third} 次得到第三顆星。`,
	spellStates: { learned: "已學會", available: "可學習", locked: "未解鎖" },
	spell: { area: "範圍", damage: "傷害", freezes: "冰凍", heals: "治療", life: "生命", lasts: "持續", less: "減少傷害", once: "立即生效", seconds: count => `${count} 秒`, infects: count => `傳染附近 ${count} 個` },
	newGoal: "新任務！",
	impossible: "這個版本還做不到",
	units: "單位",
	unitsHint: "地圖上你所有的單位",
	unitsOnMap: "地圖上的單位",
	collections: "單位圖鑑",
	collected: (count, all) => `已擁有 ${count} / ${all}，買到的單位會放進倉庫。`,
	collectionDone: "已完成",
	collectionsError: "無法載入單位圖鑑，請再試一次。",
	pieces: "收藏品",
	piecesShort: "收藏品",
	piecesHint: "打敗敵人、砍樹和採礦時可能找到收藏品，集滿五種就能換獎勵。",
	piecesMissing: "還沒有集滿",
	piecesError: "無法載入收藏品，請再試一次。",
	noPieces: "巨魔不能收集。",
	unknownPiece: "還沒有找到",
	onlyOne: "這個單位只能有一個。",
	completeFor: "直接完成",
	getReward: "領取獎勵",
	noUnits: "建築外面沒有你的單位。",
	mouse: "滑鼠",
	fastCollect: "快速收集",
	remove: "移除",
	multiTool: "一般",
	world: "世界",
	tourney: "錦標賽",
	pvp: "對戰",
	quests: "任務島",
	gifts: "禮物",
	squareTool: "框選",
	squareToolHint: "拖曳方框選取單位（空白鍵）",
	progress: "進度",
	reward: "獎勵",
	complete: "直接完成",
	goalDone: title => `任務「${title}」完成！`,
	goalsDone: count => `${count} 個任務完成！`,
	goalReward: reward => `獎勵 ${reward}`,

	stars: count => `${count} 顆星`,
	enterIsle: "出發",
	isleLater: "尚未開放",
	isleLocked: "你還沒有解鎖這個任務！",
	islandsError: "無法載入任務島。",
	towns: "帝國",
	raid: {
		title: "玩家對戰", army: "你的軍隊", rivals: "選擇對手", log: "攻擊紀錄", choose: "選擇對手", look: "偵察", search: "搜尋敵人", next: "下一個", attack: "攻擊",
		rules: "全軍出動，限時 7 分鐘。摧毀生產建築和城鎮中心就能搶走資源。", practice: "從沙盒出擊只是練習，雙方都不會得到或失去任何東西。",
		ownShield: "你有護盾，發動攻擊就會解除。", hasShield: "護盾保護中", nobody: "沒有可以攻擊的對手。", noAttacks: "還沒有人攻擊過你。",
		wasWon: "你守住了。", wasLost: "你被打敗了。", error: "無法載入對手。", toSteal: "可以搶走的資源", stolen: "搶到的資源", time: "時間",
		endsShield: "發動攻擊會解除你的護盾，確定嗎？", retreat: "確定要投降嗎？已經搶到的資源會保留。", end: "戰鬥結束", defender: "防守方", attacker: "進攻方", lost: "你輸了！",
		nothingWon: "這是練習，雙方都沒有得到或失去任何東西。", types: { save: "你的存檔", sandbox: "沙盒", preset: "內建村莊" }, damage: percent => `破壞 ${percent}%`,
	},
	sandbox: {
		title: "沙盒", here: "你在沙盒裡", tag: "沙盒", unlimited: "∞",
		intro: "沙盒是另外存放的村莊，建造不花資源，單位可以直接放置。",
		rules: "這裡一切免費，單位最多 175 人口，沒有任務和經驗。",
		fresh: "新的沙盒", empty: "空白沙盒", emptyHint: "只有城鎮中心，等級由你決定。",
		copy: "複製這座村莊", copyHint: "把現在的村莊複製成沙盒，原本的村莊不會改變。",
		keep: "另存為一般存檔", keepHint: "複製成新的一般存檔：保留地圖、單位和等級，任務和資源重新開始。沙盒會保留。",
		other: "其他村莊", otherHint: "回到選擇村莊的畫面。",
		name: "名字", nameRule: "名字要 3 到 16 個英文字母或數字。", levelRule: "等級要在 1 到 100 之間。", setLevel: "套用", create: "建立", failed: "無法建立。", find: "搜尋",
	},
	selectTown: "選擇帝國",
	races: { humans: "人類帝國", trolls: "巨魔帝國" },
	travel: "前往",
	townHere: "你在這裡",
	townLevel: level => `等級 ${level}`,
	unlockTown: "解鎖",
	unlockTownHint: "第二個村莊有自己的等級、資源和軍隊。鈔票是共用的。",
	starLocked: stars => `先以${stars}完成這座島才能解鎖`,
	difficulty: "難度",
	isleRule: "陣亡的部隊有 60% 會康復，其餘不會回來。村莊不受影響。",
	unitsChosen: count => `已選 ${count} 個單位`,
	everybody: "全部",
	nobody: "清空",
	allOrNone: "全部或不帶",
	fewer: "減少",
	more: "增加",
	fewUnits: "部隊不到 20 個，要小心！",
	noArmy: "至少要帶 1 個單位",
	startBattle: "開始戰鬥",
	back: "返回",
	retreat: "撤退",
	allies: "鄰居",
	addAlly: "新增盟友",
	addAllyHint: "這個伺服器上的其他村莊都是你的盟友，建立新的村莊就會多一位。",
	allyBack: "上一位鄰居",
	allyOn: "下一位鄰居",
	alliesBack: "上一頁鄰居",
	alliesOn: "下一頁鄰居",
	levelWord: "等級",
	visit: "拜訪",
	assist: "協助！",
	backToTown: "回到我的村莊",
	assistsLeft: count => `還可以協助 ${count} 棟建築`,
	noAssists: "已經沒有協助次數了，明天再來！",
	someAlly: "一位盟友",
	wantsToHelp: count => `想要幫助你！（${count} 棟建築）`,
	accept: "接受",
	selectAll: "選取全部單位",
	selectSpecials: "選取特殊單位和強力單位",
	retreatText: "確定要結束這場戰鬥嗎？",
	teamRule: most => `這座島最多只能帶 ${most} 個單位，部分單位另有數量上限。`,
	teamGods: count => `隊伍裡至少要有 ${count} 個神或巨像`,
	godsChosen: count => `神或巨像：${count}`,
	enemiesAlive: count => `剩下 ${count} 個敵人`,
	arenas: "生存競技場",
	buyLife: "買一條生命",
	nextLife: time => `下一條生命：${time}`,
	lives: count => `${count} 條生命`,
	noLife: "沒有生命了",
	bestTime: time => `最佳：${time}`,
	surviveAndWin: "撐住就能贏得",
	minutes: count => `${count} 分鐘`,
	survivalTime: "撐了多久",
	killed: "擊殺",
	relicAttacked: "敵人正在攻擊你的聖物！！！",
	relicLost: "你的聖物被摧毀了！！！",
	bossComes: number => `第 ${number} 個頭目來了！！！`,
	waveComes: number => `第 ${number} 波敵人來了！！！`,
	leaveArena: "確定要離開生存地圖嗎？",
	arenaWon: "做得好！！",
	arenaLost: "再試一次",
	arenaTime: "你撐了",
	arenaPrize: "你贏得獎品！",
	newRecord: "新紀錄！",
	forge: "地獄熔爐",
	forgeText: "用地獄的材料鑄造岩漿之劍，換取它的龍",
	forgeIslands: "前往任務",
	forgeHammer: "鍛造",
	forgeTake: "領取",
	forgeAll: "全部買下",
	house: {
		graveyard: "墓園", noDead: "沒有陣亡的單位！", potions: "復活藥水", resurrect: "復活", altar: "英雄祭壇", altarText: "這座建築可以召喚強大的英雄", getHero: "召喚英雄！",
		fallen: "英雄墓園", fallenText: "這座建築可以復活你陣亡的英雄", time: "時光機", timeText: "使用後，村莊裡的一切都會往前推進！", buy: "購買", use: "使用", cost: "價格：", youHave: "擁有：",
		themes: "主題選擇", unlock: "解鎖", apply: "套用", chosen: "使用中",
		recruits: "招募獎勵", recruitsNone: "已經沒有招募獎勵了！", recruitsReady: "新兵都到齊了，領取獎勵吧！", recruitsWait: "需要更高的等級，或先領完前面的獎勵", getReward: "領取獎勵", villager: "村民", friend: "找一位朋友！", hireFriend: "招募！",
		wonder: "大教堂", wonderDone: "做得好！人口上限已經提高到最大了！", knights: "盟友大廳", knightsText: "坐滿之後，盟友騎士就會加入你的軍隊！", callKnights: "召集騎士",
		allies: "盟友市場", alliesText: "每多一位盟友，得到的資源就更多。工作完成後盟友會回家。", alliesChoose: "選擇盟友要帶來的資源", earns: "可得到：", collectIn: "剩餘時間：", collectNow: "收取", changeGoods: "更換資源",
		table: "圓桌", tableText: "越多騎士前來，獎勵越好。", tableRewards: "獎勵表：", hero: "英雄",
		riders: "龍騎士訓練", chooseRider: "選擇一位龍騎士", ridersFit: "這位騎士能駕馭的龍", train: "訓練", getRider: "領取騎士", trainText: "完成所有訓練就能得到龍騎士，讓你的龍更強！", recovered: "恢復時間", recoverNow: "立即恢復",
		taming: "馴龍", putRider: "請讓一位騎士進入這座建築", putDragon: "請讓一條龍進入這座建築", takeOut: "帶出", ride: "騎上龍", rideNeeds: "騎士與龍都要進入這座建築，結合後的龍會更強。", rideReady: "點「騎上龍」，讓騎士騎到龍背上。", rideWrong: "這位騎士不能駕馭這條龍，請到騎士學院查看哪些龍適合他。", gains: "龍的提升：", obtain: "你將得到：",
		temple: "至尊巴哈姆特神殿", templeText: "完成所有步驟就能喚醒至尊巴哈姆特！步驟可依任意順序進行，每一步需要 48 小時。", templeDone: "點按鈕領取至尊巴哈姆特！", offer: "獻上", sacrifice: "獻祭", nextStep: "下一步：", getDragon: "領取巨龍", offered: "已獻上", missing: "你還沒有",
		darts: "每日飛鏢", dartsText: "射破氣球，贏得稀有獎品！", dartsThrow: "對準一個氣球，點一下射出飛鏢！", dartsPlay: "射飛鏢", dartsFree: "免費！", dartsExtra: "集滿所有單位就能得到額外獎品！", dartsEnd: "下週再來贏取新的獎品！", dartsNew: "新獎品：", balloon: "氣球", rename: "為你的帝國命名", ok: "確定",
		sacrificeAltar: "獻祭祭壇", sacrificeText: "獻祭單位，拿回一部分的資源", sacrificeGives: "可得到：", noVictims: "沒有可以獻祭的單位！", powerUp: "強化", losePowerUps: "這樣會失去已購買的強化，確定嗎？",
	},
	tools: "工具",
	mixResult: "合成結果的影子",
	addCash: "增加現金",
	moreCash: "取得更多現金",
	moreCashText: "這裡的現金完全免費，按下後會立刻加入。",
	yourCash: "你的現金：",
	forwards: duration => `前進 ${duration}`,
	recruitsNeeded: count => `招募 ${count} 位新朋友，就能免費得到這個單位！`,
	wonderText: (each, needed) => `每招募 ${needed} 位新朋友，人口上限就提高 ${each}！`,
	wonderSteps: (more, left) => `人口上限已提高 ${more}，還能再提高 ${left}！`,
	accepts: count => `${count} 位`,
	riderGives: (attack, life) => `這位騎士讓你的龍增加 ${attack} 攻擊與 ${life} 生命！`,
	sureToSacrifice: name => `確定要獻祭${name}嗎？`,
	buyOne: "購買",
	hallsLeft: count => `剩下 ${count} 座城鎮中心`,
	keysLeft: count => `還有 ${count} 把鑰匙`,
	gemsLeft: count => `還有 ${count} 顆寶石要啟動`,
	braziersLeft: count => `還有 ${count} 座火盆要啟動`,
	prizes: "戰利品（已放進倉庫）",
	openChest: "打開寶箱！",
	battleResult: "任務結果",
	battleWon: "你贏了！",
	battleLost: "戰鬥結束",
	collectedShort: "獲得",
	honor: points => `+${points} 榮譽`,
	unitsLost: count => `損失 ${count} 個單位`,
	noUnitsLost: "沒有損失任何單位",
	recovered: count => `${count} 個單位已康復`,
	goHome: "回到村莊",

	quest: "冒險任務",
	questCompleted: "完成！",
	showPlace: "前往地點",
	nextQuest: time => `下一個任務：${time}`,
	questWaits: "新任務已經準備好了，請重新開啟村莊。",
	treasure: "你找到了寶藏！",
	alarm: "警報！",
	alarmText: "食人妖正在攻擊你！",
	help: "救援！",

	daily: "每日獎勵",
	dailyText: "每天來玩，領取你的獎品！",
	day: number => `第 ${number} 天`,
	today: "今天",
	tomorrow: "明天",
	claimed: "已領取",
	getPrize: "領取獎品",

	rewards: { gold: "黃金", wood: "木材", stone: "石頭", food: "食物", cash: "現金", xp: "經驗值", mana: "魔力", potions: "藥水" },
	congratulations: "恭喜！",
	youWon: "你獲得了：",
	inStorage: "獎品都在你的倉庫裡！",
	openStorage: "打開倉庫",
	buyAgain: "再買一次",

	packs: count => `${count} 包`,
	packsLeft: count => `還有 ${count} 包`,
	packUnits: "裡面可能有：",
	packRest: "否則是其他任何一種單位。",
	packAny: "裡面可能是任何一種單位。",
	offer: "特別優惠",
	pickOne: "選一個：",
	pickFirst: "請先選好",
	surprise: "再加上其中一個：",

	nests: {
		dragons: { title: "龍的育成巢", take: "領取龍！", hint: "每次時間到就按「照顧」，養出強大的龍。" },
		monsters: { title: "怪物育成巢", take: "領取怪物！", hint: "每次時間到就按「照顧」，養出強大的怪物。" },
	},
	nestStart: "開始，費用",
	nestHint: "選下面的一個按鈕，就能得到蛋並開始。",
	nestEmpty: "已經沒有需要照顧的蛋或寶寶了",
	takeCare: "照顧",
	finishesIn: "完成還需",

	mixer: "靈魂混合器",
	mixerHint: "選 2 個單位，混合他們的靈魂，召喚更強的第三個單位！",
	chooseSouls: "選 2 個靈魂來混合！",
	noSoul: "沒有靈魂！",
	selectSoul: "選擇單位",
	startMixing: "開始混合",
	remaining: "剩餘時間：",

	placement: "放置",
	placingNew: "新建築",
	placingUnit: "新單位",
	placingMove: "搬移中",
	allowed: "可以放在這裡",
	notAllowed: "這裡不能放",
	waiting: "等待伺服器回應…",
	rotate: "旋轉",
	place: "放這裡",

	gained: (amount, resource) => `+${amount} ${resource}`,
	found: (name, collection, owned) => `你找到了：${name}（${collection}，${owned}）`,
	and: "、",
	refusals: {
		notFound: "找不到這個東西，它可能已經不在村莊裡了。",
		occupied: "這裡已經有別的東西了。",
		outside: "這裡不是你的土地。",
		notEnough: "資源不夠。",
		notReady: "時間還沒到，請再等一下。",
		level: "你的等級還不夠。",
		limit: "已達數量上限。",
		population: "人口已滿，請多蓋一些房屋。",
		full: "已經滿了，沒有位置了。",
		notAllowed: "不能這樣做。",
		takenOver: "另一個視窗或 Flash 版遊戲開啟了這座村莊，所以這裡不能再操作。重新載入就能在這裡繼續玩。",
		readOnly: "現在是唯讀模式，不能變更村莊。",
		offline: "與伺服器的連線中斷了，無法確定最後一個動作有沒有成功。重新載入就能看到村莊現在的狀態。",
	},
	missingResource: resource => `${resource}不夠。`,
	takenOverTitle: "村莊已在別處開啟",
	offlineTitle: "連線中斷",
	reload: "重新載入",
};

export const en: Texts = {
	language: "en",
	unknownValue: "–",
	panel: "Settings and performance",
	fps: "Frames per second",
	slowest: "Slowest 5% of frames",
	cpu: "CPU time per frame",
	things: "Things (visible)",
	kinds: "Kinds of units and buildings",
	memory: "Picture memory (shared)",
	memoryHint: "All units of a kind share their pictures, more of them do not need more memory",
	gpu: name => `Graphics card: ${name}`,
	unknownGpu: "unknown",
	milliseconds: value => `${value} ms`,
	count: (all, visible) => `${all} (${visible})`,
	megabytes: (used, budget) => `${used} / ${budget} MB`,
	animation: "Animation",
	animations: ["Idle", "Walk", "Attack"],
	addUnits: count => `Add ${count} large units`,
	footprints: "Show footprints",
	waits: "Waiting times of the original",
	waitsHint: "For islands, arenas and the quests in the village. Without them you can play on at once.",
	islandsLeft: (left, most) => `Remaining quests: ${left}/${most}`,
	nextIsland: time => `Next quest in ${time}`,
	islandsWait: time => `Your soldiers need a rest. Next quest in ${time}`,
	budget: "Memory for pictures",
	budgetAuto: "Automatic",
	budgetValue: megabytes => `${megabytes} MB`,
	budgetHint: "With more memory, pictures have to be loaded again less often. What is on the screen is always kept.",
	loading: "Loading your Empire...",
	loaded: seconds => `Loaded in ${seconds} seconds`,
	missing: (names, more) => `, missing pictures: ${names.join(", ")}${more ? ` and ${more} more` : ""}`,
	retrying: attempt => `No connection to the server, trying again (attempt ${attempt})...`,
	errors: {
		offline: "No connection to the server. Start it with python webclient/serve.py, then reload this page.",
		noVillage: "There is no saved village. Create one in the game first, then reload this page.",
		badData: "The versions of the server and this page do not match. Reload this page. If that does not help, update both to the newest version.",
		graphics: "The browser can not start WebGL 2, so the game can not be drawn. Turn on hardware acceleration in the settings of the browser, update the browser and the graphics driver, then reload this page.",
		unknown: "There is a problem. Please try reloading. If it happens again, please report the message below.",
	},

	number: value => grouped.format(value),
	duration: duration(["d", "h", "min", "s"]),
	resources: { gold: "gold", wood: "wood", stone: "stone", food: "food", cash: "cash" },
	resourceHints: {
		gold: "Gold: Used to pay military units", wood: "Wood: Used to build basic constructions",
		stone: "Stone: Used to build defensive constructions", food: "Food: Used to feed units", cash: "Cash",
	},
	status: "Your Empire",
	noName: "Empire",
	level: level => `Level ${level}`,
	experience: (xp, next) => `XP: ${xp} / ${next}`,
	experienceShort: (xp, next) => `${xp}/${next}`,
	highestLevel: "Highest level",
	fullScreen: "Toggle Fullscreen",
	readOnly: "Read only",
	readOnlyHint: "This server does not accept changes. You can look at the village, but not build, move, collect or sell.",

	choosePlayer: "Select your Empire",
	choosePlayerHint: "Which village do you want to open?",

	close: "Close",
	cancel: "Cancel",
	build: "Build",
	shelves: { news: "News", buildings: "Buildings", decorations: "Decorations", defense: "Defense", army: "Attack", units: "Units", wonders: "Wonders" },
	groups: {
		houses: "Houses", resources: "Resources", village: "Miscellaneous", investigation: "Investigation", turrets: "Turrets", walls: "Walls", castles: "Castles", refuges: "Refuges",
		infantry: "Infantry", archers: "Archers", cavalry: "Cavalry", siege: "Siege weapons", elite: "Specials", trees: "Trees", flowers: "Flowers", flags: "Flags", statues: "Statues",
		others: "Others", wonders: "Wonders", limited: "Limited Edition", new: "New", special: "Specials", packs: "Unit Packs",
	},
	facts: {
		life: "Life", attack: "Attack", range: "Range", interval: "Attack Delay", people: "Population", speed: "Speed", xp: "XP", time: "Timer", capacity: "Capacity", discount: "Discount", healing: "Healing",
		gold: "gold", wood: "wood", stone: "stone", food: "food", cash: "cash",
	},
	canTrain: "Allows you to train:",
	xpGained: "XP GAINED:",
	exp: amount => `${amount} exp`,
	isNew: "NEW",
	limited: days => `LIMITED ${days} DAYS LEFT`,
	all: "All",
	previous: "Previous",
	next: "Next",
	cost: "COST:",
	catalogLoading: "Loading...",
	catalogError: "The store could not be loaded. Please try again.",
	catalogEmpty: "There is nothing to build at the moment.",
	retry: "Try again",
	free: "Free",
	sizeLabel: "Size",
	size: (width, height) => `${width}x${height}`,
	leftLabel: "Available",
	needsLevel: level => `Requires: Level ${level}`,
	needsMore: resource => `Not enough ${resource}`,
	limitReached: "Limit reached",

	selection: "Selection",
	life: "Life",
	attack: "Attack",
	attackDamage: "Attack Damage",
	attackDelay: "Attack Delay",
	attackRange: "Attack Range",
	limitHint: "Fill bar doing damage. When full, press bar to attack.",
	speed: "Speed",
	unitSpeed: "Unit Speed",
	earns: "Earns:",
	timer: "Timer",
	produces: (amount, resource, time) => `${amount} ${resource} every ${time}`,
	ready: "Ready to Collect!",
	readyIn: time => `Next Collection: ${time}`,
	collect: "Collect",
	move: "Move",
	sell: "Sell",
	selected: count => `${count} selected`,
	walkHint: "Click on the desired place of the map to move there",
	sellQuestion: (amount, resource) => `Do you really want to sell this for ${amount} ${resource}?`,
	sellNothing: "Do you really want to sell this? You will not get anything for it!",
	yes: "YES",
	no: "NO",

	population: "Population",
	populationHint: "Population: Build houses for having more units",
	capacity: (inside, capacity) => `CAPACITY ${inside}/${capacity}`,
	callWorker: "Call a villager",
	noWorker: "There is no villager without work.",
	sendOut: name => `${name}: send out`,
	needsWorkers: "Put villagers inside to produce resources",
	needsUnits: "Select units and click on this building to put them inside",
	harvestHint: "Select a villager and click this resource to harvest it",
	open: "Open",

	selectTime: "Select Time",
	timeNames: resource => [`Some ${resource}`, resource.charAt(0).toUpperCase() + resource.slice(1), `More ${resource}`, `Lots of ${resource}`],
	time: "Time:",
	collects: "Collect:",
	select: "Select",

	helpersHint: building => `This building needs to be staffed with workers. Hire them to work in your ${building}.`,
	hire: "Hire",
	hired: "Hired",
	helpersHired: (hired, all) => `Workers ${hired}/${all}`,

	train: "TRAIN",
	inTraining: count => `${count} in training`,
	speedUp: "SPEED UP",
	cancelTraining: "Cancel the last one",
	fullQueue: "The training queue is full.",
	fullPopulation: "You can't accommodate more population. Build more houses.",

	upgrade: "Upgrade",
	upgradeQuestion: name => `Upgrade to ${name}?`,
	upgradeLevel: level => `You need to be level ${level} to upgrade this building.`,

	store: "Put in storage",
	storage: "Storage",
	storageEmpty: "Your storage is empty.",
	fromStorage: "From storage",
	unitStorage: "Unit Warehouse",
	unitStorageHint: "Store your units here and use them whenever you want",
	unitStorageEmpty: "Click on a unit on your map and click on the warehouse to store it.",
	slotsUsed: "SLOTS USED:",
	slotsEmpty: "EMPTY SLOTS:",
	useUnit: "USE UNIT",

	expand: "Expand",
	expandHint: "Click on a sign to expand your Town",
	expandWith: piece => `Buy your ${piece} expansion with:`,
	landForCash: "You need more neighbors to buy this with gold.",
	noLand: "There is no more land to buy.",
	landNames: [
		["Far North", "Far Northeast 1", "Far Northeast 2", "Far East"], ["Far Northwest 1", "North", "Northeast", "East"],
		["Far Northwest 2", "Northwest", "Center", "Southeast"], ["Far West", "West", "Southwest", "South"],
	],
	landNumber: number => `number ${number}`,

	market: "Market",
	buy: "Buy",
	tradesLeft: "Trades left today:",
	marketEmpty: "Market resources have been exhausted.",
	marketReset: time => `Prices start again in ${time}`,
	trade: (verb, amount, resource) => `${verb} ${amount} ${resource}`,

	levelTitle: level => `LEVEL ${level}!`,
	rank: name => `You've reached ${name} rank`,
	levelReward: "LEVEL REWARD",
	unlocked: "UNLOCKED!",
	ok: "OK",

	needsAnimals: "Put animals inside to produce food",
	breedHint: "Put a pair of the same animal to make them breed",
	catchHint: "Send a unit to catch it",
	enlarge: "One more slot",

	goals: "Goals",
	goalInfo: "Goal INFO",
	spellbook: "Spellbook", openBook: "Open Book", castSpell: "Cast spell", selectSpell: "Select a spell", cancelSpell: "Cancel casting", noSpells: "No spells learned yet",
	manaPoints: "Your mana points", manaCost: "Mana cost", buyMana: "Buy mana", manaBank: "Wizard's Resources Bank", manaHint: "Get some mana\nto unleash your power!", buyNow: "Buy NOW!", spellCost: "Cost",
	unlockAt: "unlock at level", learnSpell: "Learn this spell:", spellLearned: "You know this spell", page: (page, of) => `page ${page} / ${of}`,
	spellUses: count => `Used ${count} times`, spellHelp: (second, third) => `Spells get stronger the more you use them: the second star comes after ${second} times, the third one after ${third}.`,
	spellStates: { learned: "learned", available: "available", locked: "locked" },
	spell: { area: "Area", damage: "Damage", freezes: "Freeze Time", heals: "Life", life: "Life", lasts: "Lasts", less: "DMG reduction", once: "At once", seconds: count => `${count}s`, infects: count => `infects ${count} nearby` },
	newGoal: "New Mission!",
	impossible: "Not possible in this version yet",
	units: "Units",
	unitsHint: "All your units on the map",
	unitsOnMap: "Units on the map",
	collections: "Units",
	collected: (count, all) => `Obtained: ${count} / ${all}. Units you buy here go to your storage.`,
	collectionDone: "Completed",
	collectionsError: "The units could not be loaded. Please try again.",
	pieces: "Collections",
	piecesShort: "Collect",
	piecesHint: "Enemies, trees and stones can leave pieces. Five different ones are exchanged for the reward.",
	piecesMissing: "Some pieces are missing",
	piecesError: "The collections could not be loaded. Please try again.",
	noPieces: "Trolls can not collect anything.",
	unknownPiece: "Not found yet",
	onlyOne: "You can only have one of this unit.",
	completeFor: "Complete for",
	getReward: "Reward",
	noUnits: "You have no units outside of buildings.",
	mouse: "Mouse",
	fastCollect: "Fast Collect",
	remove: "Remove",
	multiTool: "Multi Tool",
	world: "World",
	tourney: "Tourney",
	pvp: "Pvp",
	quests: "Quests",
	gifts: "Gift",
	squareTool: "Square Tool",
	squareToolHint: "Drag a box around units (space key)",
	progress: "Progress",
	reward: "Reward",
	complete: "COMPLETE",
	goalDone: title => `MISSION ${title} COMPLETED!`,
	goalsDone: count => `${count} MISSIONS COMPLETED!`,
	goalReward: reward => `${reward} reward`,

	stars: count => count === 1 ? "1 star" : `${count} stars`,
	enterIsle: "Enter Now",
	isleLater: "Coming soon",
	isleLocked: "You have not unlocked this mission yet!",
	islandsError: "The islands could not be loaded.",
	towns: "Towns",
	raid: {
		title: "Player vs Player", army: "Your army", rivals: "Choose a rival", log: "Attack log", choose: "Choose rival", look: "Spy", search: "Search enemy", next: "Find next", attack: "Attack",
		rules: "The whole army goes, for 7 minutes. Destroy town halls and the buildings that make resources to steal them.", practice: "An attack from a sandbox is only practice: nobody wins or loses anything.",
		ownShield: "You have a shield. An attack ends it.", hasShield: "Has a shield", nobody: "There is nobody to attack.", noAttacks: "Nobody has attacked you yet.",
		wasWon: "You defended your village.", wasLost: "You were defeated.", error: "The rivals could not be loaded.", toSteal: "What you can steal", stolen: "Stolen resources", time: "Time",
		endsShield: "Your shield ends if you attack. Are you sure?", retreat: "Are you sure you want to surrender? You keep what you have stolen.", end: "End PvP battle", defender: "Defender", attacker: "Attacker", lost: "You lose!",
		nothingWon: "This was practice: nobody has won or lost anything.", types: { save: "Your save", sandbox: "Sandbox", preset: "Village of the game" }, damage: percent => `Damage ${percent}%`,
	},
	sandbox: {
		title: "Sandbox", here: "You are in a sandbox", tag: "Sandbox", unlimited: "∞",
		intro: "A sandbox is a separate village: building costs nothing, and units are placed directly.",
		rules: "Everything is free here, for up to 175 people. There are no goals and no XP.",
		fresh: "New sandbox", empty: "Empty sandbox", emptyHint: "Only a town hall. You choose the level.",
		copy: "Copy this village", copyHint: "A sandbox that looks like this village. The village itself does not change.",
		keep: "Save as a village", keepHint: "A new normal village with this map, these units and this level. Goals and resources start again. The sandbox stays.",
		other: "Other village", otherHint: "Back to the list of your villages.",
		name: "Name", nameRule: "The name needs 3 to 16 letters or numbers.", levelRule: "The level has to be from 1 to 100.", setLevel: "Apply", create: "Create", failed: "It could not be created.", find: "Find",
	},
	selectTown: "SELECT TOWN",
	races: { humans: "Human Empire", trolls: "Troll Empire" },
	travel: "Travel",
	townHere: "You are here",
	townLevel: level => `Level ${level}`,
	unlockTown: "Unlock",
	unlockTownHint: "The second town has its own level, resources and army. Cash is shared.",
	starLocked: stars => `Complete the quest with ${stars} to unlock`,
	difficulty: "Difficulty",
	isleRule: "60% of the units that fall will recover, the others are lost. Nothing happens to your village.",
	unitsChosen: count => `${count} units`,
	everybody: "All",
	nobody: "None",
	allOrNone: "all or none",
	fewer: "Fewer",
	more: "More",
	fewUnits: "Less than 20 units, be careful!",
	noArmy: "You must choose at least 1 unit",
	startBattle: "Start Battle",
	back: "Back",
	retreat: "Withdraw",
	allies: "Neighbors",
	addAlly: "Add ally",
	addAllyHint: "Every other village on this server is your ally. Create a new one to get more.",
	allyBack: "Previous neighbor",
	allyOn: "Next neighbor",
	alliesBack: "Previous neighbors",
	alliesOn: "Next neighbors",
	levelWord: "Level",
	visit: "Visit",
	assist: "ASSIST!",
	backToTown: "Back to my town",
	assistsLeft: count => `${count} assists left`,
	noAssists: "No more assists available! Come back tomorrow!",
	someAlly: "An ally",
	wantsToHelp: count => `Wants to help you! (buildings: ${count})`,
	accept: "Accept",
	selectAll: "Select all units",
	selectSpecials: "Select special and strong units",
	retreatText: "Do you want to finalize the battle?",
	teamRule: most => `Only ${most} units can go to this island, and only a few of some kinds.`,
	teamGods: count => count === "1" ? "The team needs a god or a colossus" : `The team needs ${count} gods or colossi`,
	godsChosen: count => `Gods or colossi: ${count}`,
	enemiesAlive: count => count === "1" ? "1 enemy alive" : `${count} enemies alive`,
	arenas: "Survival",
	buyLife: "Buy life for",
	nextLife: time => `Next life in ${time}`,
	lives: count => `${count} lives`,
	noLife: "No lives left",
	bestTime: time => `Best time: ${time}`,
	surviveAndWin: "SURVIVE AND WIN",
	minutes: count => `${count} min.`,
	survivalTime: "Survival time",
	killed: "Killed",
	relicAttacked: "ENEMIES ARE ATTACKING YOUR RELIC!!!",
	relicLost: "YOUR RELIC HAS BEEN DESTROYED!!!",
	bossComes: number => `BOSS ${number} IS COMING!!!`,
	waveComes: number => `ENEMY WAVE ${number} IS COMING!!!`,
	leaveArena: "Are you sure you want to exit the survival map?",
	arenaWon: "Good Job!!",
	arenaLost: "Try it again",
	arenaTime: "Your survival time was",
	arenaPrize: "You win a prize!",
	newRecord: "New best time!",
	forge: "Hell's Forge Island",
	forgeText: "Forge the magma sword with the infernal objects while you get its dragons",
	forgeIslands: "Go Quests",
	forgeHammer: "Forge",
	forgeTake: "Get",
	forgeAll: "Buy Now",
	house: {
		graveyard: "Graveyard", noDead: "You have no dead units!", potions: "Available potions", resurrect: "Resurrect for", altar: "Altar of Heroes", altarText: "This building allows you to invoke powerful heroes", getHero: "Get Hero!",
		fallen: "Heroes' Graveyard", fallenText: "This building allows you to revive your dead heroes", time: "Time Machine", timeText: "Click on a button below to move forwards in time!", buy: "Buy", use: "Use", cost: "Cost:", youHave: "You have:",
		themes: "Theme Selector", unlock: "Unlock", apply: "Apply", chosen: "In use",
		recruits: "Recruitment", recruitsNone: "Recruit has no prizes!", recruitsReady: "All your new recruits are ready! Get your reward!", recruitsWait: "Wait for a higher level, or recruit all the previous units!", getReward: "Get reward", villager: "Villager", friend: "Get a friend!", hireFriend: "Recruit!",
		wonder: "Recruitment", wonderDone: "Nice job! You've already reached the maximum population limit increase!", knights: "Allies Building", knightsText: "Fill all positions, and the knights of your allies will join your army!", callKnights: "Call the knights",
		allies: "Allies Market", alliesText: "Every filled position will give you more of the selected resource. Remember that workers go home when the job is done.", alliesChoose: "Select the resource that your allies bring", earns: "Earns:", collectIn: "Collect in:", collectNow: "Collect", changeGoods: "Change resource",
		table: "Round Table", tableText: "The more knights come, the better the reward you'll obtain.", tableRewards: "Table of Rewards:", hero: "Hero",
		riders: "Dragon Rider Training", chooseRider: "Select a Dragon Rider", ridersFit: "Dragons for this rider", train: "Train", getRider: "Get rider", trainText: "Complete all the steps of the training to get the Dragon Rider and be able to upgrade your Dragon!", recovered: "Recovered in", recoverNow: "Recover Now",
		taming: "Dragon Taming", putRider: "Put a rider in this building", putDragon: "Put a dragon in this building", takeOut: "Take out", ride: "Ride the Dragon", rideNeeds: "To mount a dragon with a rider, you have to put both units into this building. You will obtain the dragon with more power.", rideReady: "Click on 'Ride the Dragon' to mount the dragon with the rider.", rideWrong: "Your rider cannot mount this dragon. Check in the Rider Academy which dragons are a good match for him.", gains: "Dragon gains:", obtain: "You will obtain:",
		temple: "Supreme Bahamut Dragon Temple", templeText: "Complete all steps to unleash the Supreme Bahamut Dragon, in the order you wish. Each step takes 48h.", templeDone: "Click the button to get the Supreme Bahamut Dragon!!", offer: "Offering", sacrifice: "Sacrifice", nextStep: "Next Step in:", getDragon: "Get Dragon", offered: "Already offered!", missing: "You don't have it yet",
		darts: "Darts", dartsText: "Pop the balloons and win amazing RARE prizes!", dartsThrow: "Point a balloon and click to throw the dart!", dartsPlay: "Play", dartsFree: "FREE!", dartsExtra: "Collect all units to get the Bonus Reward!", dartsEnd: "Come back next week for new prizes!", dartsNew: "New prizes in:", balloon: "Balloon", rename: "Name your empire", ok: "OK",
		sacrificeAltar: "Sacrifice Altar", sacrificeText: "Sacrifice a unit and obtain some resources back", sacrificeGives: "Earns:", noVictims: "There is no unit to sacrifice!", powerUp: "Powerup", losePowerUps: "You will lose your powerups. Are you sure?",
	},
	tools: "Tools",
	mixResult: "Shadow of the new unit",
	addCash: "Add Cash",
	moreCash: "Get More Cash",
	moreCashText: "Cash is free here, you get it at once.",
	yourCash: "Your cash:",
	forwards: duration => `Forwards ${duration}`,
	recruitsNeeded: count => count === "1" ? "Invite a NEW friend to get this unit for FREE!" : `Invite ${count} NEW friends to get this unit for FREE!`,
	wonderText: (each, needed) => `Increase your population limit by ${each} each time you hire ${needed} new friends!`,
	wonderSteps: (more, left) => `You have already increased your population limit by +${more}. Still can increase it by +${left}!`,
	accepts: count => `${count} accepts`,
	riderGives: (attack, life) => `This rider gives your dragon additional ${attack} attack and ${life} health!`,
	sureToSacrifice: name => `Are you sure you want sacrifice the ${name}?`,
	buyOne: "Buy",
	hallsLeft: count => count === "1" ? "1 town hall left" : `${count} town halls left`,
	keysLeft: count => count === "1" ? "1 key left" : `${count} keys left`,
	gemsLeft: count => count === "1" ? "1 gem to activate" : `${count} gems to activate`,
	braziersLeft: count => count === "1" ? "1 brazier to activate" : `${count} braziers to activate`,
	prizes: "Your prizes (in the storage)",
	openChest: "Open the chest!",
	battleResult: "Quest Result",
	battleWon: "You win!",
	battleLost: "You haven't finished yet!",
	collectedShort: "COLLECTED",
	honor: points => `+${points} honor`,
	unitsLost: count => `Your units lost: ${count}`,
	noUnitsLost: "No units lost",
	recovered: count => `Units recovered: ${count}`,
	goHome: "Back to the village",

	quest: "Quest",
	questCompleted: "COMPLETED!",
	showPlace: "Show me",
	nextQuest: time => `Next quest in ${time}`,
	questWaits: "A new quest is ready. Open the village again to begin.",
	treasure: "You found the treasure!",
	alarm: "ALERT!",
	alarmText: "The Trolls are attacking you!",
	help: "HELP!",

	daily: "Daily Bonus",
	dailyText: "Play every day and reclaim your prize!",
	day: number => `Day ${number}`,
	today: "Today",
	tomorrow: "Tomorrow",
	claimed: "Claimed",
	getPrize: "Get Prize",

	rewards: { gold: "gold", wood: "wood", stone: "stone", food: "food", cash: "cash", xp: "XP", mana: "mana", potions: "potions" },
	congratulations: "Congratulations!",
	youWon: "You won:",
	inStorage: "You will find your prizes in your storage!",
	openStorage: "Open storage",
	buyAgain: "Buy again",

	packs: count => count === 1 ? "1 Pack" : `${count} Packs`,
	packsLeft: count => `${count} left`,
	packUnits: "What can be inside:",
	packRest: "Otherwise it is any other unit.",
	packAny: "Any unit can be inside.",
	offer: "Special Offer",
	pickOne: "Choose one:",
	pickFirst: "Choose first",
	surprise: "And one of these:",

	nests: {
		dragons: { title: "Dragon Breeding Nest", take: "Get Dragon!", hint: "Press \"take care\" every time to get a powerful dragon." },
		monsters: { title: "Monster Breeding Nest", take: "Get Monster!", hint: "Press \"take care\" every time to get a powerful monster." },
	},
	nestStart: "Start. Cost:",
	nestHint: "To get eggs and start select a button below.",
	nestEmpty: "NO MORE EGGS OR BABIES TO TAKE CARE",
	takeCare: "Take care",
	finishesIn: "Finishes in",

	mixer: "SOUL MIXER",
	mixerHint: "Choose wisely 2 units, mix their souls and summon a third, stronger unit!",
	chooseSouls: "Choose 2 souls to mix'em up!",
	noSoul: "No Soul!",
	selectSoul: "SELECT UNIT",
	startMixing: "START MIXING",
	remaining: "Remaining time:",

	placement: "Placing",
	placingNew: "New building",
	placingUnit: "New unit",
	placingMove: "Moving",
	allowed: "It can be placed here",
	notAllowed: "It can not be placed here",
	waiting: "Waiting for the server...",
	rotate: "Rotate",
	place: "Place",

	gained: (amount, resource) => `+${amount} ${resource}`,
	found: (name, collection, owned) => `You found: ${name} (${collection}, ${owned})`,
	and: ", ",
	refusals: {
		notFound: "This is not there any more.",
		occupied: "There is something else in the way.",
		outside: "This is not your land.",
		notEnough: "You don't have enough resources!",
		notReady: "Not ready yet!",
		level: "Your level is too low.",
		limit: "You can't have more of this.",
		population: "You can't accommodate more population. Build more houses.",
		full: "There is no more room.",
		notAllowed: "This is not possible.",
		takenOver: "This village was opened in another window or in the Flash game, so nothing can be done here any more. Reload to keep playing here!",
		readOnly: "Read only: this village can not be changed.",
		offline: "The connection with the server was lost! It is not known if the last action worked. Reload to see your village as it is now and keep playing!",
	},
	missingResource: resource => `You don't have enough ${resource}!`,
	takenOverTitle: "Opened somewhere else",
	offlineTitle: "Connection lost",
	reload: "Reload",
};

/** The only place that decides about the language. */
export const texts: Texts = en;
