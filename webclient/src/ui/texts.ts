// Every text the player sees, in Traditional Chinese (Taiwan). Another language is another object of type Texts.
import type { CatalogEntry, Refusal, Resource } from "../game/types.ts";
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
	/** Rounded up to whole seconds, only the two largest units. */
	readonly duration: (seconds: number) => string;
	readonly resources: Readonly<Record<Resource, string>>;
	readonly amount: (amount: string, resource: string) => string;
	readonly status: string;
	readonly noName: string;
	readonly level: (level: string) => string;
	readonly experience: (xp: string, next: string) => string;
	readonly highestLevel: string;
	readonly readOnly: string;
	readonly readOnlyHint: string;

	readonly choosePlayer: string;
	readonly choosePlayerHint: string;

	readonly close: string;
	readonly cancel: string;
	readonly build: string;
	readonly categories: Readonly<Record<CatalogEntry["category"], string>>;
	readonly catalogLoading: string;
	readonly catalogError: string;
	readonly catalogEmpty: string;
	readonly retry: string;
	readonly free: string;
	readonly size: (width: number, height: number) => string;
	readonly left: (count: string) => string;
	readonly needsLevel: (level: string) => string;
	readonly needsMore: (amount: string, resource: string) => string;
	readonly limitReached: string;

	readonly selection: string;
	readonly life: string;
	readonly attack: string;
	readonly produces: (amount: string, resource: string, time: string) => string;
	readonly ready: string;
	readonly readyIn: (time: string) => string;
	readonly collect: string;
	readonly move: string;
	readonly sell: string;
	readonly selected: (count: string) => string;
	readonly walkHint: string;
	readonly sellQuestion: (name: string) => string;
	readonly sellGain: (amount: string, resource: string) => string;
	readonly sellNothing: string;
	readonly sellFinal: string;

	readonly placement: string;
	readonly placingNew: string;
	readonly placingMove: string;
	readonly allowed: string;
	readonly notAllowed: string;
	readonly waiting: string;
	readonly rotate: string;
	readonly place: string;

	readonly gained: (amount: string, resource: string) => string;
	readonly and: string;
	readonly refusals: Readonly<Record<Refusal, string>>;
	readonly missingResource: (resource: string) => string;
	readonly takenOverTitle: string;
	readonly offlineTitle: string;
	readonly reload: string;
}

const UNITS = [[86400, "天"], [3600, "小時"], [60, "分"], [1, "秒"]] as const;
function duration(seconds: number) {
	const total = Math.max(0, Math.ceil(seconds));
	const first = UNITS.findIndex(([size]) => total >= size);
	if (first < 0) return "0 秒";
	return UNITS.slice(first, first + 2)
		.map(([size, name], i) => [Math.floor(i ? total % UNITS[first]![0] / size : total / size), name] as const)
		.filter(([count]) => count > 0)
		.map(([count, name]) => `${count} ${name}`)
		.join(" ");
}

const grouped = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 0 });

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
	duration,
	resources: { gold: "金幣", wood: "木材", stone: "石頭", food: "食物", cash: "現金" },
	amount: (amount, resource) => `${amount} ${resource}`,
	status: "村莊狀態",
	noName: "村莊",
	level: level => `等級 ${level}`,
	experience: (xp, next) => `經驗值 ${xp} / ${next}`,
	highestLevel: "已達最高等級",
	readOnly: "唯讀",
	readOnlyHint: "這個伺服器不接受變更，所以只能觀看村莊，不能建造、搬移、收集或出售。",

	choosePlayer: "選擇村莊",
	choosePlayerHint: "你想開啟哪一座村莊？",

	close: "關閉",
	cancel: "取消",
	build: "建造",
	categories: { houses: "房屋", resources: "資源", village: "村莊", army: "軍事", defense: "防禦", decorations: "裝飾", other: "其他" },
	catalogLoading: "正在載入商店…",
	catalogError: "無法載入商店，請再試一次。",
	catalogEmpty: "目前沒有可以建造的東西。",
	retry: "再試一次",
	free: "免費",
	size: (width, height) => `佔地 ${width} × ${height}`,
	left: count => `還能蓋 ${count} 個`,
	needsLevel: level => `需要等級 ${level}`,
	needsMore: (amount, resource) => `還缺 ${amount} ${resource}`,
	limitReached: "已達數量上限",

	selection: "選取的東西",
	life: "生命",
	attack: "攻擊",
	produces: (amount, resource, time) => `每 ${time}產出 ${amount} ${resource}`,
	ready: "可以收集",
	readyIn: time => `${time}後可以收集`,
	collect: "收集",
	move: "搬移",
	sell: "出售",
	selected: count => `已選取 ${count} 個`,
	walkHint: "點一下地面，就會走過去",
	sellQuestion: name => `要出售 ${name} 嗎？`,
	sellGain: (amount, resource) => `你會得到 ${amount} ${resource}。`,
	sellNothing: "你不會得到任何東西。",
	sellFinal: "出售後無法復原。",

	placement: "放置",
	placingNew: "新建築",
	placingMove: "搬移中",
	allowed: "可以放在這裡",
	notAllowed: "這裡不能放",
	waiting: "等待伺服器回應…",
	rotate: "旋轉",
	place: "放這裡",

	gained: (amount, resource) => `+${amount} ${resource}`,
	and: "、",
	refusals: {
		notFound: "找不到這個東西，它可能已經不在村莊裡了。",
		occupied: "這裡已經有別的東西了。",
		outside: "這裡不是你的土地。",
		notEnough: "資源不夠。",
		notReady: "還不能收集，請再等一下。",
		level: "你的等級還不夠。",
		limit: "這種建築已達數量上限。",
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
