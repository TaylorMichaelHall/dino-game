// Paint once at the scene's pixel resolution. Separate planes let the camera
// move past the jungle faster than the distant mountains during the opening.
export function context2D(canvas: HTMLCanvasElement) {
	const ctx = canvas.getContext("2d");
	if (!ctx) throw new Error("Canvas 2D unavailable");
	return ctx;
}
export function landscape(
	w: number,
	h: number,
	sun: number,
	ground: number,
	foot: number,
) {
	const sky = document.createElement("canvas");
	sky.width = w;
	sky.height = h;
	const jungle = sky.cloneNode() as HTMLCanvasElement;
	let c = context2D(sky);
	let seed = 417;
	const rand = () => {
		seed = (seed * 16807) % 2147483647;
		return seed / 2147483647;
	};
	function box(
		x: number,
		y: number,
		width: number,
		height: number,
		color: string,
	) {
		c.fillStyle = color;
		c.fillRect(
			Math.floor(x),
			Math.floor(y),
			Math.ceil(width),
			Math.ceil(height),
		);
	}
	function disk(x: number, y: number, r: number, color: string) {
		for (let i = -r; i <= r; i++) {
			const span = Math.round(Math.sqrt(r * r - i * i));
			box(x - span, y + i, span * 2 + 1, 1, color);
		}
	}
	const horizon = ground - 18;
	const grad = c.createLinearGradient(0, 0, 0, horizon);
	["#211d4c", "#694083", "#ce597b", "#ff8c56", "#ffd879"].forEach(
		(color, i) => {
			grad.addColorStop(i / 4, color);
		},
	);
	c.fillStyle = grad;
	c.fillRect(0, 0, w, h);
	for (let i = 0; i < w / 3; i++)
		box(rand() * w, rand() * horizon * 0.48, 1, 1, "#fff1c580");
	const r = Math.round(Math.min(w * 0.19, h * 0.17));
	const y = horizon - r - 11;
	const halo = c.createRadialGradient(sun, y, r, sun, y, 3 * r);
	halo.addColorStop(0, "#ffda6599");
	halo.addColorStop(1, "#ff854400");
	c.fillStyle = halo;
	c.fillRect(0, 0, w, h);
	disk(sun, y, r, "#fff6ad");
	for (let i = 0; i < w / 12; i++) {
		const x = rand() * w,
			cy = horizon * (0.2 + rand() * 0.72);
		const color = cy < horizon * 0.51 ? "#ac5585" : "#ff9962";
		for (let j = 0; j < 8; j++) {
			const size = Math.floor(rand() * 10) + 2;
			box(x + rand() * 45, cy - size * 0.6, size * 2, size * 0.6, color);
		}
		box(x - 6, cy, 64, 1, cy < horizon * 0.51 ? "#f07986" : "#ffcd73");
	}
	// A stepped mountain profile, then successively darker tree lines.
	for (const [i, color] of [
		"#c35a68",
		"#823e62",
		"#4c3257",
		"#232844",
	].entries()) {
		let noise = 0;
		for (let x = 0; x < w; x++) {
			noise = noise * 0.93 + rand() * 3 - 1.5;
			const ridge =
				horizon -
				27 +
				i * 11 +
				Math.sin(x * 0.037 + i * 5) * 10 +
				Math.cos(x * 0.085 + i) * 4 +
				noise;
			box(x, ridge, 1, h - ridge, color);
			if (i > 0 && rand() < 0.24)
				disk(x, Math.round(ridge), Math.floor(rand() * 5) + 1, color);
		}
	}
	const water = c.createLinearGradient(0, horizon, 0, h);
	water.addColorStop(0, "#ed8373");
	water.addColorStop(0.46, "#693e68");
	water.addColorStop(1, "#192542");
	c.fillStyle = water;
	c.fillRect(0, horizon, w, h - horizon);
	for (let i = 0; i < w * 2; i++) {
		const x = rand() * w;
		box(
			x,
			horizon + rand() * (h - horizon),
			rand() * 15 + 1,
			1,
			Math.abs(x - sun) < rand() * r ? "#ffda83" : "#492c6055",
		);
	}
	c = context2D(jungle);
	function palm(
		x: number,
		y: number,
		size: number,
		dir: number,
		color: string,
	) {
		for (let i = 0; i < h - y; i++)
			box(x - ((dir * i * i) / size) * 0.16, y + i, 2 + i * 0.065, 1, color);
		for (let j = -3; j <= 3; j++) {
			const reach = size * Math.sin(j * 0.57 + 0.18) * dir;
			for (let i = 0; i < 50; i++) {
				const t = i / 50;
				const px = x + reach * t,
					py = y + size * (t * t * 0.83 - t * (1.57 - Math.abs(j) * 0.32));
				box(
					px,
					py,
					2,
					1 + Math.sin(t * Math.PI) * size * (0.11 + rand() * 0.17),
					color,
				);
			}
		}
	}
	for (const side of [-1, 1]) {
		for (let i = 0; i < 14; i++)
			palm(
				(side === 1 ? 0 : w) + side * rand() * w * 0.26,
				horizon - 15 + rand() * 48,
				10 + rand() * 24,
				side,
				"#18233c",
			);
	}
	const edge = foot - Math.min(w * 0.12, 48);
	for (let x = edge; x < w; x++) {
		const top = ground + Math.floor(Math.sin(x * 0.12) * 1.2);
		box(x, top, 1, h, "#14172d");
		if (rand() < 0.18) box(x, top + 4, rand() * 11, rand() * 38, "#34223e");
		box(x, top, 1, rand() * 5 + 3, "#71334b");
		box(x, top - 1, 1, rand() * 3 + 1, "#de694c");
		if (rand() < 0.35) box(x, top - rand() * 5, 1, 5, "#54243b");
	}
	for (let i = 0; i < 11; i++)
		box(edge + Math.floor(i / 2) * 6, ground + i * 8, 13, 9, "#41213b");
	palm(10, h * 0.39, 64, 1, "#10162d");
	palm(w - 11, h * 0.24, 68, -1, "#11152b");
	palm(w - 17, h * 0.48, 41, -1, "#171833");
	// Broad fern fronds framing the bottom edge.
	for (let j = 0; j < 2; j++) {
		for (let x = 0; x < w; x += 3) {
			const len =
				(8 + rand() * 31) *
				(1.7 - Math.sin((Math.PI * x) / w)) *
				(1 - j * 0.27);
			const lean = rand() * 1.8 - 0.9;
			for (let i = 0; i < len; i++) {
				const thick = Math.sin((Math.PI * i) / len) * len * 0.15;
				box(
					x + lean * i - thick / 2,
					h - i - 1,
					thick + 1,
					2,
					j ? "#090f20" : "#142137",
				);
			}
		}
	}
	return { sky, jungle };
}
