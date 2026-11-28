import { describe, expect, it } from 'vitest';
import { decodeBatchLocation, decodeLocationBody } from '../src/protocol/location';
import { decodeF4Extension } from '../src/protocol/f4-registry';

function baseLocation(): number[] {
  const bytes = new Uint8Array(28);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 3);
  view.setUint32(4, 0x00480003);
  view.setUint32(8, 31230400);
  view.setUint32(12, 121473700);
  view.setUint16(16, 128);
  view.setUint16(18, 455);
  view.setUint16(20, 90);
  bytes.set([0x26, 0x11, 0x19, 0x12, 0x30, 0], 22);
  return Array.from(bytes);
}

function locationWithAttachments(): Uint8Array {
  const base = baseLocation();
  const f4 = [
    0, 3, 2, 0, 3,
    0, 0x12, 2, 0x04, 0xe2,
    0, 0x40, 10, 0, 123, 0xff, 0xce, 0x7f, 0xff, 0, 200, 0, 210,
  ];
  return Uint8Array.from([...base, 0x30, 1, 25, 0xf4, f4.length, ...f4]);
}

describe('位置信息汇报', () => {
  it('解析基本信息、标准附加项和多个 F4 子项', () => {
    const result = decodeLocationBody(locationWithAttachments());
    expect(result.warnings).toEqual([]);
    expect(result.summary).toContain('31.230400, 121.473700');
    expect(result.summary).toContain('45.5 km/h');
    expect(result.fields).toHaveLength(5);
    expect(result.fields[2].display).toBe('震动告警、拆除告警');
    expect(result.fields[3].value).toBe(12.5);
    expect(result.fields[4].children?.[0].value).toBe(12.3);
    expect(result.fields[4].children?.[1].value).toBe(-5);
    expect(result.fields[4].children?.[2].value).toBe('未接传感器');
  });

  it('隔离未知扩展并保留原始数据', () => {
    const body = Uint8Array.from([...baseLocation(), 0xf4, 5, 0x99, 0x99, 2, 0xaa, 0xbb]);
    const result = decodeLocationBody(body);
    expect(result.fields[1].name).toContain('未知厂商扩展');
    expect(result.fields[1].value).toBe('AA BB');
  });

  it('解析批量位置并复用 0200', () => {
    const location = locationWithAttachments();
    const body = Uint8Array.from([0, 1, 1, 0, location.length, ...location]);
    const result = decodeBatchLocation(body);
    expect(result.warnings).toEqual([]);
    expect(result.summary).toBe('1 条盲区补报');
    expect(result.fields[2].children?.[0].name).toBe('位置基本信息');
  });
});

describe('F4 数值扩展', () => {
  it('解析 IEEE-754 超速值', () => {
    const data = new Uint8Array(4);
    new DataView(data.buffer).setFloat32(0, 88.125, false);
    expect(decodeF4Extension(0x0014, data).value).toBeCloseTo(88.125);
  });

  it('解析基站与 WiFi 变长数组', () => {
    const cells = decodeF4Extension(0x0020, Uint8Array.from([1, 0x01, 0xe0, 1, 0x12, 0x34, 0, 0, 0x56, 0x78, 40]));
    expect(cells.children?.[1].children).toHaveLength(5);
    const wifi = decodeF4Extension(0x0021, Uint8Array.from([1, 0, 1, 2, 3, 4, 5, 0xba]));
    expect(wifi.children?.[1].children?.[1].value).toBe(-70);
  });

  it('解析停车监控报警及标识号', () => {
    const data = new Uint8Array(42);
    const view = new DataView(data.buffer);
    view.setUint32(0, 9);
    data.set([1, 2, 2, 30], 4);
    view.setUint16(8, 100);
    view.setUint32(10, 30000000);
    view.setUint32(14, 120000000);
    data.set([0x26, 0x11, 0x19, 0x10, 0, 0], 18);
    view.setUint16(24, 0x8003);
    data.set(new TextEncoder().encode('TERM001'), 26);
    data.set([0x26, 0x11, 0x19, 0x10, 0, 1, 2, 1, 0], 33);
    const result = decodeF4Extension(0x0051, data);
    expect(result.warnings).toBeUndefined();
    expect(result.children).toHaveLength(11);
  });
});
