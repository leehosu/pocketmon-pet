// AI-GENERATED: 릴리스 ZIP과 Homebrew Formula 사이의 버전·체크섬 계약을 검증한다.
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('Homebrew Formula generator', () => {
  it('uses the release version, immutable checksum, and expected app artifact', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pocketmon-formula-'));
    const zip = join(dir, 'Pocketmon-Pet-1.2.3-universal.zip');
    const output = join(dir, 'pocketmon-pet.rb');
    const bytes = Buffer.from('fixture zip');
    writeFileSync(zip, bytes);

    execFileSync(process.execPath, [
      'scripts/generate-homebrew-formula.mjs', 'v1.2.3', zip, output,
    ], { stdio: 'pipe' });

    const formula = readFileSync(output, 'utf8');
    const checksum = createHash('sha256').update(bytes).digest('hex');
    expect(formula).toContain('class PocketmonPet < Formula');
    expect(formula).toContain('version "1.2.3"');
    expect(formula).toContain(`sha256 "${checksum}"`);
    expect(formula).toContain('/releases/download/v1.2.3/Pocketmon-Pet-1.2.3-universal.zip');
  });

  it('rejects a tag that is not a semantic version', () => {
    const dir = mkdtempSync(join(tmpdir(), 'pocketmon-formula-invalid-'));
    const zip = join(dir, 'fixture.zip');
    writeFileSync(zip, 'fixture');
    expect(() => execFileSync(process.execPath, [
      'scripts/generate-homebrew-formula.mjs', 'latest', zip, join(dir, 'formula.rb'),
    ], { stdio: 'pipe' })).toThrow();
  });
});
