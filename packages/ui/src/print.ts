/**
 * Prints one answer or table by itself, through the computer's own print window, where "Save as PDF" also
 * is. A copy of what is on screen is put where only printing shows it, so it works in any language and
 * script the screen does.
 */
export function printPart(source: Element, title: string) {
	document.querySelector('.ngm-print')?.remove()
	const sheet = document.createElement('div')
	sheet.className = 'ngm-print'
	const heading = document.createElement('h1')
	heading.textContent = title
	// The copy is of elements React already made, so nothing in it is read as markup again.
	sheet.append(heading, source.cloneNode(true))
	document.body.append(sheet)
	// The sheet goes once printing is over, so that printing the window later is not this part again. Not
	// every webview says when that is; the next press or key can only come after the print window closed.
	const over = ['afterprint', 'pointerdown', 'keydown']
	const done = () => {
		sheet.remove()
		for (const event of over) window.removeEventListener(event, done, true)
	}
	for (const event of over) window.addEventListener(event, done, true)
	window.print()
}
