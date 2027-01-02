import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { describe, expect, it } from 'vitest'
import { htmlRegions, showsSomething, textStyle, unclosed } from '../../src/renderer/src/editor/html'
import { insertBlock, spotAt } from '../../src/renderer/src/editor/insert'

/** `|` is the cursor. */
const start = (marked: string) =>
  EditorState.create({ doc: marked.replace('|', ''), selection: { anchor: marked.indexOf('|') }, extensions: markdown({ base: markdownLanguage }) })
const shown = ({ doc, selection: { main } }: EditorState) => `${doc.sliceString(0, main.head)}|${doc.sliceString(main.head)}`

describe('pasting a photo', () => {
  it.each([
    ['in an empty post', '|', 'IMG\n\n|'],
    ['on the empty line after some text', 'a\n\n|', 'a\n\nIMG\n\n|'],
    ['right under some text', 'a\n|', 'a\n\nIMG\n\n|'],
    ['inside a paragraph, which stays whole', 'one |two\nthree', 'one two\nthree\n\nIMG\n\n|'],
    ['between paragraphs', 'a|\n\nb', 'a\n\nIMG\n\n|\n\nb'],
    ['in a list item, which it joins', '1. a|\n2. b', '1. a\n   IMG|\n2. b'],
    ['in code, which stays whole', '```\nx|\n\ny\n```', '```\nx\n\ny\n```\n\nIMG\n\n|'],
    ['in HTML with gaps, which stays whole', '<div>\n\na|\n\n</div>', '<div>\n\na\n\n</div>\n\nIMG\n\n|'],
  ])('%s', (_name, before, after) => {
    const state = start(before)
    expect(shown(state.update(insertBlock(state, spotAt(state, state.selection.main.head), 'IMG')).state)).toBe(after)
  })
})

it('a dropped photo lands on either side of a block and leaves the cursor alone', () => {
  const state = start('a|a\n\nb')
  const drop = (before: boolean) => shown(state.update(insertBlock(state, spotAt(state, 0, before), 'IMG', false)).state)
  expect(drop(true)).toBe('IMG\n\na|a\n\nb')
  expect(drop(false)).toBe('a|a\n\nIMG\n\nb')
})

describe('HTML', () => {
  const regions = (doc: string) => htmlRegions(start(`${doc}|`)).map(({ from, to }) => doc.slice(from, to))
  it('belongs together from the opening tag to the closing one', () => {
    expect(regions('a\n\n<div align="center">\n\n# T\n\n<p>x</p>\n\n</div>\n\nb')).toEqual(['<div align="center">\n\n# T\n\n<p>x</p>\n\n</div>'])
    expect(regions('<div>a</div>\n\ntext\n\n<p>b</p>')).toEqual(['<div>a</div>', '<p>b</p>'])
  })
  it('does not swallow the rest of a post when a tag is never closed', () => {
    expect(regions('<div>\n\ntext\n\n<p>b</p>\n\nmore')).toEqual(['<div>', '<p>b</p>'])
  })
  it('counts tags', () => {
    expect(unclosed('<div><br><img src="a>b"><p>x</div><!-- <b> --><i/>')).toEqual([])
    expect(unclosed('<ul><li>a<li>b')).toEqual(['ul', 'li', 'li'])
  })
  it('stays as code while there is nothing to see', () => {
    expect(['<div>\n  \n</div>', '</div>', '<!-- x -->'].map(showsSomething)).toEqual([false, false, false])
    expect(['<div>a</div>', '<img src="a">'].map(showsSomething)).toEqual([true, true])
  })
  it('takes colours from a tag in a sentence, but not layout', () => {
    expect(textStyle('<span style="color:red;position:fixed;background:url(x)">')).toBe('color:red')
  })
})
