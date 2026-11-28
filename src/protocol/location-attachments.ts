import { activeBits, ByteReader, bytesToHex, idHex } from './codec';
import { enumText } from './messages/utils';
import type { FieldNode } from './types';
import { field } from './types';

function parseIntenseDriving(data: Uint8Array): FieldNode {
  const reader = new ByteReader(data);
  const event = data[5];
  const fields: FieldNode[] = [
    field('报警 ID', reader.u32()),
    field('标志状态', reader.u8(), { display: enumText({ 0: '不可用', 1: '开始标志', 2: '结束标志' }, data[4]) }),
    field('报警/事件类型', event, { display: enumText({ 1: '急加速报警', 2: '急减速报警', 3: '急转弯报警', 4: '怠速报警', 5: '异常熄火报警', 6: '空挡滑行报警', 7: '发动机超转报警' }, event) }),
    field('报警时间阈值', reader.u16(), { unit: 's' }),
    field('报警阈值 1', reader.u16(), { unit: event >= 1 && event <= 3 ? '0.01g' : 'km/h' }),
    field('报警阈值 2', reader.u16(), { unit: event >= 4 && event <= 7 ? 'RPM' : undefined }),
    field('车速', reader.u8(), { unit: 'km/h' }),
    field('高程', reader.u16(), { unit: 'm' }),
    field('纬度', reader.u32() / 1e6, { unit: '°' }),
    field('经度', reader.u32() / 1e6, { unit: '°' }),
    field('日期时间', reader.bcdTime()),
    field('车辆状态', idHex(reader.u16())),
    field('报警标识号', bytesToHex(reader.bytes(39))),
  ];
  return field('激烈驾驶报警', undefined, { children: fields });
}

function parseDriverState(data: Uint8Array): FieldNode {
  const reader = new ByteReader(data);
  const event = data[5];
  const fields: FieldNode[] = [
    field('报警 ID', reader.u32()),
    field('标志状态', reader.u8(), { display: enumText({ 0: '不可用', 1: '开始标志', 2: '结束标志' }, data[4]) }),
    field('报警/事件类型', event, { display: enumText({ 1: '疲劳驾驶报警', 2: '接打电话报警', 3: '抽烟报警', 4: '分神驾驶报警', 5: '驾驶员异常报警', 0x10: '主动抓拍事件', 0x11: '驾驶员变更事件', 0x1a: '驾驶员未匹配事件' }, event) }),
    field('疲劳程度', reader.u8()),
    field('预留', bytesToHex(reader.bytes(4))),
    field('车速', reader.u8(), { unit: 'km/h' }),
    field('高程', reader.u16(), { unit: 'm' }),
    field('纬度', reader.u32() / 1e6, { unit: '°' }),
    field('经度', reader.u32() / 1e6, { unit: '°' }),
    field('日期时间', reader.bcdTime()),
    field('车辆状态', idHex(reader.u16())),
  ];
  const mediaCount = reader.remaining ? reader.u8() : 0;
  fields.push(field('报警附加多媒体信息总数', mediaCount));
  if (reader.remaining) fields.push(field('多媒体信息列表（原始）', bytesToHex(reader.rest())));
  return field('驾驶员状态监测报警', undefined, { children: fields });
}

function parseBlindSpot(data: Uint8Array): FieldNode {
  const reader = new ByteReader(data);
  const event = data[5];
  return field('盲区监测报警', undefined, {
    children: [
      field('报警 ID', reader.u32()),
      field('标志状态', reader.u8(), { display: enumText({ 0: '不可用', 1: '开始标志', 2: '结束标志' }, data[4]) }),
      field('报警/事件类型', event, { display: enumText({ 1: '后方接近报警', 2: '左侧后方接近报警', 3: '右侧后方接近报警', 0x1a: '车厢内人员接近报警', 0x1b: '油箱人员接近报警' }, event) }),
      field('车速', reader.u8(), { unit: 'km/h' }),
      field('高程', reader.u16(), { unit: 'm' }),
      field('纬度', reader.u32() / 1e6, { unit: '°' }),
      field('经度', reader.u32() / 1e6, { unit: '°' }),
      field('日期时间', reader.bcdTime()),
      field('车辆状态', idHex(reader.u16())),
      field('报警标识号', bytesToHex(reader.bytes(16))),
    ],
  });
}

export function decodeStandardAttachment(id: number, data: Uint8Array): FieldNode {
  const reader = new ByteReader(data);
  switch (id) {
    case 0x01: return field('里程', reader.u32() / 10, { unit: 'km', raw: bytesToHex(data) });
    case 0x02: return field('油量', reader.u16() / 10, { unit: 'L', raw: bytesToHex(data) });
    case 0x03: return field('行驶记录速度', reader.u16() / 10, { unit: 'km/h', raw: bytesToHex(data) });
    case 0x04: return field('需要人工确认报警事件', idHex(reader.u16()), { raw: bytesToHex(data) });
    case 0x05: return field('胎压', Array.from(data, (value) => `${value} kg`).join('、'), { raw: bytesToHex(data) });
    case 0x06: return field('车厢温度', reader.i16(), { unit: '℃', raw: bytesToHex(data) });
    case 0x14: {
      const value = reader.u32();
      return field('视频相关报警', idHex(value), { children: activeBits(value, ['视频信号丢失', '视频信号遮挡', '存储单元故障', '其他视频设备故障', '客车超员', '异常驾驶行为', '特殊报警录像达到存储阈值']).map((name) => field(name, 1)) });
    }
    case 0x15:
    case 0x16: {
      const value = reader.u32();
      const channels = Array.from({ length: 32 }, (_, index) => `逻辑通道 ${index + 1}`);
      return field(id === 0x15 ? '视频信号丢失报警状态' : '视频信号遮挡报警状态', idHex(value), {
        children: activeBits(value, channels).map((name) => field(name, 1)),
      });
    }
    case 0x17: {
      const value = reader.u16();
      const storage = [...Array.from({ length: 12 }, (_, index) => `主存储器 ${index + 1}`), ...Array.from({ length: 4 }, (_, index) => `灾备存储装置 ${index + 1}`)];
      return field('存储器故障报警状态', idHex(value), { children: activeBits(value, storage).map((name) => field(name, '故障')) });
    }
    case 0x30: return field('无线通信网络信号强度', reader.u8(), { raw: bytesToHex(data) });
    case 0x31: return field('GNSS 定位卫星数', reader.u8(), { unit: '颗', raw: bytesToHex(data) });
    case 0x70: return parseIntenseDriving(data);
    case 0xfa: return data.length === 42 ? parseBlindSpot(data) : parseDriverState(data);
    default: return field(`${idHex(id, 2)} 未知标准附加项`, bytesToHex(data), { length: data.length });
  }
}
