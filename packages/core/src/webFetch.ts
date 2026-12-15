import { checkWebAddress } from './webGuard.js'

const REDIRECTS = new Set([301, 302, 303, 307, 308])

/** What is needed of an answer to follow where it sends the reader. */
export type Redirecting = { status: number; headers: { get(name: string): string | null } }

/**
 * Fetches a public web address and follows its redirects one by one, checking each address as the first
 * was checked: a public page that sends the reader to this computer or its network is not followed.
 * `fetchOne` must not follow redirects itself (it asks for the answer as it is).
 */
export async function fetchPublic<R extends Redirecting>(
	fetchOne: (url: string) => Promise<R>,
	address: string,
	maxHops = 5,
): Promise<R> {
	let url = address
	for (let hop = 0; hop <= maxHops; hop++) {
		const checked = checkWebAddress(url)
		if (!checked.ok) throw new Error(checked.why)
		const answer = await fetchOne(checked.url.href)
		const location = answer.headers.get('location')
		if (!REDIRECTS.has(answer.status) || !location) return answer
		try {
			url = new URL(location, checked.url).href
		} catch {
			throw new Error('The page sent the reader somewhere that is not an address.')
		}
	}
	throw new Error('The page sent the reader round too many times.')
}
