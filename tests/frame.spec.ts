import { describe, expect, it } from 'vitest';
import { bytesToHex, unescapeBody, xorChecksum } from '../src/protocol/codec';
import { parseFrame } from '../src/protocol/frame';

function makeFrame(content: number[]): string {
  const checksum = xorChecksum(Uint8Array.from(content));
  const escaped: number[] = [];
  for (const byte of [...content, checksum]) {
    if (byte === 0x7e) escaped.push(0x7d, 0x02);
    else if (byte === 0x7d) escaped.push(0x7d, 0x01);
    else escaped.push(byte);
  }
  return bytesToHex(Uint8Array.from([0x7e, ...escaped, 0x7e]));
}

const phone2019 = [0, 0, 0, 0, 0, 1, 0x23, 0x45, 0x67, 0x89];

describe('帧层解析', () => {
  it('解析 2019 消息头和空消息体', () => {
    const result = parseFrame(makeFrame([0x00, 0x02, 0x40, 0x00, 0x01, ...phone2019, 0x00, 0x7e]));
    expect(result.errors).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.header?.messageId).toBe('0x0002');
    expect(result.header?.protocolVersion).toBe('2019');
    expect(result.header?.phone).toBe('00000000000123456789');
    expect(result.header?.serialNumber).toBe(126);
    expect(result.rawHex).toContain('7D 02');
    expect(result.checksumValid).toBe(true);
  });

  it('解析 2011 消息头', () => {
    const result = parseFrame(makeFrame([0x00, 0x02, 0x00, 0x00, 0, 0, 0, 0x12, 0x34, 0x56, 0x00, 0x01]));
    expect(result.ok).toBe(true);
    expect(result.header?.protocolVersion).toBe('2011');
    expect(result.header?.phone).toBe('000000123456');
  });

  it('识别校验错误和 Body 长度不一致', () => {
    const frame = makeFrame([0x00, 0x02, 0x40, 0x01, 0x01, ...phone2019, 0x00, 0x01]);
    const result = parseFrame(frame);
    expect(result.ok).toBe(false);
    expect(result.errors.some((item) => item.includes('长度不一致'))).toBe(true);
    expect(result.checksumValid).toBe(true);
  });

  it('拒绝未知转义序列', () => {
    const result = parseFrame('7E 00 02 7D 03 7E');
    expect(result.ok).toBe(false);
    expect(result.errors[0]).toContain('未知转义序列');
  });
});

describe('字节工具', () => {
  it('还原两种转义字节', () => {
    expect(bytesToHex(unescapeBody(Uint8Array.from([0x7d, 0x01, 0x7d, 0x02])))).toBe('7D 7E');
  });
});
