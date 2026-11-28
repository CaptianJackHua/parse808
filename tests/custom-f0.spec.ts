import { describe, expect, it } from 'vitest';
import { bytesToHex } from '../src/protocol/codec';
import { decodeDownlinkPassthrough, decodeUplinkPassthrough } from '../src/protocol/custom-f0';
import { decodeMessage } from '../src/protocol/registry';
import type { FieldNode } from '../src/protocol/types';

function children(fields: FieldNode[], name: string): FieldNode[] {
  const node = fields.find((item) => item.name === name || item.name.endsWith(name));
  expect(node, `缺少字段 ${name}`).toBeDefined();
  return node?.children ?? [];
}

function f32(value: number): number[] {
  const buffer = new ArrayBuffer(4);
  new DataView(buffer).setFloat32(0, value, false);
  return Array.from(new Uint8Array(buffer));
}

describe('0900/8900 自定义透传', () => {
  it('解析车载四字节键、车型和新旧车速', () => {
    const body = Uint8Array.from([
      0xf0, 0x01,
      0xf0, 0x09, 0x00, 0x02, 4, ...f32(36.5),
      0xff, 0xfe, 0x00, 0x02, 1, 25,
      0xf0, 0x09, 0x00, 0x10, 1, 88,
    ]);
    const result = decodeMessage(0x0900, body);
    const items = children(result.fields, '键值对');
    expect(items).toHaveLength(3);
    expect(items[0].name).toContain('绿驹');
    expect(items[0].display).toBe('36.5');
    expect(items[1].display).toBe('旧版 1 字节车速');
    expect(items[1].value).toBe(25);
    expect(items[2].unit).toBe('%');
    expect(result.warnings).toEqual([]);
  });

  it('解析电池数组、位域及故障列表', () => {
    const body = Uint8Array.from([
      0xf0, 0x02,
      0x01, 0x02, 1, 96,
      0x01, 0x04, 4, ...f32(52.4),
      0x01, 0x0a, 4, 0x0d, 0x80, 0x0d, 0x81,
      0x02, 0x00, 2, 0x04, 0x41,
      0x03, 0x00, 4, 0x12, 1, 0x12, 0,
    ]);
    const result = decodeUplinkPassthrough(body);
    const items = children(result.fields, '键值对');
    expect(items[1].value).toBeCloseTo(52.4);
    expect(items[2].value).toEqual([3456, 3457]);
    expect(children([items[3]], '电池工作状态').find((item) => item.name === '充电状态')?.value).toBe('正在充电');
    expect(children([items[4]], '电池故障列表')).toHaveLength(2);
    expect(items[4].display).toBe('2 个故障');
  });

  it('解析网络、蓝牙和定位模组键值', () => {
    const network = decodeUplinkPassthrough(Uint8Array.from([
      0xf0, 0x03, 0, 1, 4, 0x31, 0x32, 0x33, 0x34, 0, 4, 1, 2, 0, 5, 1, 3,
    ]));
    const networkItems = children(network.fields, '键值对');
    expect(networkItems[0].value).toBe('1234');
    expect(networkItems[1].display).toBe('电信');
    expect(networkItems[2].display).toBe('4G');

    const bluetooth = decodeUplinkPassthrough(Uint8Array.from([
      0xf0, 0x04, 0, 1, 6, 1, 2, 3, 4, 5, 6, 0, 2, 1, 0xc5, 0, 3, 1, 2,
    ]));
    const bluetoothItems = children(bluetooth.fields, '键值对');
    expect(bluetoothItems[0].value).toBe('01:02:03:04:05:06');
    expect(bluetoothItems[1].value).toBe(-59);
    expect(bluetoothItems[2].display).toBe('已连接，ID 2');

    const gnss = decodeUplinkPassthrough(Uint8Array.from([
      0xf0, 0x05, 0, 1, 3, 0x41, 0x42, 0x43, 0, 0, 6, 0x26, 0x11, 0x19, 0x12, 0x26, 0x03,
    ]));
    const gnssItems = children(gnss.fields, '键值对');
    expect(gnssItems[0].value).toBe('ABC');
    expect(gnssItems[1].value).toBe('2026-11-19 12:26:03');
  });

  it('按文档解析 OTA 下发条件字段和上行结果', () => {
    const command = decodeDownlinkPassthrough(Uint8Array.from([
      0xf0, 0x10, 0x12, 0x34, 2, 2, 0, 4, 0x68, 0x74, 0x74, 0x70,
      0x01, 0xbb, 4, 0x75, 0x73, 0x65, 0x72, 4, 0x70, 0x61, 0x73, 0x73,
    ]));
    expect(command.fields.find((item) => item.name === 'FTP 端口号')?.value).toBe(443);
    expect(command.fields.find((item) => item.name === 'FTP 帐户')?.value).toBe('user');
    expect(command.fields.find((item) => item.name === 'FTP 密码')?.value).toBe('pass');
    expect(command.warnings).toEqual([]);

    const result = decodeUplinkPassthrough(Uint8Array.from([0xf0, 0x10, 0x12, 0x34, 1, 3]));
    expect(result.fields[3].display).toBe('升级失败');
    expect(result.fields[4].display).toBe('固件包校验不通过');
  });

  it('解析调测指令与带流水号的应答', () => {
    const command = decodeDownlinkPassthrough(Uint8Array.from([0xf0, 0x11, 0x41, 0x54, 0x2b, 0x56, 0x45, 0x52]));
    expect(command.fields[2].value).toBe('AT+VER');
    expect(command.fields[2].length).toBe(6);
    const response = decodeUplinkPassthrough(Uint8Array.from([0xf0, 0x11, 0x00, 0x09, 0x4f, 0x4b]));
    expect(response.fields[2].value).toBe(9);
    expect(response.fields[3].value).toBe('OK');
  });

  it('区分 0x20 参数下行设置和上行主动上报布局', () => {
    const downlink = decodeDownlinkPassthrough(Uint8Array.from([
      0xf0, 0x20, 1, 1, 2, 0, 6, 1, 1, 0x10, 0x07, 1, 1,
    ]));
    const downItems = children(downlink.fields, '参数键值对');
    expect(downItems[0].display).toBe('开启');
    expect(downItems[1].display).toBe('开启');

    const uplink = decodeUplinkPassthrough(Uint8Array.from([
      0xf0, 0x20, 3, 3, 0xff, 0xff, 1, 0, 5, 2, 0, 3,
    ]));
    expect(uplink.fields[3].display).toBe('主动上传');
    expect(uplink.fields[4].display).toBe('主动上传，无效值');
    const upItems = children(uplink.fields, '参数键值对');
    expect(upItems[0].name).toContain('NFC 账号');
    expect(upItems[0].children?.map((item) => item.name)).toEqual(['账户 1', '账户 2']);
  });

  it('解析天气主动请求和平台应答', () => {
    const request = decodeUplinkPassthrough(Uint8Array.from([
      0xf0, 0x21, 1, 0, 1, 1, 0,
      0, 2, 12, 0, 0, 0, 1, 0x01, 0x8f, 0x0c, 0x80, 0x06, 0xf0, 0x52, 0x80,
    ]));
    const requestItems = children(request.fields, '请求数据参考依据');
    const position = children([requestItems[1]], 'GNSS 定位');
    expect(position[1].value).toBeCloseTo(26.152064);
    expect(position[2].value).toBeCloseTo(116.413056);

    const response = decodeDownlinkPassthrough(Uint8Array.from([
      0xf0, 0x21, 1, 0, 1, 1, 1, 0, 2, 1, 28, 0, 4, 1, 0xfb, 0, 5, 1, 5,
    ]));
    const responseItems = children(response.fields, '天气应答数据');
    expect(responseItems[0].display).toBe('晴');
    expect(responseItems[1].value).toBe(28);
    expect(responseItems[2].value).toBe(-5);
    expect(responseItems[3].display).toBe('东南风');
  });

  it('按 V5.6 内嵌表解析故障码时间、位置和列表', () => {
    const result = decodeUplinkPassthrough(Uint8Array.from([
      0xf0, 0x22, 0x26, 0x11, 0x19, 0x12, 0x30, 0x00,
      0, 0, 0, 1, 0x01, 0x8f, 0x0c, 0x80, 0x06, 0xf0, 0x52, 0x80,
      2, 0x12, 1, 0x34, 0,
    ]));
    expect(result.fields[2].value).toBe('2026-11-19 12:30:00');
    const position = children([result.fields[3]], '故障码上报位置');
    expect(position[1].value).toBeCloseTo(26.152064);
    const faults = children(result.fields, '故障码列表');
    expect(faults[0].display).toBe('故障触发');
    expect(faults[1].display).toBe('故障解除');
    expect(result.summary).toBe('2/2 个故障码');
  });

  it('未知类型、无效标识和截断键值均降级并保留原始数据', () => {
    const unknown = decodeUplinkPassthrough(Uint8Array.from([0xf0, 0x7f, 1, 2, 3]));
    expect(unknown.fields[2].value).toBe('01 02 03');
    expect(unknown.warnings?.[0]).toContain('未定义');

    const invalid = decodeUplinkPassthrough(Uint8Array.from([0xf1, 1, 2]));
    expect(invalid.warnings?.[0]).toContain('0xF0');

    const truncated = decodeUplinkPassthrough(Uint8Array.from([0xf0, 3, 0, 1, 5, 0x31, 0x32]));
    expect(bytesToHex(Uint8Array.from([0x31, 0x32]))).toBe('31 32');
    expect(truncated.warnings?.[0]).toContain('数据截断');
  });

  it('参数和故障数量不符时保留已解析项并给出警告', () => {
    const parameters = decodeUplinkPassthrough(Uint8Array.from([0xf0, 0x20, 1, 2, 0, 1, 2, 0, 6, 1, 1]));
    expect(parameters.warnings?.[0]).toContain('头部截断');
    expect(children(parameters.fields, '参数键值对')).toHaveLength(1);

    const faults = decodeUplinkPassthrough(Uint8Array.from([
      0xf0, 0x22, 0x26, 1, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 2, 1, 1,
    ]));
    expect(faults.warnings?.[0]).toContain('列表截断');
    expect(children(faults.fields, '故障码列表')).toHaveLength(1);
  });
});
