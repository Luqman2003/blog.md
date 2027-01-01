import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorState, type StateCommand, type Transaction } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { backspace, enter, indent, link, outdent, softBreak, toggleMark, wrap } from '../../src/renderer/src/editor/commands'
import { label } from '../../src/renderer/src/editor/lists'

/** `|` is the cursor, and a pair of them a selection. */
function start(marked: string): EditorState {
  const [before, middle, after] = marked.split('|')
  const anchor = before.length
  return EditorState.create({
    doc: marked.replaceAll('|', ''),
    selection: after === undefined ? { anchor } : { anchor, head: anchor + middle.length },
    extensions: markdown({ base: markdownLanguage }),
  })
}
function shown({ doc, selection: { main } }: EditorState): string {
  const text = doc.toString()
  return main.empty
    ? `${text.slice(0, main.head)}|${text.slice(main.head)}`
    : `${text.slice(0, main.from)}|${text.slice(main.from, main.to)}|${text.slice(main.to)}`
}
function run(command: StateCommand, marked: string): string | false {
  let state = start(marked)
  return command({ state, dispatch: (tr: Transaction) => (state = tr.state) }) && shown(state)
}
const cases = (command: StateCommand, table: [string, string, string | false][]) =>
  it.each(table)('%s', (_name, before, after) => expect(run(command, before)).toBe(after))

describe('Tab', () => cases(indent, [
  ['starts a count of its own and closes the gap it left', '1. s\n2. asds|\n3. dd', '1. s\n   1. asds|\n2. dd'],
  ['joins the list already there', '1. a\n   1. b\n2. c|\n3. d', '1. a\n   1. b\n   2. c|\n2. d'],
  ['takes on the kind of list it joins', '1. a\n   - b\n2. c|', '1. a\n   - b\n   - c|'],
  ['moves everything under the item too', '- a\n- b|\n  more\n  - c\n\n  last', '- a\n  - b|\n    more\n    - c\n\n    last'],
  ['moves a whole selection', '1. a\n2. |b\n3. c|\n4. d', '1. a\n   1. |b\n   2. c|\n2. d'],
  ['leaves the first item alone', '1. a|\n2. b', '1. a|\n2. b'],
  ['lines up under a wide number', '9. a\n10. b\n11. c|', '9. a\n10. b\n    1. c|'],
  ['works in a quote', '> 1. a\n> 2. b|', '> 1. a\n>    1. b|'],
  ['keeps tabs when the list uses them', '1. a\n\t1. b\n2. c|', '1. a\n\t1. b\n\t2. c|'],
  ['keeps checkboxes', '- [x] a\n- [ ] b|', '- [x] a\n  - [ ] b|'],
  ['does nothing to a paragraph', 'hello|', 'hello|'],
  ['indents code', '```\na|\n```', '```\n  a|\n```'],
]))

describe('Shift-Tab', () => cases(outdent, [
  ['rejoins the outer list', '1. s\n   1. asds|\n2. dd', '1. s\n2. asds|\n3. dd'],
  ['keeps what follows underneath, counted from one', '1. a\n   1. b|\n   2. c\n   3. d\n2. e', '1. a\n2. b|\n   1. c\n   2. d\n3. e'],
  ['takes on the kind of list it joins', '- a\n  1. b|', '- a\n- b|'],
  ['moves a whole selection', '1. a\n   1. |b\n   2. c|', '1. a\n2. |b\n3. c|'],
  ['does nothing at the top', '1. a\n2. b|', '1. a\n2. b|'],
  ['clears stray spaces from a paragraph', '  hello|', 'hello|'],
]))

describe('Enter', () => cases(enter, [
  ['numbers the next item and the rest', '1. a|\n2. b', '1. a\n2. |\n3. b'],
  ['shifts what is under an item that reaches 10', '8. a|\n9. b\n   - kid', '8. a\n9. |\n10. b\n    - kid'],
  ['splits an item', '- one |two\n- b', '- one\n- |two\n- b'],
  ['takes what is under a 9 along to the new 10', '9. a|\n   - kid', '9. a\n10. |\n    - kid'],
  ['keeps a spaced-out list spaced out', '1. a\n\n2. b|', '1. a\n\n2. b\n\n3. |'],
  ['continues a list in a quote', '> 1. a|', '> 1. a\n> 2. |'],
  ['continues a quote', '> a|', '> a\n> |'],
  ['leaves the list from an empty item', '- a\n- |', '- a\n\n|'],
  ['leaves the list in the middle', '1. a\n2. |\n3. b', '1. a\n\n|\n\n2. b'],
  ['steps out one level at a time', '1. a\n   1. b\n   2. |', '1. a\n   1. b\n2. |'],
  ['adds an open checkbox', '- [x] a|', '- [x] a\n- [ ] |'],
  ['leaves from an empty checkbox', '- [ ] a\n- [ ] |', '- [ ] a\n\n|'],
  ['leaves a quote', '> a\n> |', '> a\n\n|'],
  ['leaves a list but not the quote around it', '> - a\n> - |', '> - a\n>\n> |'],
  ['closes a code fence', '```js|\n\ntext', '```js\n|\n```\n\ntext'],
  ['does not close one twice', '```js|\na\n```', false],
  ['is an ordinary Enter in a paragraph', 'hello|', false],
]))

describe('Shift-Enter', () => cases(softBreak, [
  ['stays in the item', '1. a|', '1. a\n   |'],
  ['is an ordinary Enter elsewhere', 'a|', false],
]))

describe('Backspace after a marker', () => cases(backspace, [
  ['steps out', '1. a\n   1. |b\n2. c', '1. a\n2. |b\n3. c'],
  ['leaves the list', '1. a\n2. |b\n3. c', '1. a\n|b\n2. c'],
  ['takes the checkbox first', '- [ ] |a', '- |a'],
  ['is ordinary elsewhere', '1. ab|', false],
]))

describe('bold and italic', () => {
  cases(toggleMark('**'), [
    ['wraps a selection', 'a |b| c', 'a **|b|** c'],
    ['unwraps it', 'a **|b|** c', 'a |b| c'],
    ['unwraps when the markers are selected', 'a |**b**| c', 'a |b| c'],
    ['takes the word at the cursor', 'some wo|rd', 'some **wo|rd**'],
    ['and lets go of it', 'some **wo|rd**', 'some wo|rd'],
    ['keeps spaces outside', 'a| b |c', 'a **|b|** c'],
    ['does each item of a list', '|- a\n- b|', '- **|a**\n- **b|**'],
    ['waits between markers where there is no word', 'a |', 'a **|**'],
  ])
  cases(toggleMark('*'), [
    ['adds italic to bold', '**|a|**', '***|a|***'],
    ['and leaves the bold', '***|a|***', '**|a|**'],
  ])
})

describe('links', () => cases(link, [
  ['waits for the address', 'see |this|', 'see [this](|)'],
  ['waits for the words', '|https://a.b|', '[|](https://a.b)'],
  ['starts empty', '|', '[|]()'],
]))

it('wraps a selection in what is typed over it', () => {
  expect(shown(wrap(start('|a|'), '*')!.state)).toBe('*|a|*')
  expect(shown(wrap(start('|a|'), '[')!.state)).toBe('[|a|]')
  expect(wrap(start('a|'), '*')).toBeNull()
  expect(wrap(start('|a|'), 'b')).toBeNull()
})

it('undoes Tab with Shift-Tab', () => {
  const before = '1. a\n2. b|\n   - kid\n3. c'
  expect(run(outdent, run(indent, before) as string)).toBe(before)
})

it('reads numbers as 1, i and a by level', () => {
  expect([1, 2, 4, 9, 14].map((n) => label(n, 1))).toEqual(['i', 'ii', 'iv', 'ix', 'xiv'])
  expect([1, 26, 27].map((n) => label(n, 2))).toEqual(['a', 'z', 'aa'])
  expect([label(3, 0), label(3, 3)]).toEqual(['3', '3'])
})
