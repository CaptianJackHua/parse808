import { bytesToHex, ByteReader, hexToBytes, idHex, normalizeHex, unescapeBody, xorChecksum } from './codec';
import { decodeMessage, getMessageDefinition } from './registry';
import type { FieldNode, MessageHeader, ParseResult } from './types';
import { field } from './types';

function raw(bytes: Uint8Array, start: number, length: number): string {
  return bytesToHex(bytes.subarray(start, start + length));
}

function readBcdSafe(reader: ByteReader, length: number, label: string, warnings: string[]): string {
  const start = reader.pos;
  try {
    return reader.bcd(length, label);
  } catch (error) {
    reader.pos = start + length;
    warnings.push(error instanceof Error ? error.message : String(error));
    return bytesToHex(reader.data.subarray(start, start + length));
  }
}

function encryptionName(value: number): string {
  if (value === 0) return '未加密';
  if (value === 1) return 'RSA';
  return `保留加密方式 (${value})`;
}

export function parseFrame(input: string): ParseResult {
  let rawHex = '';
  try {
    rawHex = normalizeHex(input);
    const frame = hexToBytes(rawHex);
    if (frame.length < 2 || frame[0] !== 0x7e || frame[frame.length - 1] !== 0x7e) {
      throw new Error('报文必须以 7E 开头和结尾');
    }
    const unescaped = unescapeBody(frame.subarray(1, -1));
    const unescapedHex = bytesToHex(unescaped);
    if (unescaped.length < 13) throw new Error('消息头或校验码长度不足');

    const packet = unescaped.subarray(0, -1);
    const actualChecksum = unescaped[unescaped.length - 1];
    const expectedChecksum = xorChecksum(packet);
    const reader = new ByteReader(packet);
    const warnings: string[] = [];
    const errors: string[] = [];
    const headerFields: FieldNode[] = [];

    let start = reader.pos;
    const messageId = reader.u16('消息 ID');
    const definition = getMessageDefinition(messageId);
    headerFields.push(field('消息 ID', idHex(messageId), {
      display: `${idHex(messageId)} ${definition?.name ?? '未知消息'}`,
      offset: start,
      length: 2,
      raw: raw(packet, start, 2),
    }));

    start = reader.pos;
    const attributes = reader.u16('消息体属性');
    const bodyLength = attributes & 0x03ff;
    const encryption = (attributes >> 10) & 0x07;
    const isSubpackage = (attributes & 0x2000) !== 0;
    const hasVersion = (attributes & 0x4000) !== 0;
    headerFields.push(field('消息体属性', idHex(attributes), {
      offset: start,
      length: 2,
      raw: raw(packet, start, 2),
      children: [
        field('消息体长度', bodyLength, { unit: '字节' }),
        field('加密方式', encryption, { display: encryptionName(encryption) }),
        field('分包标志', isSubpackage ? '是' : '否'),
        field('版本标识', hasVersion ? '2019' : '2011'),
      ],
    }));

    let versionNumber: number | undefined;
    if (hasVersion) {
      start = reader.pos;
      versionNumber = reader.u8('协议版本号');
      headerFields.push(field('协议版本号', versionNumber, { offset: start, length: 1, raw: raw(packet, start, 1) }));
    }

    start = reader.pos;
    const phoneLength = hasVersion ? 10 : 6;
    const phone = readBcdSafe(reader, phoneLength, '终端手机号', warnings);
    headerFields.push(field('终端手机号', phone, { offset: start, length: phoneLength, raw: raw(packet, start, phoneLength) }));

    start = reader.pos;
    const serialNumber = reader.u16('消息流水号');
    headerFields.push(field('消息流水号', serialNumber, { offset: start, length: 2, raw: raw(packet, start, 2) }));

    let totalPackages: number | undefined;
    let packageIndex: number | undefined;
    if (isSubpackage) {
      start = reader.pos;
      totalPackages = reader.u16('消息总包数');
      packageIndex = reader.u16('包序号');
      headerFields.push(field('消息包封装项', undefined, {
        offset: start,
        length: 4,
        raw: raw(packet, start, 4),
        children: [field('消息总包数', totalPackages), field('包序号', packageIndex)],
      }));
    }

    const headerLength = reader.pos;
    if (reader.remaining < 0) throw new Error('消息头长度不足');
    const body = packet.subarray(headerLength);
    const actualBodyLength = body.length;
    if (bodyLength !== actualBodyLength) {
      errors.push(`消息体长度不一致：声明 ${bodyLength} 字节，实际 ${actualBodyLength} 字节`);
    }
    const checksumValid = expectedChecksum === actualChecksum;
    if (!checksumValid) {
      errors.push(`校验码错误：计算值 ${idHex(expectedChecksum, 2)}，报文值 ${idHex(actualChecksum, 2)}`);
    }

    const header: MessageHeader = {
      messageId: idHex(messageId),
      messageName: definition?.name ?? '未知消息',
      direction: definition?.direction ?? '未知方向',
      bodyLength,
      actualBodyLength,
      encryption,
      encryptionName: encryptionName(encryption),
      isSubpackage,
      hasVersion,
      protocolVersion: hasVersion ? '2019' : '2011',
      versionNumber,
      phone,
      serialNumber,
      totalPackages,
      packageIndex,
      headerLength,
    };

    let bodyResult;
    if (encryption !== 0) {
      warnings.push('消息体已加密，未进行业务字段解析');
      bodyResult = { fields: [field('加密消息体', bytesToHex(body))] };
    } else if (isSubpackage) {
      warnings.push('当前为分包报文，未跨包重组，仅展示当前包数据');
      bodyResult = { fields: [field('当前分包数据', bytesToHex(body))] };
    } else {
      bodyResult = decodeMessage(messageId, body, versionNumber);
    }
    if (bodyResult.warnings) warnings.push(...bodyResult.warnings);

    return {
      ok: errors.length === 0,
      rawHex: bytesToHex(frame),
      unescapedHex,
      bodyHex: bytesToHex(body),
      expectedChecksum: idHex(expectedChecksum, 2),
      actualChecksum: idHex(actualChecksum, 2),
      checksumValid,
      header,
      fields: headerFields,
      bodyFields: bodyResult.fields,
      errors,
      warnings,
      summary: bodyResult.summary ?? `${header.messageId} ${header.messageName}`,
    };
  } catch (error) {
    return {
      ok: false,
      rawHex,
      fields: [],
      bodyFields: [],
      errors: [error instanceof Error ? error.message : String(error)],
      warnings: [],
    };
  }
}
