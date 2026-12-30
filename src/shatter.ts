import * as T from 'three'

/** Splits a model into sections. `at` receives a point in the model's own frame. */
export type Cut = { sections: number; at: (point: T.Vector3) => number }

const cache = new WeakMap<
	T.BufferGeometry,
	Map<Cut, (T.BufferGeometry | undefined)[]>
>()

/** Sort a merged mesh into sections. Bolts, rods and plates stay whole; only
 * parts that span much of the model, such as a fan ring, are torn through.
 */
export function shatter(geometry: T.BufferGeometry, cut: Cut) {
	const cuts = cache.get(geometry) ?? new Map()
	cache.set(geometry, cuts)
	const known = cuts.get(cut)
	if (known) return known
	const { position } = geometry.attributes
	const { index } = geometry
	const count = index?.count ?? position.count
	const vertex = (i: number) => (index ? index.getX(i) : i)
	// Join the triangles that share a corner.
	const parent: number[] = []
	const find = (i: number) => {
		while (parent[i] !== i) i = parent[i] = parent[parent[i]]
		return i
	}
	const corners = new Map<string, number>()
	const corner = new Int32Array(count)
	const point = new T.Vector3()
	for (let i = 0; i < count; i++) {
		point.fromBufferAttribute(position, vertex(i))
		const key = point
			.toArray()
			.map((n) => Math.round(n * 1e5))
			.join()
		let id = corners.get(key)
		if (id === undefined) {
			corners.set(key, (id = parent.length))
			parent.push(id)
		}
		corner[i] = id
		if (i % 3) parent[find(id)] = find(corner[i - 1])
	}
	const parts = new Map<number, T.Box3>()
	for (let i = 0; i < count; i++) {
		const id = find(corner[i])
		let bounds = parts.get(id)
		if (!bounds) parts.set(id, (bounds = new T.Box3()))
		bounds.expandByPoint(point.fromBufferAttribute(position, vertex(i)))
	}
	geometry.computeBoundingBox()
	const reach = geometry.boundingBox?.getSize(new T.Vector3()).length() ?? 0
	const section = new Map<number, number>()
	for (const [id, bounds] of parts)
		if (bounds.getSize(point).length() < reach * 0.25)
			section.set(id, cut.at(bounds.getCenter(point)))
	const names = Object.keys(geometry.attributes)
	const sizes = names.map((name) => geometry.attributes[name].itemSize)
	const read = (i: number) =>
		names.map((name, n) =>
			Array.from({ length: sizes[n] }, (_, k) =>
				geometry.attributes[name].getComponent(i, k),
			),
		)
	type Corner = ReturnType<typeof read>
	const place = names.indexOf('position')
	const spot = (corner: Corner) => new T.Vector3().fromArray(corner[place])
	const lists: Corner[][] = Array.from({ length: cut.sections }, () => [])
	/** Halve triangles that run the length of a rod until each fits a section. */
	function tear(a: Corner, b: Corner, c: Corner) {
		const [p, q, r] = [spot(a), spot(b), spot(c)]
		const sides = [p.distanceTo(q), q.distanceTo(r), r.distanceTo(p)]
		const longest = Math.max(...sides)
		if (longest < reach * 0.15) {
			lists[cut.at(p.add(q).add(r).divideScalar(3))].push(a, b, c)
			return
		}
		const half = (from: Corner, to: Corner) =>
			from.map((values, n) => values.map((v, k) => (v + to[n][k]) / 2))
		if (longest === sides[0]) {
			const m = half(a, b)
			tear(a, m, c)
			tear(m, b, c)
		} else if (longest === sides[1]) {
			const m = half(b, c)
			tear(a, b, m)
			tear(a, m, c)
		} else {
			const m = half(c, a)
			tear(a, b, m)
			tear(m, b, c)
		}
	}
	for (let i = 0; i < count; i += 3) {
		const triangle = [i, i + 1, i + 2].map((n) => read(vertex(n)))
		const whole = section.get(find(corner[i]))
		if (whole === undefined) tear(triangle[0], triangle[1], triangle[2])
		else lists[whole].push(...triangle)
	}
	const pieces = lists.map((list) => {
		if (!list.length) return
		const piece = new T.BufferGeometry()
		// Copy only this section's vertices, so its bounds are its own.
		names.forEach((name, n) =>
			piece.setAttribute(
				name,
				new T.Float32BufferAttribute(
					list.flatMap((corner) => corner[n]),
					sizes[n],
				),
			),
		)
		return piece
	})
	cuts.set(cut, pieces)
	return pieces
}

/** Do the slow sorting while loading, not on the first kill. */
export function prepare(model: T.Object3D, cut: Cut) {
	model.traverse((part) => {
		if (part instanceof T.Mesh) shatter(part.geometry, cut)
	})
}
