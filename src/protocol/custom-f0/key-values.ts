import { activeBits, ByteReader, bytesToHex, formatNumber, idHex } from '../codec';
import { locationStatusNames } from '../location-constants';
import { decodeText, enumText } from '../messages/utils';
import type { FieldNode } from '../types';
import { field } from '../types';
import type { CustomParameterDefinition, KeyDefinition } from './dictionaries';
import { peripheralParameters, soundParameters, vehicleModels, vehicleParameters } from './dictionaries';

function decodeBatteryWork(reader: ByteReader): FieldNode[] {
  const value = reader.u16();
  return [
    field('原始值', idHex(value)),
    field('电池状态', enumText({ 1: '电池单独放电', 2: '电池单独充电', 3: '电池单独回馈', 4: '电池组单独加热' }, value & 0x0f)),
    field('充电状态', enumText({ 1: '充电完成', 2: '非法充电', 3: '电池保护', 4: '正在充电' }, (value >> 4) & 0x0f)),
    field('请求应答设备', enumText({ 1: '不需要应答', 2: '充电器应答', 3: 'ECU 应答', 4: 'TBOX 应答' }, (value >> 8) & 0x0f)),
  ];
}

function decodeBatteryState(reader: ByteReader): FieldNode[] {
  const value = reader.u16();
  const twoBit = (shift: number) => (value >> shift) & 0x03;
  const allow = { 0: '不存在该状态', 1: '允许/合法/开/已连接', 2: '禁止/不合法/关/未连接', 3: '预留' };
  return [
    field('原始值', idHex(value)),
    field('充电允许状态', enumText({ 0: '不存在该状态', 1: '允许', 2: '禁止', 3: '预留' }, twoBit(0))),
    field('充电器存在状态', enumText({ 0: '不存在该状态', 1: '合法', 2: '不合法', 3: '预留' }, twoBit(2))),
    field('充电器连接状态', enumText({ 0: '不存在该状态', 1: '未连接', 2: '已连接', 3: '预留' }, twoBit(4))),
    field('整车合法状态', enumText({ 0: '不存在该状态', 1: '合法', 2: '不合法', 3: '预留' }, twoBit(6))),
    field('MOS 放电状态', enumText(allow, twoBit(8))),
    field('MOS 充电状态', enumText(allow, twoBit(10))),
    field('MOS 预放电状态', enumText(allow, twoBit(12))),
  ];
}

export function decodeGnss(data: Uint8Array): FieldNode[] {
  const reader = new ByteReader(data);
  const status = reader.u32();
  const latitude = reader.u32();
  const longitude = reader.u32();
  return [
    field('状态', idHex(status), { children: activeBits(status, locationStatusNames).map((name) => field(name, 1)) }),
    field('纬度', latitude / 1e6 * ((status & 4) ? -1 : 1), { unit: '°' }),
    field('经度', longitude / 1e6 * ((status & 8) ? -1 : 1), { unit: '°' }),
  ];
}

function decodeKeyValue(definition: KeyDefinition | undefined, data: Uint8Array, legacySpeed: boolean): FieldNode {
  if (!definition) return field('未知数据', bytesToHex(data));
  const reader = new ByteReader(data);
  const raw = bytesToHex(data);
  if (legacySpeed) return field(definition.name, reader.u8(), { unit: 'km/h', raw, display: '旧版 1 字节车速' });
  let value: unknown;
  let display: string | undefined;
  let children: FieldNode[] | undefined;
  switch (definition.kind) {
    case 'u8': value = reader.u8(); break;
    case 'u16': value = reader.u16(); break;
    case 'u32': value = reader.u32(); break;
    case 'i8': value = reader.i8(); break;
    case 'f32': {
      const numberValue = reader.f32();
      value = numberValue;
      display = formatNumber(numberValue, 3);
      break;
    }
    case 'time': value = reader.bcdTime(); break;
    case 'string': value = decodeText(data, 'ascii'); break;
    case 'mac': value = bytesToHex(data, ':'); break;
    case 'bytes': value = raw; break;
    case 'u16Array': {
      const values: number[] = [];
      while (reader.remaining >= 2) values.push(reader.u16());
      value = values;
      display = values.join('、');
      break;
    }
    case 'f32Array': {
      const values: number[] = [];
      while (reader.remaining >= 4) values.push(reader.f32());
      value = values;
      display = values.map((item) => formatNumber(item, 2)).join('、');
      break;
    }
    case 'batteryWork': children = decodeBatteryWork(reader); break;
    case 'batteryState': children = decodeBatteryState(reader); break;
    case 'mutual': {
      const state = reader.u8();
      value = state;
      children = [
        field('互认状态', enumText({ 1: '正在互认', 2: '互认暂停', 3: '互认失败', 4: '互认成功' }, state & 0x0f)),
        field('互认倒计时', state >> 4, { unit: 's' }),
      ];
      break;
    }
    case 'faultList': {
      children = [];
      while (reader.remaining >= 2) {
        const code = reader.u8();
        const status = reader.u8();
        children.push(field(`故障 ${idHex(code, 2)}`, status, { display: status === 0 ? '故障解除' : status === 1 ? '故障触发' : `未知状态 ${status}` }));
      }
      value = children.length;
      display = `${children.length} 个故障`;
      break;
    }
    case 'gnss': children = decodeGnss(data); break;
  }
  if (definition.enums && typeof value === 'number') display = enumText(definition.enums, value);
  return field(definition.name, value, { display, unit: definition.unit, raw, length: data.length, children });
}

export function parseKeyValues(
  data: Uint8Array,
  keyWidth: 2 | 4,
  definitions: Readonly<Record<number, KeyDefinition>>,
): { fields: FieldNode[]; warnings: string[] } {
  const reader = new ByteReader(data);
  const fields: FieldNode[] = [];
  const warnings: string[] = [];
  let index = 0;
  while (reader.remaining > 0) {
    index += 1;
    if (reader.remaining < keyWidth + 1) {
      warnings.push(`键值项 ${index} 头部截断，剩余 ${reader.remaining} 字节`);
      fields.push(field(`键值项 ${index}（截断）`, bytesToHex(reader.rest())));
      break;
    }
    const id = keyWidth === 4 ? reader.u32('键 ID') : reader.u16('键 ID');
    const length = reader.u8('数据长度');
    if (reader.remaining < length) {
      warnings.push(`${idHex(id, keyWidth * 2)} 数据截断：声明 ${length}，剩余 ${reader.remaining}`);
      fields.push(field(`${idHex(id, keyWidth * 2)}（截断）`, bytesToHex(reader.rest())));
      break;
    }
    const valueData = reader.bytes(length);
    const key = keyWidth === 4 ? id & 0xffff : id;
    const definition = definitions[key];
    if (definition?.length !== undefined && definition.length !== length && !(keyWidth === 4 && key === 2 && length === 1)) {
      warnings.push(`${idHex(id, keyWidth * 2)} ${definition.name}长度 ${length}，预期 ${definition.length}`);
    }
    const model = keyWidth === 4 ? vehicleModels[id >>> 16] ?? `未知车型 ${idHex(id >>> 16)}` : undefined;
    try {
      const decoded = decodeKeyValue(definition, valueData, keyWidth === 4 && key === 2 && length === 1);
      decoded.name = `${index}. ${idHex(id, keyWidth * 2)}${model ? ` ${model}` : ''} ${decoded.name}`;
      fields.push(decoded);
    } catch (error) {
      warnings.push(`${idHex(id, keyWidth * 2)} 解析失败：${error instanceof Error ? error.message : String(error)}`);
      fields.push(field(`${index}. ${idHex(id, keyWidth * 2)} ${definition?.name ?? '未知数据'}`, bytesToHex(valueData)));
    }
  }
  return { fields, warnings };
}

function parameterDictionary(type: number): Readonly<Record<number, CustomParameterDefinition>> {
  if (type === 1) return vehicleParameters;
  if (type === 2) return soundParameters;
  return peripheralParameters;
}

export function parseCustomParameters(reader: ByteReader, count: number, type: number): { fields: FieldNode[]; warnings: string[] } {
  const fields: FieldNode[] = [];
  const warnings: string[] = [];
  const definitions = parameterDictionary(type);
  for (let index = 0; index < count; index += 1) {
    if (reader.remaining < 3) {
      warnings.push(`自定义参数 ${index + 1} 头部截断`);
      break;
    }
    const id = reader.u16('参数 ID');
    const length = reader.u8('参数长度');
    if (reader.remaining < length) {
      warnings.push(`${idHex(id)} 参数值截断：声明 ${length}，剩余 ${reader.remaining}`);
      break;
    }
    const data = reader.bytes(length);
    const definition = definitions[id];
    const valueReader = new ByteReader(data);
    let value: unknown = bytesToHex(data);
    let display: string | undefined;
    let children: FieldNode[] | undefined;
    try {
      if (definition?.kind === 'empty') {
        value = length ? valueReader.u8() : '无数据';
        if (value === 0xff) display = '无效值（查询）';
      } else if (definition?.kind === 'accounts') {
        const accounts = valueReader.u16();
        value = idHex(accounts);
        children = activeBits(accounts, Array.from({ length: 16 }, (_, bit) => `账户 ${bit + 1}`)).map((name) => field(name, '已录入'));
      } else if (definition?.kind === 'bcd') {
        value = valueReader.bcd(length);
      } else if (length === 1 || length === 2 || length === 4) {
        value = length === 1 ? valueReader.u8() : length === 2 ? valueReader.u16() : valueReader.u32();
        if (definition?.enums && typeof value === 'number') display = enumText(definition.enums, value);
      }
    } catch (error) {
      warnings.push(`${idHex(id)} 参数值解析失败：${error instanceof Error ? error.message : String(error)}`);
    }
    fields.push(field(`${index + 1}. ${idHex(id)} ${definition?.name ?? '未知参数'}`, value, {
      display,
      unit: definition?.unit,
      raw: bytesToHex(data),
      length: length + 3,
      children,
    }));
  }
  return { fields, warnings };
}
