import { activeBits, ByteReader, bytesToHex, idHex } from './codec';
import { alarmNames, locationStatusNames } from './location-constants';
import { decodeF4Extension } from './f4-registry';
import { decodeStandardAttachment } from './location-attachments';
import { readNode } from './messages/utils';
import type { BodyDecodeResult, FieldNode } from './types';
import { field } from './types';

interface LocationBase {
  node: FieldNode;
  latitude: number;
  longitude: number;
  speed: number;
  time: string;
}

export function parseLocationBase(reader: ByteReader, warnings: string[] = []): LocationBase {
  const alarm = reader.u32('报警标志');
  const status = reader.u32('状态');
  const latitudeRaw = reader.u32('纬度');
  const longitudeRaw = reader.u32('经度');
  const altitude = reader.u16('高程');
  const speed = reader.u16('速度') / 10;
  const direction = reader.u16('方向');
  const timeStart = reader.pos;
  let time: string;
  try {
    time = reader.bcdTime();
  } catch {
    time = bytesToHex(reader.data.subarray(timeStart, timeStart + 6));
    warnings.push(`位置时间 BCD 无效：${time}`);
  }
  const latitude = latitudeRaw / 1e6 * ((status & 0x04) ? -1 : 1);
  const longitude = longitudeRaw / 1e6 * ((status & 0x08) ? -1 : 1);
  const alarmBits = activeBits(alarm, alarmNames);
  const statusBits = activeBits(status, locationStatusNames);
  const node = field('位置基本信息', undefined, {
    offset: 0,
    length: 28,
    children: [
      field('报警标志', idHex(alarm), {
        display: alarmBits.join('、') || '无报警',
        children: alarmBits.map((name) => field(name, 1)),
      }),
      field('状态', idHex(status), {
        display: statusBits.join('、') || '无置位状态',
        children: statusBits.map((name) => field(name, 1)),
      }),
      field('纬度', latitude, { display: `${latitude.toFixed(6)}°`, raw: idHex(latitudeRaw) }),
      field('经度', longitude, { display: `${longitude.toFixed(6)}°`, raw: idHex(longitudeRaw) }),
      field('高程', altitude, { unit: 'm' }),
      field('速度', speed, { unit: 'km/h' }),
      field('方向', direction, { unit: '°' }),
      field('时间', time),
    ],
  });
  return { node, latitude, longitude, speed, time };
}

function decodeF4(data: Uint8Array, warnings: string[]): FieldNode[] {
  const reader = new ByteReader(data);
  const fields: FieldNode[] = [];
  while (reader.remaining >= 3) {
    const offset = reader.pos;
    const id = reader.u16('厂商扩展 ID');
    const length = reader.u8('厂商扩展长度');
    if (reader.remaining < length) {
      warnings.push(`${idHex(id)} 扩展数据截断：声明 ${length}，剩余 ${reader.remaining}`);
      fields.push(field(`${idHex(id)} 厂商扩展（截断）`, bytesToHex(reader.rest()), { offset }));
      break;
    }
    const extensionData = reader.bytes(length);
    try {
      const decoded = decodeF4Extension(id, extensionData);
      if (decoded.warnings) warnings.push(...decoded.warnings);
      fields.push(field(decoded.name, decoded.value, {
        display: decoded.display,
        unit: decoded.unit,
        offset,
        length: length + 3,
        raw: bytesToHex(extensionData),
        children: decoded.children,
      }));
    } catch (error) {
      warnings.push(`${idHex(id)} 扩展解析失败：${error instanceof Error ? error.message : String(error)}`);
      fields.push(field(`${idHex(id)} 厂商扩展（原始）`, bytesToHex(extensionData), { offset, length: length + 3 }));
    }
  }
  if (reader.remaining) warnings.push(`0xF4 扩展末尾剩余 ${reader.remaining} 字节，无法构成扩展头`);
  return fields;
}

export function decodeLocationBody(body: Uint8Array): BodyDecodeResult {
  const reader = new ByteReader(body);
  const warnings: string[] = [];
  const base = parseLocationBase(reader, warnings);
  const fields: FieldNode[] = [base.node];
  let attachmentCount = 0;
  while (reader.remaining >= 2) {
    const offset = reader.pos;
    const id = reader.u8('附加信息 ID');
    const length = reader.u8('附加信息长度');
    if (reader.remaining < length) {
      warnings.push(`${idHex(id, 2)} 附加信息截断：声明 ${length}，剩余 ${reader.remaining}`);
      fields.push(field(`${idHex(id, 2)} 附加信息（截断）`, bytesToHex(reader.rest()), { offset }));
      break;
    }
    const data = reader.bytes(length);
    attachmentCount += 1;
    if (id === 0xf4) {
      fields.push(...decodeF4(data, warnings));
      continue;
    }
    try {
      const decoded = decodeStandardAttachment(id, data);
      decoded.offset = offset;
      decoded.length = length + 2;
      fields.push(decoded);
    } catch (error) {
      warnings.push(`${idHex(id, 2)} 附加信息解析失败：${error instanceof Error ? error.message : String(error)}`);
      fields.push(field(`${idHex(id, 2)} 附加信息（原始）`, bytesToHex(data), { offset, length: length + 2 }));
    }
  }
  if (reader.remaining) warnings.push(`位置附加信息末尾剩余 ${reader.remaining} 字节`);
  return {
    fields,
    warnings,
    summary: `${base.time}｜${base.latitude.toFixed(6)}, ${base.longitude.toFixed(6)}｜${base.speed} km/h｜${attachmentCount} 个附加项`,
  };
}

export function decodeBatchLocation(body: Uint8Array): BodyDecodeResult {
  const reader = new ByteReader(body);
  const count = reader.u16('数据项个数');
  const type = reader.u8('位置数据类型');
  const fields: FieldNode[] = [
    field('数据项个数', count),
    field('位置数据类型', type, { display: type === 0 ? '正常位置批量汇报' : type === 1 ? '盲区补报' : `未知 (${type})` }),
  ];
  const warnings: string[] = [];
  for (let index = 0; index < count; index += 1) {
    if (reader.remaining < 2) {
      warnings.push(`位置数据项 ${index + 1} 截断，缺少长度字段`);
      break;
    }
    const length = reader.u16('位置汇报数据体长度');
    if (reader.remaining < length) {
      warnings.push(`位置数据项 ${index + 1} 截断：声明 ${length}，剩余 ${reader.remaining}`);
      fields.push(field(`位置 ${index + 1}（截断）`, bytesToHex(reader.rest())));
      break;
    }
    const data = reader.bytes(length);
    try {
      const decoded = decodeLocationBody(data);
      fields.push(field(`位置 ${index + 1}`, undefined, { display: decoded.summary, children: decoded.fields }));
      if (decoded.warnings) warnings.push(...decoded.warnings.map((warning) => `位置 ${index + 1}：${warning}`));
    } catch (error) {
      warnings.push(`位置 ${index + 1} 解析失败：${error instanceof Error ? error.message : String(error)}`);
      fields.push(field(`位置 ${index + 1}（原始）`, bytesToHex(data)));
    }
  }
  if (reader.remaining) warnings.push(`批量位置结束后仍有 ${reader.remaining} 字节`);
  return { fields, warnings, summary: `${count} 条${type === 1 ? '盲区补报' : '批量位置'}` };
}

export function decodeVehicleControlResponse(body: Uint8Array): BodyDecodeResult {
  const reader = new ByteReader(body);
  const serial = readNode(reader, '应答流水号', 2, () => reader.u16());
  const location = decodeLocationBody(reader.rest());
  return {
    fields: [serial, ...location.fields],
    warnings: location.warnings,
    summary: `车辆控制应答：${location.summary}`,
  };
}
