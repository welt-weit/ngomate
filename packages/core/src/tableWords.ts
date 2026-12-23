/**
 * The words the app itself writes into a table: headings, what happened to a row, and why. A host passes
 * how to say them in the person's language. They are read back when a table is run again, so they are
 * listed here, once, and every language has to have them all.
 */
export type Say = (english: string, values?: Record<string, string | number>) => string

/** The English, with its blanks filled: what is said when a host gives no other language. */
export const sayEnglish: Say = (english, values) =>
	english.replace(/\{(\w+)\}/g, (blank, name: string) => String(values?.[name] ?? blank))

/** How a request for a column reads in the chat, which is where a retry finds the question again. */
export const COLUMN_ASKED = 'Add a column: {question}'

export const TABLE_WORDS = [
	COLUMN_ASKED,
	// How a job's schedule reads, said by describeSchedule.
	'Every day at {time}',
	'Every {day} at {time}',
	'On day {day} of every month at {time}',
	'Monday',
	'Tuesday',
	'Wednesday',
	'Thursday',
	'Friday',
	'Saturday',
	'Sunday',
	'Link',
	'Answer',
	'Source quote',
	'Result',
	'Found, with its source',
	'Found, but the quote is not on the page. Check it',
	'The page does not say',
	'No answer from the model',
	'Not read yet',
	'Read',
	'Not opened',
	'Failed',
	'Not a page',
	'No words',
	'{n} more links were not followed.',
	'Page not read',
	'Not found',
	'No answer',
	'{answer} (check: not in the source)',
	'The page is not there any more.',
	'The site would not let this app read the page.',
	'The site said too many requests. Try again later.',
	'The site answered with an error ({code}).',
	'The site took too long to answer.',
	'The page could not be reached.',
	'The PDF is too big to read here.',
	'The PDF could not be read. It may be a scan with no text.',
	'This is a PDF, which this app cannot read here.',
	'This is not a web page that can be read.',
	'The PDF has no text. It may be a scan.',
	'The page has no words, even after its scripts ran.',
	'The page has no words. It may need JavaScript to show them.',
	'That is not a web address.',
	'Only web addresses that start with http or https can be opened.',
	'An address with a name and password in it is not opened.',
	'An address on this computer or its network is not opened.',
]

/** Why a row was not read, said in another language. */
export function sayWhy(why: string, say: Say): string {
	const code = /^The site answered with an error \((\d+)\)\.$/.exec(why)?.[1]
	return code ? say('The site answered with an error ({code}).', { code }) : say(why)
}
