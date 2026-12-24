import { expect, test } from "vitest";
import { cardName, defaultBudget, isDedicated } from "../../src/render/graphicsCard.ts";

const angle = (vendor: string, name: string) => `ANGLE (${vendor}, ${name} (0x00001234) Direct3D11 vs_5_0 ps_5_0, D3D11)`;

test.each([
	angle("NVIDIA", "NVIDIA GeForce RTX 3050 Laptop GPU"),
	angle("NVIDIA", "NVIDIA Quadro P2000"),
	angle("NVIDIA", "NVIDIA RTX A2000"),
	angle("AMD", "AMD Radeon RX 6600"),
	angle("AMD", "AMD Radeon(TM) RX 6500M"),
	angle("AMD", "Radeon RX Vega 56"),
	angle("AMD", "AMD Radeon Pro WX 5100"),
	angle("AMD", "AMD Radeon PRO W6600"),
	angle("Intel", "Intel(R) Arc(TM) A770 Graphics"),
	angle("Intel", "Intel(R) Arc(TM) B580 Graphics"),
	angle("Intel", "Intel(R) Arc(TM) Pro A40 Graphics"),
	"ANGLE (NVIDIA, NVIDIA GeForce GTX 980 Direct3D11 vs_5_0 ps_5_0), or similar",
	"NVIDIA GeForce GTX 1060 6GB/PCIe/SSE2",
	"AMD Radeon RX 6600 (radeonsi, navi23, LLVM 15.0.7, DRM 3.49)",
])("dedicated: %s", name => {
	expect(isDedicated(name)).toBe(true);
	expect(defaultBudget(name)).toBe(1536e6);
});

test.each([
	angle("AMD", "AMD Radeon(TM) Graphics"),
	angle("AMD", "AMD Radeon(TM) Pro Graphics"),
	angle("AMD", "AMD Radeon(TM) Vega 8 Graphics"),
	angle("AMD", "AMD Radeon(TM) RX Vega 10 Graphics"),
	angle("AMD", "AMD Radeon 780M Graphics"),
	angle("Intel", "Intel(R) UHD Graphics 620"),
	angle("Intel", "Intel(R) Iris(R) Xe Graphics"),
	angle("Intel", "Intel(R) Arc(TM) Graphics"),
	angle("Intel", "Intel(R) Arc(TM) 140V GPU (16GB)"),
	"ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)",
	"ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)",
	"AMD Radeon Graphics (radeonsi, renoir, LLVM 15.0.7)",
	"Mali-G78",
	"",
])("integrated or unknown: %s", name => {
	expect(isDedicated(name)).toBe(false);
	expect(defaultBudget(name)).toBe(512e6);
});

test("readable name", () => {
	expect(cardName(angle("NVIDIA", "NVIDIA GeForce RTX 3050 Laptop GPU"))).toBe("NVIDIA GeForce RTX 3050 Laptop GPU");
	expect(cardName("ANGLE (AMD, AMD Radeon(TM) Graphics Direct3D11 vs_5_0 ps_5_0, D3D11)")).toBe("AMD Radeon(TM) Graphics");
	expect(cardName("Apple GPU")).toBe("Apple GPU");
	expect(cardName("")).toBe("");
});
