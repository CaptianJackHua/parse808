import { ByteReader, bytesToHex } from '../codec';
import type { FieldNode } from '../types';
import { field } from '../types';

export function readNode<T>(
  reader: ByteReader,
  name: string,
  length: number,
  read: () => T,
  options: Partial<Omit<FieldNode, 'name' | 'value' | 'offset' | 'length' | 'raw'>> = {},
): FieldNode {
  const offset = reader.pos;
  const value = read();
  return field(name, value, { offset, length, raw: bytesToHex(reader.data.subarray(offset, reader.pos)), ...options });
}

export function bytesNode(reader: ByteReader, name: string, length: number, options = {}): FieldNode {
  return readNode(reader, name, length, () => bytesToHex(reader.bytes(length, name)), options);
}

export function textNode(reader: ByteReader, name: string, length: number, encoding = 'gbk'): FieldNode {
  return readNode(reader, name, length, () => decodeText(reader.bytes(length, name), encoding));
}

export function decodeText(bytes: Uint8Array, encoding = 'gbk'): string {
  return new TextDecoder(encoding).decode(bytes).replace(/\0+$/g, '');
}

export function enumText(map: Readonly<Record<number, string>>, value: number): string {
  return map[value] ?? `未知 (${value})`;
}

export function rawRest(reader: ByteReader, name = '剩余数据'): FieldNode {
  return bytesNode(reader, name, reader.remaining);
}

export function emptyBody(body: Uint8Array): { fields: FieldNode[]; warnings?: string[]; summary: string } {
  return {
    fields: body.length ? [field('额外消息体数据', bytesToHex(body))] : [],
    warnings: body.length ? ['该消息按协议应为空消息体，但报文包含额外数据'] : undefined,
    summary: '消息体为空',
  };
}

export const switchText: Readonly<Record<number, string>> = { 0: '关闭', 1: '开启' };
export const resultText: Readonly<Record<number, string>> = { 0: '成功/确认', 1: '失败', 2: '消息有误', 3: '不支持', 4: '报警处理确认' };
