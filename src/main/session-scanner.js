// AI-GENERATED: 에이전트 세션 로그를 파일별 바이트 오프셋으로 증분 읽기한다.
import { closeSync, openSync, readdirSync, readSync, statSync } from 'node:fs';
import { join } from 'node:path';

// 메인 프로세스는 창·IPC도 처리하므로 한 번의 스캔이 읽는 양을 제한한다.
// 마지막 파일도 예산만큼 읽으므로 한 번에 최대 2배까지 읽는다. 밀린 분량은 다음 tick에 이어 읽는다.
export const SCAN_BUDGET_BYTES = 16 * 1024 * 1024;

const NEWLINE = 0x0a;

function listJsonlFiles(dir) {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return []; }
  const out = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listJsonlFiles(full));
    else if (entry.isFile() && entry.name.endsWith('.jsonl')) out.push(full);
  }
  return out;
}

function readRange(file, start, length) {
  const buffer = Buffer.allocUnsafe(length);
  const fd = openSync(file, 'r');
  try {
    return buffer.subarray(0, readSync(fd, buffer, 0, length, start));
  } finally {
    closeSync(fd);
  }
}

// 완결된 줄까지만 돌려준다. 한 줄이 예산보다 길면 그 파일의 남은 전체를 읽어 정체를 막는다.
function readCompleteLines(file, start, size, budget) {
  let chunk = readRange(file, start, Math.min(size - start, budget));
  let end = chunk.lastIndexOf(NEWLINE);
  if (end < 0 && start + chunk.length < size) {
    chunk = readRange(file, start, size - start);
    end = chunk.lastIndexOf(NEWLINE);
  }
  return chunk.subarray(0, end + 1);
}

// roots: [{ dir, parse(lines, sinceTs) }]
export function createSessionScanner(roots, { budget = SCAN_BUDGET_BYTES } = {}) {
  // 커서는 메모리에만 둔다. 재시작하면 sinceTs(저장된 lastSessionTs)부터 다시 보므로,
  // 그보다 이른데 종료 전까지 못 읽은 줄은 XP가 되지 않는다.
  const cursors = new Map();

  function cursorFor(file, stat, sinceTs) {
    const known = cursors.get(file);
    if (known && stat.size >= known.offset) return known;
    // sinceTs 이전에 끝난 파일은 이후 덧붙는 내용만 새 활동이다.
    // sinceTs는 파일을 처음 본 시점 값으로 고정한다. 매번 전역 커서를 쓰면 동시에 도는
    // 다른 세션의 더 늦은 기록이 이 파일의 아직 안 읽은 줄을 걸러 버린다.
    const offset = !known && stat.mtimeMs < sinceTs ? stat.size : 0;
    const cursor = { offset, sinceTs };
    cursors.set(file, cursor);
    return cursor;
  }

  return function scan(sinceTs) {
    const events = [];
    let remaining = budget;
    for (const { dir, parse } of roots) {
      for (const file of listJsonlFiles(dir)) {
        try {
          const stat = statSync(file);
          const cursor = cursorFor(file, stat, sinceTs);
          if (remaining <= 0 || stat.size === cursor.offset) continue;
          const bytes = readCompleteLines(file, cursor.offset, stat.size, budget);
          cursor.offset += bytes.length;
          remaining -= bytes.length;
          events.push(...parse(bytes.toString('utf8').split('\n'), cursor.sinceTs));
        } catch { /* 스캔 중 삭제·교체된 파일은 다음 tick에 다시 본다 */ }
      }
    }
    return events;
  };
}
