import { activeBits, ByteReader, bytesToHex, formatNumber, idHex } from './codec';
import { decodeText, enumText } from './messages/utils';
import type { FieldNode } from './types';
import { field } from './types';

interface ExtensionResult {
  name: string;
  value?: unknown;
  display?: string;
  unit?: string;
  children?: FieldNode[];
  warnings?: string[];
}

const terminalAlarms = [
  '震动告警', '拆除告警', '内部电池低电告警', '车辆运动提醒', '车辆静止提醒', '车载通信故障告警',
  '车辆轮动告警', '无定位信号告警', '环境温度高温告警', '电机速度超速告警', '电池 SOC 低电量告警', '电池 SOC 超低电量告警',
];
const binary = (off: string, on: string) => ({ 0: off, 1: on });

function fixedLength(reader: ByteReader, length: number, expected: number, name: string, warnings: string[]): boolean {
  if (length === expected) return true;
  warnings.push(`${name}长度 ${length}，预期 ${expected}，按可用数据解析`);
  return reader.remaining >= Math.min(length, expected);
}

function parseParking(data: Uint8Array): FieldNode[] {
  const reader = new ByteReader(data);
  const fields: FieldNode[] = [
    field('报警 ID', reader.u32()),
    field('标志状态', reader.u8(), { display: enumText({ 0: '不可用', 1: '开始标志', 2: '结束标志' }, data[4]) }),
    field('报警/事件类型', reader.u8(), { display: enumText({ 1: '停车人员入侵报警', 2: '停车碰撞报警' }, data[5]) }),
    field('报警级别', reader.u8(), { display: enumText({ 1: '一级报警', 2: '二级报警' }, data[6]) }),
    field('车速', reader.u8(), { unit: 'km/h' }),
    field('高程', reader.u16(), { unit: 'm' }),
  ];
  const latitude = reader.u32();
  const longitude = reader.u32();
  fields.push(
    field('纬度', latitude / 1e6, { unit: '°' }),
    field('经度', longitude / 1e6, { unit: '°' }),
    field('日期时间', reader.bcdTime()),
    field('车辆状态', idHex(reader.u16())),
    field('报警标识号', undefined, {
      children: [
        field('终端 ID', decodeText(reader.bytes(7), 'ascii')),
        field('时间', reader.bcdTime()),
        field('序号', reader.u8()),
        field('附件数量', reader.u8()),
        field('预留', reader.u8()),
      ],
    }),
  );
  return fields;
}

export function decodeF4Extension(id: number, data: Uint8Array): ExtensionResult {
  const reader = new ByteReader(data);
  const warnings: string[] = [];
  const length = data.length;
  const hex = idHex(id);
  const result = (name: string, value?: unknown, display?: string, unit?: string, children?: FieldNode[]): ExtensionResult => ({
    name: `${hex} ${name}`, value, display, unit, children, warnings: warnings.length ? warnings : undefined,
  });
  switch (id) {
    case 0x0002: {
      fixedLength(reader, length, 1, '四急事件', warnings);
      const value = reader.u8();
      const bits = activeBits(value, ['急减速', '急加速', '急转弯', '急刹车']);
      return result('四急事件', value, bits.join('、') || '无', undefined, bits.map((name) => field(name, 1)));
    }
    case 0x0003: {
      fixedLength(reader, length, 2, '终端告警', warnings);
      const value = reader.u16();
      const bits = activeBits(value, terminalAlarms);
      return result('终端告警', idHex(value), bits.join('、') || '无', undefined, bits.map((name) => field(name, 1)));
    }
    case 0x0004: {
      const value = reader.u8();
      return result('定位类型', value, enumText({ 0: '单点（标准 GNSS）', 1: '浮点（RTK Float）', 2: '固定（RTK Fixed）', 3: '惯导（INS 推算）' }, value));
    }
    case 0x000d: {
      const value = reader.u8();
      return result('车辆防盗状态', value, enumText(binary('撤防状态', '设防状态'), value));
    }
    case 0x000e: {
      const value = reader.u8();
      return result('终端节电状态', value, enumText(binary('工作状态', '低功耗/休眠状态'), value));
    }
    case 0x000f: {
      const value = reader.u8();
      return result('外电接入状态', value, enumText(binary('未接入外电', '已接入外电'), value));
    }
    case 0x0010: {
      const value = reader.u8();
      return result('内部电池附加状态', value, (value & 1) ? '充电中' : '未充电');
    }
    case 0x0011: return result('终端内部电池电量', reader.u8(), undefined, '%');
    case 0x0012: return result('外电电压', reader.u16() / 100, undefined, 'V');
    case 0x0013: return result('外电电量', reader.u8(), undefined, '%');
    case 0x0014: return result('电机超速告警时速', reader.f32(), formatNumber(reader.data.length >= 4 ? new DataView(data.buffer, data.byteOffset).getFloat32(0, false) : 0, 3), 'km/h');
    case 0x0015: return result('环境温度高温告警温度', reader.i32() / 10, undefined, '℃');
    case 0x0020: {
      const count = reader.u8('基站个数');
      const children: FieldNode[] = [field('基站个数', count)];
      for (let index = 0; index < count && reader.remaining >= 10; index += 1) {
        children.push(field(`基站 ${index + 1}`, undefined, {
          children: [field('MCC', reader.u16()), field('MNC', reader.u8()), field('LAC', reader.u16()), field('CELL ID', reader.u32()), field('信号强度', reader.u8())],
        }));
      }
      if (reader.remaining) warnings.push(`基站数据剩余 ${reader.remaining} 字节`);
      return result('基站数据', count, `${count} 个基站`, undefined, children);
    }
    case 0x0021: {
      const count = reader.u8('WiFi 个数');
      const children: FieldNode[] = [field('WiFi 个数', count)];
      for (let index = 0; index < count && reader.remaining >= 7; index += 1) {
        children.push(field(`WiFi ${index + 1}`, undefined, {
          children: [field('MAC', bytesToHex(reader.bytes(6), ':')), field('信号强度', reader.i8(), { unit: 'dBm' })],
        }));
      }
      if (reader.remaining) warnings.push(`WiFi 数据剩余 ${reader.remaining} 字节`);
      return result('WiFi 数据', count, `${count} 个 WiFi`, undefined, children);
    }
    case 0x0022: return result('OBD 行驶里程', reader.u32(), undefined, 'm');
    case 0x0023: return result('OBD 燃油消耗量', reader.u32(), undefined, 'ml');
    case 0x0024: {
      const value = reader.u8();
      return result('车辆控制应答', value, enumText({ 0: '成功', 1: '失败', 2: '消息有误', 3: '不支持' }, value));
    }
    case 0x0030: {
      const value = reader.u8();
      return result('上下电状态', value, enumText(binary('下电状态', '上电状态'), value));
    }
    case 0x0031: {
      const value = reader.u8();
      return result('发动机状态', value, enumText(binary('熄火状态', '运行状态'), value));
    }
    case 0x0032: {
      const value = reader.u8();
      return result('龙头锁状态', value, enumText(binary('关闭状态', '开启状态'), value));
    }
    case 0x0033: {
      const value = reader.u8();
      return result('座桶锁状态', value, enumText(binary('关闭状态', '开启状态'), value));
    }
    case 0x0040:
    case 0x0041: {
      const temperature = id === 0x0040;
      const children: FieldNode[] = [];
      for (let index = 0; index < 5 && reader.remaining >= 2; index += 1) {
        const raw = reader.u16();
        const invalid = raw === (temperature ? 0x7fff : 0xffff);
        const signed = temperature && raw > 0x7fff ? raw - 0x10000 : raw;
        children.push(field(`第 ${index + 1} 路`, invalid ? '未接传感器' : signed / 10, { unit: temperature ? '℃' : '%RH', raw: idHex(raw) }));
      }
      if (length !== 10) warnings.push(`${temperature ? '温度' : '湿度'}传感器长度 ${length}，预期 10`);
      return result(temperature ? '多路温度传感器' : '多路湿度传感器', undefined, undefined, undefined, children);
    }
    case 0x0050: return result('人数统计', reader.u8(), undefined, '人');
    case 0x0051:
      if (length !== 42) warnings.push(`停车监控报警长度 ${length}，预期 42`);
      return result('停车监控系统报警', undefined, undefined, undefined, parseParking(data));
    default:
      return { name: `${hex} 未知厂商扩展`, value: bytesToHex(data) };
  }
}
