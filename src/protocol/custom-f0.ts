import { ByteReader, bytesToHex, idHex } from './codec';
import { batteryKeys, bluetoothKeys, gnssKeys, networkKeys, vehicleKeys, weatherKeys, weatherRequestKeys } from './custom-f0/dictionaries';
import { decodeGnss, parseCustomParameters, parseKeyValues } from './custom-f0/key-values';
import { decodeText, enumText, rawRest, readNode, textNode } from './messages/utils';
import type { BodyDecodeResult, FieldNode } from './types';
import { field } from './types';

const subtypeNames: Readonly<Record<number, string>> = {
  0x01: '车载通信数据',
  0x02: '电动车电池数据',
  0x03: '通信卡网络信息',
  0x04: '蓝牙信息',
  0x05: '定位模块信息',
  0x10: 'OTA 升级',
  0x11: '自定义调测',
  0x20: '参数指令',
  0x21: '天气数据请求',
  0x22: '故障码主动上报',
};

const parameterTypes = { 1: '车辆控制器参数', 2: '音效设置参数', 3: '外设参数' } as const;
const upgradeTypes = {
  0x01: 'T-BOX MCU', 0x02: 'T-BOX BLE', 0x03: 'T-BOX Modem', 0x04: '车身 - PCU',
  0x05: '车身 - VCU', 0x06: '车身 - 仪表', 0x07: '车身 - 电池', 0x08: '车身 - ABS',
  0x09: '车身 - OBC', 0x0a: '车身 - SMK', 0x0b: '车身 - 防盗器', 0x0c: '车身 - 灯光系统',
  0x0e: '车身 - 雷达系统',
} as const;

function decodeOtaCommand(reader: ByteReader): BodyDecodeResult {
  const fields: FieldNode[] = [readNode(reader, '流水号', 2, () => reader.u16())];
  const warnings: string[] = [];
  const upgradeType = reader.u8('升级类型');
  const downloadType = reader.u8('下载类型');
  const downloadTypes = { 1: 'HTTP', 2: 'FTP', 3: 'TCP' };
  fields.push(
    field('升级类型', idHex(upgradeType, 2), { display: enumText(upgradeTypes, upgradeType) }),
    field('下载类型', idHex(downloadType, 2), { display: enumText(downloadTypes, downloadType) }),
  );
  const urlLength = reader.u16('下载地址长度');
  fields.push(field('下载地址长度', urlLength, { unit: '字节' }), textNode(reader, '下载地址', urlLength, 'ascii'));
  if (reader.remaining >= 2) {
    const port = readNode(reader, 'FTP 端口号', 2, () => reader.u16());
    if (port.value === 0xffff) port.display = '无效值';
    fields.push(port);
  } else if (downloadType === 2) {
    warnings.push('FTP 下载缺少端口号');
  }
  if (reader.remaining > 0) {
    const accountLength = reader.u8('FTP 帐户长度');
    fields.push(field('FTP 帐户长度', accountLength, { unit: '字节' }), textNode(reader, 'FTP 帐户', accountLength, 'ascii'));
  } else if (downloadType === 2) {
    warnings.push('FTP 下载缺少帐户字段');
  }
  if (reader.remaining > 0) {
    const passwordLength = reader.u8('FTP 密码长度');
    fields.push(field('FTP 密码长度', passwordLength, { unit: '字节' }), textNode(reader, 'FTP 密码', passwordLength, 'ascii'));
  } else if (downloadType === 2) {
    warnings.push('FTP 下载缺少密码字段');
  }
  return { fields, warnings, summary: `OTA ${enumText(upgradeTypes, upgradeType)}，${enumText(downloadTypes, downloadType)}` };
}

function decodeOtaResult(reader: ByteReader): BodyDecodeResult {
  const fields = [readNode(reader, '流水号', 2, () => reader.u16())];
  const status = reader.u8('升级状态');
  const reason = reader.u8('升级失败说明');
  const statuses = { 0: '升级成功', 1: '升级失败' };
  const reasons = { 0: '无', 1: '请求报文数据长度有误', 2: '响应时间过长', 3: '固件包校验不通过', 4: '固件包缓存区中不存在' };
  fields.push(
    field('升级状态', status, { display: enumText(statuses, status) }),
    field('升级失败说明', reason, { display: enumText(reasons, reason) }),
  );
  return { fields, summary: enumText(statuses, status) };
}

function decodeParameters(reader: ByteReader, uplink: boolean): BodyDecodeResult {
  const warnings: string[] = [];
  const parameterType = reader.u8('参数类型');
  const operation = reader.u8(uplink ? '上传类型' : '指令类型');
  const operations: Readonly<Record<number, string>> = uplink
    ? { 1: '参数设置应答', 2: '参数查询应答', 3: '主动上传' }
    : { 1: '参数设置', 2: '参数查询' };
  const fields: FieldNode[] = [
    field('参数类型', parameterType, { display: enumText(parameterTypes, parameterType) }),
    field(uplink ? '上传类型' : '指令类型', operation, { display: enumText(operations, operation) }),
  ];
  if (uplink) {
    const serial = readNode(reader, '流水号', 2, () => reader.u16());
    if (operation === 3 && serial.value === 0xffff) serial.display = '主动上传，无效值';
    fields.push(serial);
  }
  const count = reader.u8('参数个数');
  fields.push(field('参数个数', count));
  const parsed = parseCustomParameters(reader, count, parameterType);
  warnings.push(...parsed.warnings);
  fields.push(field('参数键值对', parsed.fields.length, { children: parsed.fields }));
  if (reader.remaining) {
    warnings.push(`参数列表后存在 ${reader.remaining} 字节额外数据`);
    fields.push(rawRest(reader, '额外数据'));
  }
  return { fields, warnings, summary: `${enumText(parameterTypes, parameterType)}，${enumText(operations, operation)}，${count} 项` };
}

function decodeWeather(reader: ByteReader, uplink: boolean): BodyDecodeResult {
  const dataType = reader.u8(uplink ? '请求数据类型' : '参数类型');
  const fields = [field(uplink ? '请求数据类型' : '参数类型', dataType, { display: enumText({ 1: '天气数据' }, dataType) })];
  if (dataType !== 1) {
    if (reader.remaining) fields.push(rawRest(reader, '预留类型数据'));
    return { fields, summary: enumText({ 1: '天气数据' }, dataType) };
  }
  const parsed = parseKeyValues(reader.rest(), 2, uplink ? weatherRequestKeys : weatherKeys);
  fields.push(field(uplink ? '请求数据参考依据' : '天气应答数据', parsed.fields.length, { children: parsed.fields }));
  return { fields, warnings: parsed.warnings, summary: `天气数据，${parsed.fields.length} 项` };
}

function decodeFaults(reader: ByteReader): BodyDecodeResult {
  const warnings: string[] = [];
  const fields: FieldNode[] = [readNode(reader, '故障上报时间', 6, () => reader.bcdTime())];
  const position = reader.bytes(12, '故障码上报位置');
  fields.push(field('故障码上报位置', undefined, { length: 12, raw: bytesToHex(position), children: decodeGnss(position) }));
  const count = reader.u8('故障码数量');
  fields.push(field('故障码数量', count));
  const faults: FieldNode[] = [];
  for (let index = 0; index < count; index += 1) {
    if (reader.remaining < 2) {
      warnings.push(`故障码列表截断：声明 ${count} 个，实际 ${faults.length} 个`);
      break;
    }
    const code = reader.u8('故障码');
    const status = reader.u8('故障状态');
    faults.push(field(`${index + 1}. 故障码 ${idHex(code, 2)}`, status, {
      display: status === 0 ? '故障解除' : status === 1 ? '故障触发' : `未知状态 ${status}`,
      length: 2,
    }));
  }
  fields.push(field('故障码列表', faults.length, { children: faults }));
  if (reader.remaining) {
    warnings.push(`故障码列表后存在 ${reader.remaining} 字节额外数据`);
    fields.push(rawRest(reader, '额外数据'));
  }
  return { fields, warnings, summary: `${faults.length}/${count} 个故障码` };
}

function decodePassthrough(body: Uint8Array, uplink: boolean): BodyDecodeResult {
  if (body.length < 2) {
    return {
      fields: [field('透传原始数据', bytesToHex(body))],
      warnings: ['透传消息头长度不足：需要 0xF0 和数据类型共 2 字节'],
      summary: '自定义透传（头部截断）',
    };
  }
  const reader = new ByteReader(body);
  const marker = reader.u8();
  const type = reader.u8();
  const typeName = subtypeNames[type] ?? '未知透传类型';
  const fields: FieldNode[] = [
    field('透传消息 ID', idHex(marker, 2), { display: marker === 0xf0 ? '自定义透传' : '非自定义透传标识' }),
    field('透传数据类型', idHex(type, 2), { display: typeName }),
  ];
  const warnings: string[] = [];
  if (marker !== 0xf0) {
    warnings.push(`透传消息 ID 应为 0xF0，实际为 ${idHex(marker, 2)}`);
    if (reader.remaining) fields.push(rawRest(reader));
    return { fields, warnings, summary: `${typeName}（标识异常）` };
  }
  let summary = typeName;
  try {
    if (type >= 0x01 && type <= 0x05) {
      if (!uplink) {
        if (reader.remaining) {
          warnings.push('下行查询指令按协议不含键值数据，已保留额外数据');
          fields.push(rawRest(reader, '额外数据'));
        }
        summary = `${typeName}查询指令`;
      } else {
        const definitions = [undefined, vehicleKeys, batteryKeys, networkKeys, bluetoothKeys, gnssKeys][type]!;
        const parsed = parseKeyValues(reader.rest(), type === 1 ? 4 : 2, definitions);
        warnings.push(...parsed.warnings);
        fields.push(field('键值对', parsed.fields.length, { children: parsed.fields }));
        summary = `${typeName}，${parsed.fields.length} 项`;
      }
    } else if (type === 0x10) {
      const result = uplink ? decodeOtaResult(reader) : decodeOtaCommand(reader);
      fields.push(...result.fields);
      if (result.warnings) warnings.push(...result.warnings);
      summary = result.summary ?? typeName;
    } else if (type === 0x11) {
      if (uplink) fields.push(readNode(reader, '应答流水号', 2, () => reader.u16()));
      const data = reader.rest();
      const text = decodeText(data, 'ascii');
      fields.push(field(uplink ? '回复数据' : '调测数据', text, { length: data.length, raw: bytesToHex(data) }));
      summary = `${typeName}${uplink ? '应答' : '指令'}：${text}`;
    } else if (type === 0x20) {
      const result = decodeParameters(reader, uplink);
      fields.push(...result.fields);
      if (result.warnings) warnings.push(...result.warnings);
      summary = result.summary ?? typeName;
    } else if (type === 0x21) {
      const result = decodeWeather(reader, uplink);
      fields.push(...result.fields);
      if (result.warnings) warnings.push(...result.warnings);
      summary = result.summary ?? typeName;
    } else if (type === 0x22 && uplink) {
      const result = decodeFaults(reader);
      fields.push(...result.fields);
      if (result.warnings) warnings.push(...result.warnings);
      summary = result.summary ?? typeName;
    } else {
      if (reader.remaining) fields.push(rawRest(reader, '透传原始数据'));
      if (type === 0x22) warnings.push('故障码主动上报仅定义于 0900 上行透传');
      else warnings.push(`未定义的自定义透传类型 ${idHex(type, 2)}，已保留原始数据`);
    }
  } catch (error) {
    warnings.push(`自定义透传解析中断：${error instanceof Error ? error.message : String(error)}`);
    if (reader.remaining) fields.push(rawRest(reader, '未解析数据'));
    summary = `${typeName}（部分解析失败）`;
  }
  return { fields, warnings, summary };
}

export function decodeUplinkPassthrough(body: Uint8Array): BodyDecodeResult {
  return decodePassthrough(body, true);
}

export function decodeDownlinkPassthrough(body: Uint8Array): BodyDecodeResult {
  return decodePassthrough(body, false);
}
