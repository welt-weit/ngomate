/**
 * Which web addresses the assistant may open on the person's behalf. A model chooses the address, and a page
 * can tell it to open another, so an address that points at this computer or the person's own network is
 * refused: it could reach a router, a printer or a service nobody meant to share.
 *
 * Only the address is judged here. A public name that is made to point at a private number is not caught,
 * which is why the page text is only ever read, never followed into actions.
 */
export type WebAddress = { ok: true; url: URL } | { ok: false; why: string }

const PRIVATE_SUFFIXES = [
	'.local',
	'.localhost',
	'.internal',
	'.lan',
	'.home',
	'.corp',
	'.intranet',
]

/** The four parts of a dotted number, or null when the host is not one. */
function ipv4(host: string): number[] | null {
	const parts = host.split('.')
	if (parts.length !== 4) return null
	const numbers = parts.map((part) => (/^\d{1,3}$/.test(part) ? Number(part) : Number.NaN))
	return numbers.every((part) => part >= 0 && part <= 255) ? numbers : null
}

function privateIpv4([a, b]: number[]): boolean {
	return (
		a === 0 ||
		a === 10 ||
		a === 127 ||
		(a === 100 && (b as number) >= 64 && (b as number) <= 127) ||
		(a === 169 && b === 254) ||
		(a === 172 && (b as number) >= 16 && (b as number) <= 31) ||
		(a === 192 && b === 168) ||
		(a as number) >= 224
	)
}

export function checkWebAddress(raw: string): WebAddress {
	let url: URL
	try {
		url = new URL(raw.trim())
	} catch {
		return { ok: false, why: 'That is not a web address.' }
	}
	if (url.protocol !== 'https:' && url.protocol !== 'http:')
		return { ok: false, why: 'Only web addresses that start with http or https can be opened.' }
	if (url.username || url.password)
		return { ok: false, why: 'An address with a name and password in it is not opened.' }
	const host = url.hostname.toLowerCase().replace(/\.$/, '')
	const own = {
		ok: false as const,
		why: 'An address on this computer or its network is not opened.',
	}
	if (!host || host === 'localhost') return own
	// An address written as numbers in brackets is not opened at all.
	if (host.startsWith('[') || host.includes(':')) return own
	const numbers = ipv4(host)
	if (numbers) return privateIpv4(numbers) ? own : { ok: true, url }
	if (!host.includes('.') || PRIVATE_SUFFIXES.some((suffix) => host.endsWith(suffix))) return own
	return { ok: true, url }
}
