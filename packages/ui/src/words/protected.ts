/**
 * The sentences a person decides by: the cards that ask before something leaves this computer, the
 * names of the data classes, and the question before a tool changes something. A mistranslation here
 * could make "Send" read as "Save", so a language file added by hand never replaces the words the app
 * already has for these in a built-in language. A language the app has no words for yet takes them from
 * the file, and says it was not read by a native speaker.
 *
 * The test in `words.test.ts` fails when one of these is renamed in the code but not here.
 */
export const SAFETY_SENTENCES: readonly string[] = [
	'Confirm before it leaves this computer',
	'Send this conversation to the model server?',
	'Send this conversation to a connector?',
	'Data class: {class}.',
	'Your AI-use policy lets it leave only without names or anything else that says who someone is.',
	'Your AI-use policy lets it leave this computer only once you confirm.',
	'What you tick goes out as a stand-in such as [PERSON_1], in the message, its documents and what was said before; the real ones stay here and are shown again in the answer. You are asked once in this conversation.',
	'Your message leaves as: ',
	'Names are found only when you add them, and a role and a place can still say who someone is: you are the check.',
	"Don't send",
	'Send',
	'Confirm this action',
	'Save this note?',
	'Allow {tool}?',
	"Don't allow",
	'Allow',
	'Public',
	'Internal',
	'Confidential',
	'Personal data',
	'Sensitive personal data',
	'Secrets',
]
