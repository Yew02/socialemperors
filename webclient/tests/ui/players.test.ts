// @vitest-environment jsdom
import { afterEach, beforeEach, expect, test } from "vitest";
import { EVIL, press, setup } from "./fakeWorld.ts";

const PLAYERS = [{ id: "a", name: EVIL, level: 1, sandbox: false }, { id: "b", name: "Arthur", level: 1200, sandbox: true }, { id: "c", name: "", level: 3, sandbox: false }];
let t: ReturnType<typeof setup>;
beforeEach(() => { t = setup(); });
afterEach(() => { t.ui.destroy(); t.parent.remove(); });

test("choose a village with the keyboard", async () => {
	t.ui.showMessage({ type: "loading" });
	const chosen = t.ui.choosePlayer(PLAYERS);
	expect(t.text(".ui-status")).toBe("");
	const choices = t.buttons("[role=dialog]");
	expect(choices.map(b => b.textContent)).toEqual([`${EVIL}Level 1`, "ArthurSandboxLevel 1,200", "EmpireLevel 3", "New sandbox"]);
	expect(t.parent.querySelector("img[src=x]")).toBeNull();
	expect(document.activeElement).toBe(choices[0]);
	press(choices[0]!, "Escape");
	expect(t.dialog()).not.toBeNull();	// something has to be chosen
	press(choices[0]!, "ArrowUp");
	expect(document.activeElement).toBe(choices[2]);
	press(choices[2]!, "ArrowDown");
	press(choices[0]!, "ArrowDown");
	(document.activeElement as HTMLElement).click();
	choices[2]!.click();	// too late
	expect(await chosen).toBe("b");
	expect(t.dialog()).toBeNull();
	expect(t.text(".ui-status")).toBe("Loading your Empire...");
});
