/** How strongly the bodycam's lens bends the picture. Kept slight on purpose. */
export const BARREL = 0.06

/** Half the screen, scaled so that its longer side is 1. */
function frame(aspect: number) {
	const longest = Math.max(aspect, 1)
	const across = aspect / longest
	const up = 1 / longest
	// How much the lens magnifies the centre to keep the corners filled.
	const zoom = 1 + BARREL * (across * across + up * up)
	return { across, up, zoom }
}

/**
 * Where a point of the flat render appears once the lens has bent it. Both use
 * -1 to 1 across the screen. This inverts the mapping in the film shader.
 */
export function bend(x: number, y: number, aspect: number) {
	const { across, up, zoom } = frame(aspect)
	const flat = Math.hypot(x * across, y * up)
	if (!flat) return { x, y }
	const goal = flat * zoom
	// The curve only steepens, so Newton's method settles from above.
	let bent = goal
	for (let i = 0; i < 12; i++)
		bent -= (bent + BARREL * bent ** 3 - goal) / (1 + 3 * BARREL * bent * bent)
	return { x: (x * bent) / flat, y: (y * bent) / flat }
}

/** Widens a vertical field of view, in degrees, to undo the lens's zoom. */
export function widen(fov: number, aspect: number) {
	const half = Math.tan((fov * Math.PI) / 360) * frame(aspect).zoom
	return (Math.atan(half) * 360) / Math.PI
}
