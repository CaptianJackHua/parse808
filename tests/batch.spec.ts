import { describe, expect, it } from 'vitest';
import { getBatchStats, parseBatchLog } from '../src/batch';
import { bytesToHex, xorChecksum } from '../src/protocol/codec';

function heartbeat(serial = 1): string {
  const content = [0x00, 0x02, 0x00, 0x00, 0, 0, 0, 0x12, 0x34, 0x56, serial >> 8, serial & 0xff];
  const checksum = xorChecksum(Uint8Array.from(content));
  return bytesToHex(Uint8Array.from([0x7e, ...content, checksum, 0x7e]));
}

describe('批量日志解析', () => {
  it('从同一行提取多帧并保留时间戳、方向和行号', () => {
    const text = `无报文日志行\n2026-11-19 10:20:30.123 上行 ${heartbeat(1).replaceAll(' ', '')} ${heartbeat(2)}`;
    const records = parseBatchLog(text);
    expect(records).toHaveLength(2);
    expect(records.map((record) => record.result.header?.serialNumber)).toEqual([1, 2]);
    expect(records[0].sourceLine).toBe(2);
    expect(records[0].timestamp).toBe('2026-11-19 10:20:30.123');
    expect(records.every((record) => record.direction === '终端→平台')).toBe(true);
  });

  it('识别下行、仅时间和 0x 分隔格式', () => {
    const frame = `0x${heartbeat(3).replaceAll(' ', ' 0x')}`;
    const records = parseBatchLog(`[12:30:45] 平台->终端 发送 ${frame}`);
    expect(records).toHaveLength(1);
    expect(records[0].timestamp).toBe('12:30:45');
    expect(records[0].direction).toBe('平台→终端');
    expect(records[0].result.ok).toBe(true);
  });

  it('混排坏帧与好帧时隔离单帧错误', () => {
    const records = parseBatchLog(`7E 00 02 7D 03 7E\n${heartbeat(4)}\n无帧`);
    expect(records).toHaveLength(2);
    expect(records[0].result.ok).toBe(false);
    expect(records[1].result.ok).toBe(true);
    const stats = getBatchStats(records);
    expect(stats.total).toBe(2);
    expect(stats.failed).toBe(1);
    expect(stats.success).toBe(1);
    expect(stats.messageTypes.get('0x0002')?.count).toBe(1);
    expect(stats.messageTypes.get('解析失败')?.count).toBe(1);
  });

  it('忽略无帧行并统计上下行', () => {
    const records = parseBatchLog(`${heartbeat(1)}\n${heartbeat(2)}\n纯文本`);
    const stats = getBatchStats(records);
    expect(stats.total).toBe(2);
    expect(stats.uplink).toBe(2);
    expect(stats.downlink).toBe(0);
    expect(stats.success).toBe(2);
  });
});
