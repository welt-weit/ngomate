import { type DragEvent, useEffect, useState } from 'react'

/** The same limit the desktop plugin applies, checked first so a huge file is never read into memory. */
export const MAX_DROPPED_BYTES = 50 * 1024 * 1024

/** A drag of files, not of a tab or a piece of text. */
function carriesFiles(data: DataTransfer | null): boolean {
	return Boolean(data?.types && Array.from(data.types).includes('Files'))
}

/**
 * Keeps a file dropped beside the drop target from opening in the window, which would replace the
 * app. A target inside the window that takes the drag has already said so, and is left alone.
 */
export function useNoStrayFileDrop(enabled: boolean): void {
	useEffect(() => {
		if (!enabled) return
		const refuse = (event: globalThis.DragEvent) => {
			if (event.defaultPrevented || !carriesFiles(event.dataTransfer)) return
			event.preventDefault()
			if (event.dataTransfer) event.dataTransfer.dropEffect = 'none'
		}
		window.addEventListener('dragover', refuse)
		window.addEventListener('drop', refuse)
		return () => {
			window.removeEventListener('dragover', refuse)
			window.removeEventListener('drop', refuse)
		}
	}, [enabled])
}

/** The dropped files, with folders set apart: a folder cannot be read as one document. */
function droppedFiles(data: DataTransfer): { files: File[]; folders: string[] } {
	const items = Array.from(data.items ?? [])
	const isFolder = items
		.filter((item) => item.kind === 'file')
		.map((item) => Boolean(item.webkitGetAsEntry?.()?.isDirectory))
	const files: File[] = []
	const folders: string[] = []
	Array.from(data.files).forEach((file, index) => {
		if (isFolder[index]) folders.push(file.name)
		else files.push(file)
	})
	return { files, folders }
}

/** Handlers that make an element take dropped files. `take` is left out when it cannot take any now. */
export function useFileDrop(take?: (files: File[], folders: string[]) => void) {
	const [over, setOver] = useState(false)
	const onDragOver = (event: DragEvent) => {
		if (!take || !carriesFiles(event.dataTransfer)) return
		event.preventDefault()
		event.dataTransfer.dropEffect = 'copy'
		setOver(true)
	}
	const onDragLeave = (event: DragEvent) => {
		// Moving between children leaves one of them, not the target.
		if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false)
	}
	const onDrop = (event: DragEvent) => {
		setOver(false)
		if (!take || !carriesFiles(event.dataTransfer)) return
		event.preventDefault()
		const { files, folders } = droppedFiles(event.dataTransfer)
		take(files, folders)
	}
	return { over: over && Boolean(take), handlers: { onDragOver, onDragLeave, onDrop } }
}
