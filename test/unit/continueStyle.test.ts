import { strict as assert } from 'assert';
import { findTags } from '../../src/core/finder';
import { initialLanguageState } from '../../src/core/languageState';

const state = { ...initialLanguageState, blockCommentStart: '\\/\\*', blockCommentEnd: '\\*\\/', highlightMultilineComments: true };
const tags = [{ tag: 'note', escapedTag: 'note' }, { tag: 'todo', escapedTag: 'todo' }];
const styled = (text: string, on = true) => findTags(text, state, tags, on)
    .map(m => [m.tagIndex, text.slice(m.start, m.end).trimEnd()]).sort();

describe('continueStyle', () => {
    it('continues until another tag or an empty line', () => {
        assert.deepEqual(styled('/*\r\n  NOTE: a\r\n  b\r\n  TODO: c\r\n  d\r\n\r\n  e\r\n*/'),
            [[0, 'NOTE: a'], [0, 'b'], [1, 'TODO: c'], [1, 'd']]);
    });
    it('leaves out the closing delimiter and the JSDoc asterisk', () => {
        assert.deepEqual(styled('/**\n * NOTE: a\n * b */\nx();'), [[0, 'NOTE: a'], [0, 'b']]);
    });
    it('does nothing when off', () => {
        assert.deepEqual(styled('/*\n NOTE: a\n b\n*/', false), [[0, 'NOTE: a']]);
    });
});
