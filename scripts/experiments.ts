import * as T from 'three'
import { burst, tone } from '../src/audio.ts'
import { makeAmmoCase, makeMedkit } from '../src/equipment.ts'
import { bluedMetal } from '../src/materials.ts'
import { box, combine, cylinder } from '../src/models.ts'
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

function makeCarbine() {
	const gun = new T.Group()
	const steel = bluedMetal(0x59636a, 0.42)
	const polymer = new T.MeshStandardMaterial({
		color: 0x23282a,
		roughness: 0.78,
	})
	box(gun, steel, 0, 0.012, -0.12, 0.05, 0.075, 0.34, 0.008)
	box(gun, polymer, 0, 0.018, -0.42, 0.056, 0.06, 0.28, 0.012)
	box(gun, polymer, 0, 0, 0.16, 0.044, 0.09, 0.22, 0.014)
	box(gun, polymer, 0, -0.115, -0.17, 0.03, 0.18, 0.06, 0.006).rotation.x = 0.16
	box(gun, polymer, 0, -0.085, 0.01, 0.034, 0.12, 0.045, 0.01).rotation.x = -0.3
	cylinder(gun, steel, 0, 0.023, -0.7, 0.011, 0.32).rotation.x = Math.PI / 2
	cylinder(gun, steel, 0, 0.023, -0.83, 0.016, 0.06).rotation.x = Math.PI / 2
	box(gun, steel, 0, 0.055, -0.27, 0.02, 0.012, 0.56, 0.002)
	box(gun, steel, 0, 0.076, -0.54, 0.004, 0.032, 0.008)
	for (const side of [-1, 1])
		box(gun, steel, side * 0.011, 0.074, -0.03, 0.008, 0.032, 0.012, 0.002)
	combine(gun)
	return gun
}

export const weapons: WeaponTrial[] = [
	{ name: 'Shotgun', stats: SHOTGUN },
	{
		name: 'Slug',
		stats: {
			...SHOTGUN,
			pellets: 1,
			spread: 0,
			aimSpread: 0,
			damage: 12,
			cooldown: 0.95,
			recoil: 1.35,
		},
	},
	{
		name: 'Carbine',
		automatic: true,
		stats: {
			pellets: 1,
			spread: 0,
			aimSpread: 0,
			damage: 3,
			cooldown: 0.11,
			capacity: 30,
			loadTime: 0.05,
			recoil: 0.28,
		},
		model: makeCarbine,
		sound() {
			burst(4800, 0.09, 0.7)
			burst(900, 0.2, 0.5)
			tone(210, 60, 0.09, 0.45)
		},
	},
]

export const models: ModelTrial[] = [
	{ name: 'Shotgun', make: () => makeShotgun().gun },
	{ name: 'Ammo case', make: makeAmmoCase },
	{ name: 'Medkit', make: makeMedkit },
]
