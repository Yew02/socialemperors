// Every text the player sees, in Traditional Chinese (Taiwan). Another language is another object of type Texts.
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
}

export const zhTW: Texts = {
	language: "zh-Hant-TW",
	unknownValue: "–",
	panel: "狀態與設定",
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
};
