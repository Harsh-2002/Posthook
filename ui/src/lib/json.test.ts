import { describe, expect, it } from 'vitest';
import {
	hexDump,
	parseQueryString,
	tokenizeJson,
	truncateText,
	tryPrettyJson,
	visibleControls
} from './json.ts';

describe('tokenizeJson', () => {
	it('classifies tokens without losing characters', () => {
		const text = JSON.stringify({ a: 1, b: 'two', c: true, d: null, e: [1.5, -2] }, null, 2);
		const tokens = tokenizeJson(text);
		expect(tokens.map((t) => t.text).join('')).toBe(text);
		expect(tokens.find((t) => t.text === '"a"')?.cls).toBe('key');
		expect(tokens.find((t) => t.text === '"two"')?.cls).toBe('string');
		expect(tokens.find((t) => t.text === '1')?.cls).toBe('number');
		expect(tokens.find((t) => t.text === 'true')?.cls).toBe('keyword');
		expect(tokens.find((t) => t.text === 'null')?.cls).toBe('keyword');
		expect(tokens.find((t) => t.text === '{')?.cls).toBe('punct');
	});

	it('handles escaped quotes inside strings', () => {
		const text = '{"msg":"say \\"hi\\""}';
		const tokens = tokenizeJson(text);
		expect(tokens.map((t) => t.text).join('')).toBe(text);
		expect(tokens.some((t) => t.cls === 'string' && t.text.includes('\\"hi\\"'))).toBe(true);
	});
});

describe('tryPrettyJson', () => {
	it('pretty prints valid JSON objects and arrays', () => {
		const res = tryPrettyJson('{"b":2,"a":[1,2]}');
		expect(res.ok).toBe(true);
		if (res.ok) expect(res.pretty).toBe('{\n  "b": 2,\n  "a": [\n    1,\n    2\n  ]\n}');
	});

	it('rejects invalid JSON and plain scalars', () => {
		expect(tryPrettyJson('{not json').ok).toBe(false);
		expect(tryPrettyJson('42').ok).toBe(false);
		expect(tryPrettyJson('').ok).toBe(false);
	});
});

describe('hex and query helpers', () => {
	it('renders a 16-column hex dump', () => {
		const bytes = new TextEncoder().encode('hello');
		const dump = hexDump(bytes);
		expect(dump).toBe('00000000  68 65 6c 6c 6f                                   |hello|');
	});

	it('parses query strings preserving duplicates and blanks', () => {
		expect(parseQueryString('?a=1&a=2&flag&msg=hello+world')).toEqual([
			['a', '1'],
			['a', '2'],
			['flag', ''],
			['msg', 'hello world']
		]);
		expect(parseQueryString('')).toEqual([]);
	});

	it('escapes control characters and truncates text', () => {
		expect(visibleControls('a\r\nb\tc')).toBe('a\\r\\nb\\tc');
		expect(visibleControls('\u0000')).toBe('\\u0000');
		expect(truncateText('abcdef', 3)).toEqual({ text: 'abc', truncated: true });
		expect(truncateText('abc', 3)).toEqual({ text: 'abc', truncated: false });
	});
});
