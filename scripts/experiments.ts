import type * as T from 'three'
import { makeAmmoCase, makeMedkit } from '../src/equipment.ts'
import { makeShotgun } from '../src/shotgun.ts'
import { SHOTGUN, type Weapon } from '../src/simulation.ts'

// Things to try in the playground. Nothing here reaches the game.
// Add an entry and it appears in the panel after the page reloads.

export type WeaponTrial = {
	name: string
	stats: Weapon
	/** Keep firing while the button is held. */
	automatic?: boolean
	/**
	 * Shown instead of the shotgun. Point it along -Z, with the muzzle at
	 * (0, 0.023, -0.86) and the top of the sights at y = 0.092.
	 */
	model?: () => T.Object3D
	/** Played instead of the shotgun's blast and pump. */
	sound?: () => void
}

export type ModelTrial = {
	name: string
	make: () => T.Object3D
	/** Move its parts. Called every frame with the time in seconds. */
	update?: (model: T.Object3D, time: number, dt: number) => void
}

/** The guns in the game. Add a new one here to try it. */
export const weapons: WeaponTrial[] = [{ name: 'Shotgun', stats: SHOTGUN }]

export const models: ModelTrial[] = [
	{ name: 'Shotgun', make: () => makeShotgun().gun },
	{ name: 'Ammo case', make: makeAmmoCase },
	{ name: 'Medkit', make: makeMedkit },
]
