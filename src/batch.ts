import { parseFrame } from './protocol/frame';
import type { Direction, ParseResult } from './protocol/types';

export interface BatchRecord {
  id: number;
  sourceLine: number;
  timestamp: string;
  direction: Direction;
  result: ParseResult;
}

export interface BatchStats {
  total: number;
  success: number;
  failed: number;
  uplink: number;
  downlink: number;
  unknownDirection: number;
  messageTypes: Map<string, { name: string; count: number }>;
}

const framePattern = /(?:0x)?7e(?:(?:\s|,)*(?:0x)?[0-9a-f]{2})*?(?:\s|,)*(?:0x)?7e/gi;
const timestampPattern = /\d{4}[-/]\d{1,2}[-/]\d{1,2}[ T]\d{1,2}:\d{2}:\d{2}(?:[.,]\d{1,3})?|(?<!\d)\d{1,2}:\d{2}:\d{2}(?:[.,]\d{1,3})?(?!\d)/;

function detectTimestamp(line: string): string {
  return line.match(timestampPattern)?.[0] ?? '—';
}

function detectDirection(line: string): Direction {
  const normalized = line.toLowerCase();
  if (/上行|终端\s*(?:→|->|=>|—>)\s*平台|uplink|\bup\b|\brecv(?:eived)?\b|接收/.test(normalized)) return '终端→平台';
  if (/下行|平台\s*(?:→|->|=>|—>)\s*终端|downlink|\bdown\b|\bsend\b|发送/.test(normalized)) return '平台→终端';
  return '未知方向';
}

export function parseBatchLog(text: string): BatchRecord[] {
  const records: BatchRecord[] = [];
  const lines = text.split(/\r\n|\n|\r/);
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    const timestamp = detectTimestamp(line);
    const detectedDirection = detectDirection(line);
    for (const match of line.matchAll(framePattern)) {
      const result = parseFrame(match[0]);
      result.timestamp = timestamp;
      result.sourceLine = lineIndex + 1;
      records.push({
        id: records.length + 1,
        sourceLine: lineIndex + 1,
        timestamp,
        direction: detectedDirection !== '未知方向'
          ? detectedDirection
          : result.header?.direction ?? '未知方向',
        result,
      });
    }
  }
  return records;
}

export function getBatchStats(records: readonly BatchRecord[]): BatchStats {
  const stats: BatchStats = {
    total: records.length,
    success: 0,
    failed: 0,
    uplink: 0,
    downlink: 0,
    unknownDirection: 0,
    messageTypes: new Map(),
  };
  for (const record of records) {
    if (record.result.ok) stats.success += 1;
    else stats.failed += 1;
    if (record.direction === '终端→平台') stats.uplink += 1;
    else if (record.direction === '平台→终端') stats.downlink += 1;
    else stats.unknownDirection += 1;
    const id = record.result.header?.messageId ?? '解析失败';
    const current = stats.messageTypes.get(id);
    stats.messageTypes.set(id, {
      name: record.result.header?.messageName ?? '帧解析失败',
      count: (current?.count ?? 0) + 1,
    });
  }
  return stats;
}
