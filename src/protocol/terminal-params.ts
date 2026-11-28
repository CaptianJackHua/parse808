import { activeBits, ByteReader, bytesToHex, formatNumber, idHex } from './codec';
import { alarmNames } from './location-constants';
import { enumText, readNode } from './messages/utils';
import type { FieldNode } from './types';
import { field } from './types';

type ParameterType = 'u8' | 'u16' | 'u32' | 'i32' | 'string' | 'bit32' | 'photo32' | 'f370' | 'bytes';

interface ParameterDefinition {
  name: string;
  type: ParameterType;
  unit?: string;
  scale?: number;
  enums?: Readonly<Record<number, string>>;
  length?: number;
}

const onOff = { 0: '关闭', 1: '开启' } as const;
const definitions: Record<number, ParameterDefinition> = {
  0x0001: { name: '终端心跳发送间隔', type: 'u32', unit: 's', length: 4 },
  0x0010: { name: '主服务器 APN', type: 'string' },
  0x0013: { name: '主服务器地址', type: 'string' },
  0x0017: { name: '备用服务器地址', type: 'string' },
  0x0020: { name: '位置汇报策略', type: 'u32', length: 4, enums: { 0: '定时汇报', 1: '定距汇报', 2: '定时和定距汇报' } },
  0x0027: { name: '休眠时汇报时间间隔', type: 'u32', unit: 's', length: 4 },
  0x0028: { name: '紧急报警时汇报时间间隔', type: 'u32', unit: 's', length: 4 },
  0x0029: { name: '缺省时间汇报间隔', type: 'u32', unit: 's', length: 4 },
  0x002c: { name: '缺省距离汇报间隔', type: 'u32', unit: 'm', length: 4 },
  0x0030: { name: '拐点补传角度', type: 'u32', unit: '°', length: 4 },
  0x0050: { name: '报警屏蔽字', type: 'bit32', length: 4 },
  0x0052: { name: '报警拍摄开关', type: 'bit32', length: 4 },
  0x0053: { name: '报警拍摄存储标志', type: 'bit32', length: 4 },
  0x0054: { name: '关键报警标志', type: 'bit32', length: 4 },
  0x0055: { name: '最高速度', type: 'u32', unit: 'km/h', length: 4 },
  0x0056: { name: '超速持续时间', type: 'u32', unit: 's', length: 4 },
  0x005d: { name: '碰撞报警参数', type: 'u32', length: 4 },
  0x005e: { name: '侧翻报警角度', type: 'u16', unit: '°', length: 2 },
  0x005f: { name: '环境温度高温告警阈值', type: 'i32', scale: 0.1, unit: '℃', length: 4 },
  0x0064: { name: '定时拍照控制', type: 'photo32', length: 4 },
  0x0065: { name: '定距拍照控制', type: 'photo32', length: 4 },
  0xf000: { name: '震动灵敏度档位', type: 'u8', length: 1 },
  0xf011: { name: '工作模式切换', type: 'u8', length: 1, enums: { 0: '普通模式', 1: '定时模式' } },
  0xf012: { name: '定时模式定位上传间隔', type: 'u32', unit: 's', length: 4 },
  0xf013: { name: '分级限制车辆/分级锁车', type: 'u8', length: 1, enums: { 0: '不限制', 1: '初级', 2: '中级', 3: '高级' } },
  0xf020: { name: '蓝牙感应模式开关', type: 'u8', length: 1, enums: onOff },
  0xf021: { name: '一键启动开关', type: 'u8', length: 1, enums: onOff },
  0xf022: { name: '自动下电开关', type: 'u8', length: 1, enums: onOff },
  0xf023: { name: '自动设防开关', type: 'u8', length: 1, enums: onOff },
  0xf024: { name: '自动下电时间', type: 'u8', unit: 's', length: 1 },
  0xf030: { name: '车辆数据上报周期', type: 'u8', unit: 's', length: 1 },
  0xf031: { name: '电池数据上报周期', type: 'u8', unit: 's', length: 1 },
  0xf032: { name: '电车电池低电量阈值', type: 'u8', unit: '%', length: 1 },
  0xf033: { name: '电车电池超低电量阈值', type: 'u8', unit: '%', length: 1 },
  0xf370: { name: '激烈驾驶检测功能参数', type: 'f370', length: 20 },
};

function parseF370(reader: ByteReader): FieldNode[] {
  const enable = reader.u32('激烈驾驶报警使能');
  const names = ['急加速报警', '急减速报警', '急转弯报警', '怠速报警', '异常熄火报警', '空挡滑行报警', '发动机超转报警'];
  return [
    field('激烈驾驶报警使能', idHex(enable), { children: activeBits(enable, names).map((name) => field(name, '开启')) }),
    field('急加速报警时间阈值', reader.u16(), { unit: 's' }),
    field('急加速重力加速度阈值', reader.u16(), { unit: '0.01g' }),
    field('预留', reader.u16()),
    field('急减速报警时间阈值', reader.u16(), { unit: 's' }),
    field('急减速重力加速度阈值', reader.u16(), { unit: '0.01g' }),
    field('预留', reader.u16()),
    field('急转弯报警时间阈值', reader.u16(), { unit: 's' }),
    field('急转弯重力加速度阈值', reader.u16(), { unit: '0.01g' }),
  ];
}

function decodeParameterValue(id: number, data: Uint8Array, warnings: string[]): FieldNode {
  const definition = definitions[id];
  if (!definition) return field('未知参数值', bytesToHex(data));
  if (definition.length !== undefined && definition.length !== data.length) {
    warnings.push(`${idHex(id)} ${definition.name}声明长度 ${data.length}，预期 ${definition.length}`);
  }
  const reader = new ByteReader(data);
  const children: FieldNode[] = [];
  let value: unknown = bytesToHex(data);
  let display: string | undefined;
  if (definition.type === 'string') value = new TextDecoder('gbk').decode(data).replace(/\0+$/g, '');
  else if (definition.type === 'u8') value = reader.u8();
  else if (definition.type === 'u16') value = reader.u16();
  else if (definition.type === 'u32' || definition.type === 'bit32' || definition.type === 'photo32') value = reader.u32();
  else if (definition.type === 'i32') value = reader.i32();
  else if (definition.type === 'f370') {
    children.push(...parseF370(reader));
    value = undefined;
  }
  if (typeof value === 'number') {
    if (definition.type === 'bit32') {
      display = activeBits(value, alarmNames).join('、') || '无置位报警';
      children.push(...activeBits(value, alarmNames).map((name) => field(name, 1)));
    } else if (definition.type === 'photo32') {
      children.push(
        field('拍照通道', activeBits(value, ['通道 1', '通道 2', '通道 3', '通道 4', '通道 5']).join('、') || '无'),
        field('上传/存储通道', activeBits(value, ['通道 1', '通道 2', '通道 3', '通道 4', '通道 5'], 8).join('、') || '无'),
        field('时间/距离单位', (value & 0x10000) ? (id === 0x0064 ? '分钟' : '千米') : (id === 0x0064 ? '秒' : '米')),
        field('间隔', value >>> 17),
      );
      display = idHex(value);
    } else if (definition.enums) display = enumText(definition.enums, value);
    if (definition.scale && display === undefined) {
      value *= definition.scale;
      display = formatNumber(value as number, 2);
    }
  }
  if (id === 0x005d && typeof value === 'number') {
    children.push(field('碰撞时间', value & 0xff, { unit: 'ms' }), field('碰撞加速度', ((value >> 8) & 0xff) / 10, { unit: 'g' }));
  }
  return field(definition.name, value, { display, unit: definition.unit, raw: bytesToHex(data), length: data.length, children: children.length ? children : undefined });
}

export function parseTerminalParameters(reader: ByteReader, count: number): { fields: FieldNode[]; warnings: string[] } {
  const fields: FieldNode[] = [];
  const warnings: string[] = [];
  for (let index = 0; index < count; index += 1) {
    if (reader.remaining < 5) {
      warnings.push(`参数项 ${index + 1} 截断，无法读取参数 ID 和长度`);
      break;
    }
    const offset = reader.pos;
    const id = reader.u32('参数 ID');
    const length = reader.u8('参数长度');
    if (reader.remaining < length) {
      warnings.push(`${idHex(id)} 参数值截断：声明 ${length}，剩余 ${reader.remaining}`);
      fields.push(field(`${index + 1}. ${definitions[id]?.name ?? '未知参数'}`, undefined, {
        offset,
        children: [field('参数 ID', idHex(id)), field('声明长度', length), field('原始数据', bytesToHex(reader.rest()))],
      }));
      break;
    }
    const data = reader.bytes(length, '参数值');
    fields.push(field(`${index + 1}. ${definitions[id]?.name ?? '未知参数'}`, undefined, {
      offset,
      length: length + 5,
      children: [field('参数 ID', idHex(id)), field('参数长度', length), decodeParameterValue(id, data, warnings)],
    }));
  }
  if (reader.remaining > 0) warnings.push(`参数列表结束后仍有 ${reader.remaining} 字节未消费`);
  return { fields, warnings };
}

export function parseTerminalParameterBody(body: Uint8Array, response: boolean) {
  const reader = new ByteReader(body);
  const fields: FieldNode[] = [];
  if (response) fields.push(readNode(reader, '应答流水号', 2, () => reader.u16()));
  const count = reader.u8(response ? '应答参数个数' : '参数总数');
  fields.push(field(response ? '应答参数个数' : '参数总数', count));
  const parsed = parseTerminalParameters(reader, count);
  fields.push(...parsed.fields);
  return { fields, warnings: parsed.warnings, summary: `${count} 个终端参数` };
}

export function getTerminalParameterDefinitions(): Readonly<Record<number, ParameterDefinition>> {
  return definitions;
}
