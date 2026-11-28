import { describe, expect, it } from 'vitest';
import { decodeMessage } from '../src/protocol/registry';
import { parseTerminalParameterBody } from '../src/protocol/terminal-params';

describe('标准消息体', () => {
  it('解析平台通用应答', () => {
    const result = decodeMessage(0x8001, Uint8Array.from([0x00, 0x35, 0x02, 0x00, 0x00]));
    expect(result.summary).toContain('0x0200');
    expect(result.fields[2].display).toBe('成功/确认');
  });

  it('按版本解析终端注册固定长度字段', () => {
    const body = new Uint8Array(2 + 2 + 11 + 30 + 30 + 1 + 6);
    body.set([0x00, 0x2c, 0x00, 0x01], 0);
    body.set(new TextEncoder().encode('MANUFACT001'), 4);
    body[75] = 1;
    body.set(new TextEncoder().encode('TEST01'), 76);
    const result = decodeMessage(0x0100, body, 1);
    expect(result.warnings).toBeUndefined();
    expect(result.fields[2].value).toBe('MANUFACT001');
    expect(result.fields[5].display).toBe('蓝色');
  });

  it('解析摄像头命令全部字段', () => {
    const result = decodeMessage(0x8801, Uint8Array.from([1, 0, 2, 0, 5, 1, 2, 8, 100, 50, 50, 80]));
    expect(result.warnings).toBeUndefined();
    expect(result.fields).toHaveLength(10);
    expect(result.fields[1].display).toBe('2 张');
  });
});

describe('终端参数', () => {
  it('解析数值、枚举和开关参数', () => {
    const body = Uint8Array.from([
      2,
      0, 0, 0, 1, 4, 0, 0, 0, 30,
      0, 0, 0xf0, 0x20, 1, 1,
    ]);
    const result = parseTerminalParameterBody(body, false);
    expect(result.warnings).toEqual([]);
    expect(result.fields).toHaveLength(3);
    expect(result.fields[1].children?.[2].value).toBe(30);
    expect(result.fields[2].children?.[2].display).toBe('开启');
  });

  it('解析内嵌表定义的 20 字节激烈驾驶参数', () => {
    const body = Uint8Array.from([
      1, 0, 0, 0xf3, 0x70, 20,
      0, 0, 0, 7, 0, 5, 0, 50, 0, 0,
      0, 5, 0, 50, 0, 0, 0, 5, 0, 50,
    ]);
    const result = parseTerminalParameterBody(body, false);
    expect(result.warnings).toEqual([]);
    expect(result.fields[1].children?.[2].children).toHaveLength(9);
  });
});
