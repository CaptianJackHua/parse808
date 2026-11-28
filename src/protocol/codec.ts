export function normalizeHex(input: string): string {
  const hex = input.replace(/0x/gi, '').replace(/[\s,;:_|\-]/g, '');
  if (!hex) throw new Error('请输入十六进制报文');
  if (!/^[0-9a-fA-F]+$/.test(hex)) throw new Error('报文包含非十六进制字符');
  if (hex.length % 2 !== 0) throw new Error('十六进制报文长度必须为偶数');
  return hex.toUpperCase();
}

export function hexToBytes(input: string): Uint8Array {
  const hex = normalizeHex(input);
  const result = new Uint8Array(hex.length / 2);
  for (let i = 0; i < result.length; i += 1) {
    result[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return result;
}

export function bytesToHex(bytes: Uint8Array, separator = ' '): string {
  return Array.from(bytes, (value) => value.toString(16).padStart(2, '0').toUpperCase()).join(separator);
}

export function idHex(id: number, width = 4): string {
  return `0x${id.toString(16).toUpperCase().padStart(width, '0')}`;
}

export class ByteReader {
  pos: number;
  readonly end: number;

  constructor(readonly data: Uint8Array, start = 0, end = data.length) {
    if (start < 0 || end > data.length || start > end) throw new Error('字节读取范围无效');
    this.pos = start;
    this.end = end;
  }

  get remaining(): number {
    return this.end - this.pos;
  }

  ensure(length: number, label = '数据'): void {
    if (!Number.isInteger(length) || length < 0) throw new Error(`${label}长度无效`);
    if (this.remaining < length) {
      throw new Error(`${label}长度不足：需要 ${length} 字节，剩余 ${this.remaining} 字节`);
    }
  }

  bytes(length: number, label = '数据'): Uint8Array {
    this.ensure(length, label);
    const value = this.data.subarray(this.pos, this.pos + length);
    this.pos += length;
    return value;
  }

  u8(label = 'BYTE'): number {
    this.ensure(1, label);
    return this.data[this.pos++];
  }

  i8(label = 'INT8'): number {
    const value = this.u8(label);
    return value > 0x7f ? value - 0x100 : value;
  }

  u16(label = 'WORD'): number {
    this.ensure(2, label);
    const value = (this.data[this.pos] << 8) | this.data[this.pos + 1];
    this.pos += 2;
    return value;
  }

  i16(label = 'INT16'): number {
    const value = this.u16(label);
    return value > 0x7fff ? value - 0x10000 : value;
  }

  u32(label = 'DWORD'): number {
    this.ensure(4, label);
    const value = ((this.data[this.pos] * 0x1000000)
      + (this.data[this.pos + 1] << 16)
      + (this.data[this.pos + 2] << 8)
      + this.data[this.pos + 3]) >>> 0;
    this.pos += 4;
    return value;
  }

  i32(label = 'INT32'): number {
    const value = this.u32(label);
    return value > 0x7fffffff ? value - 0x100000000 : value;
  }

  f32(label = 'FLOAT'): number {
    this.ensure(4, label);
    const value = new DataView(this.data.buffer, this.data.byteOffset + this.pos, 4).getFloat32(0, false);
    this.pos += 4;
    return value;
  }

  bcd(length: number, label = 'BCD'): string {
    const bytes = this.bytes(length, label);
    let output = '';
    for (const byte of bytes) {
      if ((byte >> 4) > 9 || (byte & 0x0f) > 9) throw new Error(`${label}包含无效 BCD 数字`);
      output += byte.toString(16).padStart(2, '0');
    }
    return output;
  }

  bcdTime(label = '时间'): string {
    const value = this.bcd(6, label);
    return `20${value.slice(0, 2)}-${value.slice(2, 4)}-${value.slice(4, 6)} ${value.slice(6, 8)}:${value.slice(8, 10)}:${value.slice(10, 12)}`;
  }

  ascii(length: number, label = '字符串'): string {
    const bytes = this.bytes(length, label);
    return new TextDecoder('utf-8').decode(bytes).replace(/\0+$/g, '');
  }

  rest(): Uint8Array {
    return this.bytes(this.remaining);
  }

  slice(length: number, label = '子数据'): ByteReader {
    this.ensure(length, label);
    const result = new ByteReader(this.data, this.pos, this.pos + length);
    this.pos += length;
    return result;
  }
}

export function unescapeBody(bytes: Uint8Array): Uint8Array {
  const output: number[] = [];
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i] !== 0x7d) {
      output.push(bytes[i]);
      continue;
    }
    if (i + 1 >= bytes.length) throw new Error('转义序列不完整：末尾存在孤立 7D');
    const escaped = bytes[++i];
    if (escaped === 0x01) output.push(0x7d);
    else if (escaped === 0x02) output.push(0x7e);
    else throw new Error(`未知转义序列：7D ${escaped.toString(16).padStart(2, '0').toUpperCase()}`);
  }
  return Uint8Array.from(output);
}

export function xorChecksum(bytes: Uint8Array): number {
  let checksum = 0;
  for (const byte of bytes) checksum ^= byte;
  return checksum;
}

export function activeBits(value: number, names: readonly string[], offset = 0): string[] {
  const result: string[] = [];
  for (let bit = 0; bit < names.length; bit += 1) {
    if (names[bit] && (value & (1 << (bit + offset))) !== 0) result.push(names[bit]);
  }
  return result;
}

export function formatNumber(value: number, precision = 2): string {
  return Number(value.toFixed(precision)).toString();
}
