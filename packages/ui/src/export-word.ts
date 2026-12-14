import {
	AlignmentType,
	Document,
	ExternalHyperlink,
	HeadingLevel,
	type ILevelsOptions,
	LevelFormat,
	Packer,
	Paragraph,
	type ParagraphChild,
	Table,
	TableCell,
	TableRow,
	TextRun,
	WidthType,
} from 'docx'
import type { PhrasingContent, RootContent } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { gfm } from 'micromark-extension-gfm'
import type { ExportDocument } from './export.js'

const HEADINGS = [
	HeadingLevel.HEADING_1,
	HeadingLevel.HEADING_2,
	HeadingLevel.HEADING_3,
	HeadingLevel.HEADING_4,
	HeadingLevel.HEADING_5,
	HeadingLevel.HEADING_6,
]
const MONO = 'Courier New'
const INDENT = 720
/** Word numbers nine levels of a list. */
const DEEPEST = 8

type Style = { bold?: boolean; italics?: boolean; strike?: boolean; font?: string }
type Block = Paragraph | Table
type Context = { numbers: number; quote: number; list?: number }

/** Only addresses a reader can follow safely. A file or script address stays as words. */
const followable = (url: string) => /^(https?:|mailto:)/i.test(url)

function inline(nodes: PhrasingContent[], style: Style = {}): ParagraphChild[] {
	return nodes.flatMap((node): ParagraphChild[] => {
		switch (node.type) {
			case 'text':
				return [new TextRun({ ...style, text: node.value.replace(/\n/g, ' ') })]
			case 'strong':
				return inline(node.children, { ...style, bold: true })
			case 'emphasis':
				return inline(node.children, { ...style, italics: true })
			case 'delete':
				return inline(node.children, { ...style, strike: true })
			case 'inlineCode':
				return [new TextRun({ ...style, font: MONO, text: node.value })]
			case 'break':
				return [new TextRun({ break: 1 })]
			case 'link': {
				const children = inline(node.children, style)
				return followable(node.url)
					? [new ExternalHyperlink({ link: node.url, children })]
					: children
			}
			case 'image':
			case 'imageReference':
				return [new TextRun({ ...style, text: node.alt ?? '' })]
			// The address or note stands further down under the same label.
			case 'linkReference':
				return [
					...inline(node.children, style),
					new TextRun({ ...style, text: ` [${node.label ?? node.identifier}]` }),
				]
			case 'footnoteReference':
				return [new TextRun({ ...style, text: `[${node.label ?? node.identifier}]` })]
			// Markup the model wrote is shown as the words it is, never taken as formatting.
			case 'html':
				return [new TextRun({ ...style, text: node.value })]
			default:
				return []
		}
	})
}

function blocks(nodes: RootContent[], context: Context): Block[] {
	const indent = context.quote ? { left: INDENT * context.quote } : undefined
	return nodes.flatMap((node): Block[] => {
		switch (node.type) {
			case 'paragraph':
				return [new Paragraph({ children: inline(node.children), indent })]
			case 'heading':
				return [
					new Paragraph({ children: inline(node.children), heading: HEADINGS[node.depth - 1] }),
				]
			case 'blockquote':
				return blocks(node.children, { ...context, quote: context.quote + 1 })
			case 'code':
				return node.value
					.split('\n')
					.map(
						(line) =>
							new Paragraph({ children: [new TextRun({ font: MONO, text: line })], indent }),
					)
			case 'html':
				return [new Paragraph({ children: [new TextRun(node.value)], indent })]
			case 'definition':
				return [new Paragraph({ text: `[${node.label ?? node.identifier}]: ${node.url}`, indent })]
			case 'footnoteDefinition': {
				const [first, ...rest] = node.children
				const label = new TextRun(`[${node.label ?? node.identifier}] `)
				const line = first?.type === 'paragraph' ? inline(first.children) : []
				const more = first?.type === 'paragraph' ? rest : node.children
				return [new Paragraph({ children: [label, ...line], indent }), ...blocks(more, context)]
			}
			case 'thematicBreak':
				return [new Paragraph({ thematicBreak: true })]
			case 'list': {
				const level = Math.min(context.list === undefined ? 0 : context.list + 1, DEEPEST)
				// Each numbered list starts at one again.
				const instance = node.ordered ? ++context.numbers : 0
				return node.children.flatMap((item): Block[] => {
					const [first, ...rest] = item.children
					const box = item.checked == null ? '' : item.checked ? '☒ ' : '☐ '
					const line = new Paragraph({
						children: [
							...(box ? [new TextRun(box)] : []),
							...(first?.type === 'paragraph' ? inline(first.children) : []),
						],
						...(node.ordered
							? { numbering: { reference: 'numbers', level, instance } }
							: { bullet: { level } }),
					})
					const more = first?.type === 'paragraph' ? rest : item.children
					return [line, ...blocks(more, { ...context, list: level })]
				})
			}
			case 'table':
				return [
					new Table({
						width: { size: 100, type: WidthType.PERCENTAGE },
						rows: node.children.map(
							(row, at) =>
								new TableRow({
									tableHeader: at === 0,
									children: row.children.map(
										(cell) =>
											new TableCell({
												children: [
													new Paragraph({ children: inline(cell.children, { bold: at === 0 }) }),
												],
											}),
									),
								}),
						),
					}),
					// Word joins two tables that touch.
					new Paragraph({}),
				]
			default:
				return []
		}
	})
}

const NUMBERS: ILevelsOptions[] = Array.from({ length: DEEPEST + 1 }, (_, level) => ({
	level,
	format: LevelFormat.DECIMAL,
	text: `%${level + 1}.`,
	alignment: AlignmentType.START,
	style: { paragraph: { indent: { left: INDENT * (level + 1), hanging: 360 } } },
}))

/** The export as a Word file, made here: nothing is sent anywhere. */
export async function toWord({ title, documents, parts }: ExportDocument): Promise<Uint8Array> {
	const context: Context = { numbers: 0, quote: 0 }
	const children: Block[] = []
	if (title) children.push(new Paragraph({ text: title, heading: HeadingLevel.TITLE }))
	if (documents.length) {
		children.push(new Paragraph({ text: `Documents: ${documents.join(', ')}` }))
	}
	for (const part of parts) {
		if (part.who) {
			children.push(
				new Paragraph({
					children: [new TextRun({ text: part.who, bold: true })],
					spacing: { before: 240 },
				}),
			)
		}
		if (part.markdown) {
			const tree = fromMarkdown(part.text, {
				extensions: [gfm()],
				mdastExtensions: [gfmFromMarkdown()],
			})
			children.push(...blocks(tree.children, context))
		} else {
			children.push(...part.text.split('\n').map((line) => new Paragraph({ text: line })))
		}
		for (const note of part.notes) {
			children.push(
				new Paragraph({ children: [new TextRun({ text: note, italics: true, size: 18 })] }),
			)
		}
	}
	const file = new Document({
		numbering: { config: [{ reference: 'numbers', levels: NUMBERS }] },
		sections: [{ children }],
	})
	return new Uint8Array(await Packer.toArrayBuffer(file))
}
