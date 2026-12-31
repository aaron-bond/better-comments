import { findsBlockComments, findsJSDocComments, findsLineComments, LanguageState, lineCommentExpression } from './languageState';
import { buildBlockCommentExpression, buildBlockLineExpression, buildJSDocLineExpression, jsDocCommentExpression } from './regex';
import { PreparedTag } from './tags';

// Finds tagged comments in a document's text. Matches are document offsets.

export interface TagMatch {
    tagIndex: number; // index into the configured tags
    start: number;
    end: number;
}

// What findTags needs of each configured tag
export type MatchTag = Pick<PreparedTag, 'tag' | 'escapedTag'>;

/**
 * Finds every tagged comment in the text: single line comments, then block comments, then JSDoc comments,
 * each scan only if the language state allows it. Within each tag, ranges are applied in this order.
 * Finds nothing while the language isn't supported, which includes partway through a language switch.
 * @param text The document's text
 * @param state The language state after applyLanguage
 * @param tags The configured tags, in configuration order
 */
export function findTags(text: string, state: LanguageState, tags: MatchTag[], continueStyle = false): TagMatch[] {
    const matches: TagMatch[] = [];

    // ? a switch makes the language unsupported until it finishes, so this also keeps scans off a half-switched state
    if (!state.supportedLanguage) {
        return matches;
    }

    const tagNames = tags.map(t => t.tag);
    const escapedTags = tags.map(t => t.escapedTag);

    if (findsLineComments(state)) {
        const expression = lineCommentExpression(state, escapedTags);
        findLineComments(text, expression, state, tagNames, matches);
    }

    if (findsBlockComments(state)) {
        const blockRegEx = new RegExp(buildBlockCommentExpression(state.blockCommentStart, state.blockCommentEnd), "gm");
        findTaggedLines(text, blockRegEx, new RegExp(buildBlockLineExpression(escapedTags), "igm"), tagNames, matches, continueStyle ? /^[ \t]*/ : undefined);
    }

    if (findsJSDocComments(state)) {
        const jsDocRegEx = new RegExp(jsDocCommentExpression, "gm");
        findTaggedLines(text, jsDocRegEx, new RegExp(buildJSDocLineExpression(escapedTags), "igm"), tagNames, matches, continueStyle ? /^[ \t]*(\*[ \t]*)?/ : undefined);
    }

    return matches;
}

/**
 * True for a zero-length match, after moving the regex past it so the caller can skip it
 * ? exec doesn't move past a zero-length match, so without this the loop never ends.
 * ? the plaintext expression with an empty tag matches zero characters on an empty line
 */
function skipZeroLength(regEx: RegExp, match: RegExpExecArray): boolean {
    if (match[0].length === 0) {
        regEx.lastIndex++;
        return true;
    }

    return false;
}

/**
 * Finds the first configured tag a matched tag string belongs to, ignoring case
 */
function findTagIndex(tagNames: string[], matched: string): number {
    return tagNames.findIndex(tag => tag.toLowerCase() === matched.toLowerCase());
}

// Single line comments, matching the expression built by lineCommentExpression
function findLineComments(text: string, expression: string, state: LanguageState, tagNames: string[], matches: TagMatch[]): void {
    // if it's plain text, we have to do mutliline regex to catch the start of the line with ^
    const regexFlags = (state.isPlainText) ? "igm" : "ig";
    const regEx = new RegExp(expression, regexFlags);

    let match: RegExpExecArray | null;
    while ((match = regEx.exec(text)) !== null) {
        if (skipZeroLength(regEx, match)) continue;

        // A shebang (#!/bin/bash) isn't a comment, in any language (#61, #364)
        if (match.index === 0 && text.startsWith("#!")) {
            continue;
        }

        // Find which custom delimiter was used in order to add it to the collection
        const tagIndex = findTagIndex(tagNames, match[3]);

        if (tagIndex >= 0) {
            matches.push({ tagIndex, start: match.index, end: match.index + match[0].length });
        }
    }
}

// Tagged lines inside the comments regEx finds: block comments, or JSDoc comments after the leading *
function findTaggedLines(text: string, regEx: RegExp, commentRegEx: RegExp, tagNames: string[], matches: TagMatch[], linePrefix?: RegExp): void {
    // Find the multiline comment block
    let match: RegExpExecArray | null;
    while ((match = regEx.exec(text)) !== null) {
        if (skipZeroLength(regEx, match)) continue;

        const commentBlock = match[0];
        const firstOfBlock = matches.length;

        // Find the line
        let line: RegExpExecArray | null;
        while ((line = commentRegEx.exec(commentBlock)) !== null) {
            if (skipZeroLength(commentRegEx, line)) continue;

            // Find which custom delimiter was used in order to add it to the collection
            const matchString = line[3];
            const tagIndex = findTagIndex(tagNames, matchString);

            if (tagIndex >= 0) {
                matches.push({
                    tagIndex,
                    start: match.index + line.index + line[2].length,
                    end: match.index + line.index + line[0].length,
                });
            }
        }

        if (linePrefix) {
            // match[4] is the closing delimiter, which is never styled
            const body = commentBlock.slice(0, commentBlock.length - match[4].length);
            continueTags(body, match.index, linePrefix, matches.slice(firstOfBlock), matches);
        }
    }
}

// Gives untagged lines the tag of the line above, until another tag, an empty line or the end of the comment
function continueTags(body: string, offset: number, linePrefix: RegExp, tagged: TagMatch[], matches: TagMatch[]): void {
    let current: number | undefined;
    let lineStart = offset;

    for (const line of body.split("\n")) {
        const lineEnd = lineStart + line.length;
        const found = tagged.find(m => m.start >= lineStart && m.start <= lineEnd);

        if (found) {
            current = found.tagIndex;
        }
        else {
            const prefix = linePrefix.exec(line)?.[0].length ?? 0;
            const content = line.slice(prefix).trimEnd();

            if (content === "") {
                current = undefined;
            }
            else if (current !== undefined) {
                const start = lineStart + prefix;
                matches.push({ tagIndex: current, start, end: start + content.length });
            }
        }

        lineStart = lineEnd + 1;
    }
}
