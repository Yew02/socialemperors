/** Collects the times of a second. */
export class FrameStats {
	fps = 0;
	slowest = 0;
	cpu = 0;
	readonly #times: number[] = [];
	#cpu = 0;

	add(elapsed: number, cpu: number) {
		this.#times.push(elapsed);
		this.#cpu += cpu;
	}

	/** Calculates the numbers and starts again. */
	finish() {
		const times = this.#times, count = times.length;
		if (!count) return;
		const total = times.reduce((a, b) => a + b, 0);
		this.fps = total > 0 ? 1000 * count / total : 0;
		this.slowest = times.sort((a, b) => a - b)[Math.floor(count * 0.95)]!;
		this.cpu = this.#cpu / count;
		times.length = this.#cpu = 0;
	}
}
