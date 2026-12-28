import { appendFileSync, mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { parseSessionLines } from '../src/core/session-parser.js';
import { createSessionScanner } from '../src/main/session-scanner.js';

const START = Date.parse('2026-08-18T10:00:00.000Z');
const line = (id, offsetMs, text = '') => `${JSON.stringify({
  uuid: id, timestamp: new Date(START + offsetMs).toISOString(), text, message: { usage: { input_tokens: 1000 } },
})}\n`;
const ids = (events) => events.map(({ id }) => id);

let dir;
let file;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pkmn-scan-'));
  mkdirSync(join(dir, 'project'));
  file = join(dir, 'project', 'a.jsonl');
});
const scanner = (options) => createSessionScanner([{ dir, parse: parseSessionLines }], options);

describe('incremental session scanner', () => {
  it('returns each appended line exactly once', () => {
    writeFileSync(file, line('a', 1));
    const scan = scanner();
    expect(ids(scan(START))).toEqual(['a']);
    expect(scan(START)).toEqual([]);
    appendFileSync(file, line('b', 2));
    expect(ids(scan(START))).toEqual(['b']);
  });

  it('waits for a half-written line, even when split inside a Korean character', () => {
    const bytes = Buffer.from(line('ko', 1, '포켓몬'));
    const middle = bytes.indexOf(Buffer.from('켓')) + 1;
    writeFileSync(file, bytes.subarray(0, middle));
    const scan = scanner();
    expect(scan(START)).toEqual([]);
    appendFileSync(file, bytes.subarray(middle));
    expect(ids(scan(START))).toEqual(['ko']);
  });

  it('skips content that finished before the app cursor but follows later appends', () => {
    writeFileSync(file, line('old', -1000));
    utimesSync(file, new Date(START - 1000), new Date(START - 1000));
    const scan = scanner();
    expect(scan(START)).toEqual([]);
    appendFileSync(file, line('new', 5));
    expect(ids(scan(START))).toEqual(['new']);
  });

  it('does not lose a slower parallel session when the global cursor moves ahead', () => {
    const other = join(dir, 'project', 'b.jsonl');
    writeFileSync(file, line('a1', 1));
    writeFileSync(other, line('b1', 100));
    const scan = scanner();
    expect(ids(scan(START)).sort()).toEqual(['a1', 'b1']);
    appendFileSync(file, line('a2', 50)); // b1보다 이른 시각이지만 늦게 기록됐다
    expect(ids(scan(START + 100))).toEqual(['a2']);
  });

  it('spreads a backlog over several scans and still reads lines longer than the budget', () => {
    writeFileSync(file, line('a', 1) + line('long', 2, 'x'.repeat(5000)) + line('c', 3));
    const scan = scanner({ budget: 300 });
    const seen = [];
    for (let i = 0; i < 6; i += 1) seen.push(...ids(scan(START)));
    expect(seen).toEqual(['a', 'long', 'c']);
  });

  it('starts over when a file is replaced by a shorter one', () => {
    writeFileSync(file, line('a', 1) + line('b', 2));
    const scan = scanner();
    scan(START);
    writeFileSync(file, line('c', 3));
    expect(ids(scan(START))).toEqual(['c']);
  });
});
