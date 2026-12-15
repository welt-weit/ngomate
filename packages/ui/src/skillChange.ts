/** Told whenever the person's own skills change, so every list of skills reads the folder again. */
const listeners = new Set<() => void>()

export const skillsChanged = (): void => {
	for (const listener of listeners) listener()
}

export function onSkillsChanged(listener: () => void): () => void {
	listeners.add(listener)
	return () => {
		listeners.delete(listener)
	}
}
