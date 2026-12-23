import { describe, expect, it } from 'vitest';
import {
  authenticationBody,
  buildFrame,
  downlinkPassthroughBody,
  generalResponseBody,
  locationBody,
  registrationBody,
  registrationResponseBody,
  setParametersBody,
  textMessageBody,
  u32,
} from '../src/protocol/encode';
import { parseFrame } from '../src/protocol/frame';
import type { FieldNode } from '../src/protocol/types';

function findField(fields: FieldNode[], name: string): FieldNode | undefined {
  for (const node of fields) {
    if (node.name === name) return node;
    const found = node.children ? findField(node.children, name) : undefined;
    if (found) return found;
  }
  return undefined;
}

const phone = '000000123456';

describe('报文构造', () => {
  it('构造心跳帧并可被解析器还原', () => {
    const frame = buildFrame({ messageId: 0x0002, phone, serial: 7, body: new Uint8Array() });
    const result = parseFrame(frame);
    expect(result.ok).toBe(true);
    expect(result.checksumValid).toBe(true);
    expect(result.header?.messageId).toBe('0x0002');
    expect(result.header?.serialNumber).toBe(7);
    expect(result.header?.phone).toBe(phone);
    expect(result.header?.bodyLength).toBe(0);
  });

  it('消息体包含 7E 和 7D 时正确转义并还原', () => {
    const body = downlinkPassthroughBody(0x11, '7E7D7E');
    const frame = buildFrame({ messageId: 0x8900, phone, serial: 1, body });
    expect(frame).toContain('7D 02');
    expect(frame).toContain('7D 01');
    const result = parseFrame(frame);
    expect(result.ok).toBe(true);
    expect(result.bodyHex).toBe('F0 11 7E 7D 7E');
  });

  it('注册应答字段与解析结果一致', () => {
    const frame = buildFrame({
      messageId: 0x8100,
      phone,
      serial: 1,
      body: registrationResponseBody(1, 0, 'AUTH-2026'),
    });
    const result = parseFrame(frame);
    expect(result.ok).toBe(true);
    expect(findField(result.bodyFields, '应答流水号')?.value).toBe(1);
    expect(findField(result.bodyFields, '结果')?.display).toBe('成功');
    expect(findField(result.bodyFields, '鉴权码')?.value).toBe('AUTH-2026');
  });

  it('设置终端参数按 TLV 写入并被参数解析器识别', () => {
    const body = setParametersBody([
      { id: 0x0001, data: u32(60) },
      { id: 0x0020, data: u32(2) },
    ]);
    const result = parseFrame(buildFrame({ messageId: 0x8103, phone, serial: 2, body }));
    expect(result.ok).toBe(true);
    expect(findField(result.bodyFields, '参数总数')?.value).toBe(2);
    expect(findField(result.bodyFields, '终端心跳发送间隔')?.value).toBe(60);
    expect(findField(result.bodyFields, '位置汇报策略')?.display).toBe('定时和定距汇报');
  });

  it('终端注册支持中文车牌与固定长度字段补齐', () => {
    const body = registrationBody({
      province: 11,
      city: 1,
      manufacturer: 'TEST1',
      model: 'JT808-T1',
      terminalId: '1234567',
      plateColor: 2,
      plate: '京A12345',
    });
    const result = parseFrame(buildFrame({ messageId: 0x0100, phone, serial: 3, body }));
    expect(result.ok).toBe(true);
    expect(findField(result.bodyFields, '制造商 ID')?.value).toBe('TEST1');
    expect(findField(result.bodyFields, '终端型号')?.value).toBe('JT808-T1');
    expect(findField(result.bodyFields, '车牌颜色')?.display).toBe('黄色');
    expect(findField(result.bodyFields, '车牌')?.value).toBe('京A12345');
  });

  it('文本信息按 GBK 编码且长度与内容一致', () => {
    const body = textMessageBody(0x0c, 1, '请减速慢行');
    const result = parseFrame(buildFrame({ messageId: 0x8300, phone, serial: 4, body }));
    expect(result.ok).toBe(true);
    expect(findField(result.bodyFields, '文本信息')?.value).toBe('请减速慢行');
  });

  it('位置汇报编码经纬度、速度与 BCD 时间', () => {
    const body = locationBody({
      alarm: 0,
      status: 0x02,
      latitude: 39.908722,
      longitude: 116.397499,
      altitude: 30,
      speed: 45.5,
      direction: 90,
      time: '2026-11-25T10:30:00',
    });
    const result = parseFrame(buildFrame({ messageId: 0x0200, phone, serial: 5, body }));
    expect(result.ok).toBe(true);
    expect(findField(result.bodyFields, '纬度')?.display).toBe('39.908722°');
    expect(findField(result.bodyFields, '经度')?.display).toBe('116.397499°');
    expect(findField(result.bodyFields, '速度')?.value).toBe(45.5);
    expect(findField(result.bodyFields, '时间')?.value).toBe('2026-11-25 10:30:00');
  });

  it('南纬西经通过状态位表达为负值', () => {
    const body = locationBody({
      alarm: 0,
      status: 0,
      latitude: -33.8688,
      longitude: -70.6693,
      altitude: 0,
      speed: 0,
      direction: 0,
      time: '2026-11-25T00:00:00',
    });
    const result = parseFrame(buildFrame({ messageId: 0x0200, phone, serial: 6, body }));
    expect(result.ok).toBe(true);
    expect(findField(result.bodyFields, '纬度')?.value).toBeCloseTo(-33.8688, 6);
    expect(findField(result.bodyFields, '经度')?.value).toBeCloseTo(-70.6693, 6);
  });

  it('2019 消息头使用 10 字节手机号并标记版本', () => {
    const frame = buildFrame({
      messageId: 0x0102,
      phone: '12345678901234567890',
      serial: 8,
      body: authenticationBody('AUTH'),
      version2019: true,
    });
    const result = parseFrame(frame);
    expect(result.ok).toBe(true);
    expect(result.header?.protocolVersion).toBe('2019');
    expect(result.header?.phone).toBe('12345678901234567890');
    expect(result.header?.hasVersion).toBe(true);
  });

  it('手机号不足位时左侧补零，超长时取后 12 位', () => {
    const short = parseFrame(buildFrame({ messageId: 0x0002, phone: '123456', serial: 1 }));
    expect(short.header?.phone).toBe('000000123456');
    const long = parseFrame(buildFrame({ messageId: 0x0002, phone: '9999000000123456', serial: 1 }));
    expect(long.header?.phone).toBe('000000123456');
  });

  it('通用应答保留应答 ID 与结果', () => {
    const result = parseFrame(buildFrame({
      messageId: 0x8001,
      phone,
      serial: 9,
      body: generalResponseBody(4, 0x0200, 0),
    }));
    expect(findField(result.bodyFields, '应答流水号')?.value).toBe(4);
    expect(findField(result.bodyFields, '应答 ID')?.value).toBe('0x0200');
    expect(findField(result.bodyFields, '结果')?.display).toBe('成功/确认');
  });
});
