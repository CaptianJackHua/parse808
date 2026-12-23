import { bytesToHex, xorChecksum } from './codec';

export interface FrameOptions {
  messageId: number;
  phone: string;
  serial: number;
  body?: Uint8Array;
  version2019?: boolean;
  versionNumber?: number;
  encryption?: number;
  subpackage?: { total: number; index: number };
}

export function concatBytes(...parts: (Uint8Array | number[])[]): Uint8Array {
  const arrays = parts.map((part) => (part instanceof Uint8Array ? part : Uint8Array.from(part)));
  const output = new Uint8Array(arrays.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of arrays) {
    output.set(part, offset);
    offset += part.length;
  }
  return output;
}

export function u8(...values: number[]): Uint8Array {
  return Uint8Array.from(values.map((value) => value & 0xff));
}

export function u16(value: number): Uint8Array {
  return Uint8Array.from([(value >> 8) & 0xff, value & 0xff]);
}

export function u32(value: number): Uint8Array {
  return Uint8Array.from([(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff]);
}

export function escapeBody(bytes: Uint8Array): Uint8Array {
  const output: number[] = [];
  for (const byte of bytes) {
    if (byte === 0x7e) output.push(0x7d, 0x02);
    else if (byte === 0x7d) output.push(0x7d, 0x01);
    else output.push(byte);
  }
  return Uint8Array.from(output);
}

export function encodeBcdDigits(digits: string, byteLength: number): Uint8Array {
  const cleaned = digits.replace(/\D/g, '');
  const padded = cleaned.padStart(byteLength * 2, '0').slice(-byteLength * 2);
  const output = new Uint8Array(byteLength);
  for (let index = 0; index < byteLength; index += 1) {
    output[index] = Number.parseInt(padded.slice(index * 2, index * 2 + 2), 16);
  }
  return output;
}

export function encodeBcdTime(input: string | Date): Uint8Array {
  const date = input instanceof Date ? input : new Date(input);
  const source = Number.isNaN(date.getTime()) ? new Date() : date;
  const pad = (value: number) => String(value).padStart(2, '0');
  const digits = `${pad(source.getFullYear() % 100)}${pad(source.getMonth() + 1)}${pad(source.getDate())}`
    + `${pad(source.getHours())}${pad(source.getMinutes())}${pad(source.getSeconds())}`;
  return encodeBcdDigits(digits, 6);
}

let gbkMap: Map<string, number[]> | undefined;

function buildGbkMap(): Map<string, number[]> {
  const map = new Map<string, number[]>();
  try {
    const decoder = new TextDecoder('gbk');
    for (let lead = 0x81; lead <= 0xfe; lead += 1) {
      for (let trail = 0x40; trail <= 0xfe; trail += 1) {
        if (trail === 0x7f) continue;
        const char = decoder.decode(Uint8Array.from([lead, trail]));
        if (char.length === 1 && char !== '\ufffd' && !map.has(char)) map.set(char, [lead, trail]);
      }
    }
  } catch {
    return map;
  }
  return map;
}

/** 文本按 GBK 编码，无法映射的字符使用 "?"。 */
export function encodeText(text: string): Uint8Array {
  const output: number[] = [];
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x80) {
      output.push(code);
      continue;
    }
    gbkMap ??= buildGbkMap();
    const bytes = gbkMap.get(char);
    if (bytes) output.push(...bytes);
    else output.push(0x3f);
  }
  return Uint8Array.from(output);
}

export function encodeFixedText(text: string, length: number, encoding: 'ascii' | 'gbk' = 'ascii'): Uint8Array {
  const bytes = encoding === 'ascii'
    ? Uint8Array.from(Array.from(text, (char) => (char.codePointAt(0) ?? 0) & 0x7f))
    : encodeText(text);
  const output = new Uint8Array(length);
  output.set(bytes.subarray(0, length));
  return output;
}

export function buildFrame(options: FrameOptions): string {
  const body = options.body ?? new Uint8Array();
  if (body.length > 0x03ff) throw new Error(`消息体过长：${body.length} 字节，最大 1023 字节`);
  const subpackage = options.subpackage;
  const attributes = (body.length & 0x03ff)
    | ((options.encryption ?? 0) << 10)
    | (subpackage ? 0x2000 : 0)
    | (options.version2019 ? 0x4000 : 0);
  const header = concatBytes(
    u16(options.messageId),
    u16(attributes),
    options.version2019 ? u8(options.versionNumber ?? 1) : new Uint8Array(),
    encodeBcdDigits(options.phone, options.version2019 ? 10 : 6),
    u16(options.serial),
    subpackage ? concatBytes(u16(subpackage.total), u16(subpackage.index)) : new Uint8Array(),
  );
  const packet = concatBytes(header, body);
  const checksum = xorChecksum(packet);
  const frame = concatBytes(u8(0x7e), escapeBody(concatBytes(packet, u8(checksum))), u8(0x7e));
  return bytesToHex(frame);
}

export function generalResponseBody(ackSerial: number, ackId: number, result: number): Uint8Array {
  return concatBytes(u16(ackSerial), u16(ackId), u8(result));
}

export function registrationResponseBody(ackSerial: number, result: number, authCode: string): Uint8Array {
  return concatBytes(u16(ackSerial), u8(result), result === 0 ? encodeText(authCode) : new Uint8Array());
}

export function setParametersBody(items: { id: number; data: Uint8Array }[]): Uint8Array {
  return concatBytes(u8(items.length), ...items.map((item) => concatBytes(u32(item.id), u8(item.data.length), item.data)));
}

export function terminalControlBody(command: number, params = ''): Uint8Array {
  return concatBytes(u8(command), params ? encodeText(params) : new Uint8Array());
}

export function queryParametersBody(ids: number[]): Uint8Array {
  return concatBytes(u8(ids.length), ...ids.map((id) => u32(id)));
}

export function textMessageBody(flags: number, type: number, text: string): Uint8Array {
  return concatBytes(u8(flags, type), encodeText(text));
}

export interface CameraCommandOptions {
  channel: number;
  command: number;
  interval: number;
  save: number;
  resolution: number;
  quality: number;
  brightness: number;
  contrast: number;
  saturation: number;
  chroma: number;
}

export function cameraCommandBody(options: CameraCommandOptions): Uint8Array {
  return concatBytes(
    u8(options.channel),
    u16(options.command),
    u16(options.interval),
    u8(options.save, options.resolution, options.quality, options.brightness, options.contrast, options.saturation, options.chroma),
  );
}

export function downlinkPassthroughBody(subtype: number, payload = ''): Uint8Array {
  const data = payload ? Uint8Array.from(payload.replace(/0x/gi, '').replace(/[^0-9a-fA-F]/g, '').match(/.{2}/g)?.map((pair) => Number.parseInt(pair, 16)) ?? []) : new Uint8Array();
  return concatBytes(u8(0xf0, subtype), data);
}

export interface RegistrationOptions {
  province: number;
  city: number;
  manufacturer: string;
  model: string;
  terminalId: string;
  plateColor: number;
  plate: string;
  version2019?: boolean;
}

export function registrationBody(options: RegistrationOptions): Uint8Array {
  return concatBytes(
    u16(options.province),
    u16(options.city),
    encodeFixedText(options.manufacturer, options.version2019 ? 11 : 5),
    encodeFixedText(options.model, options.version2019 ? 30 : 8),
    encodeFixedText(options.terminalId, options.version2019 ? 30 : 7),
    u8(options.plateColor),
    options.plate ? encodeText(options.plate) : new Uint8Array(),
  );
}

export function authenticationBody(authCode: string): Uint8Array {
  const bytes = encodeText(authCode);
  return concatBytes(u8(bytes.length), bytes);
}

export interface LocationOptions {
  alarm: number;
  status: number;
  latitude: number;
  longitude: number;
  altitude: number;
  speed: number;
  direction: number;
  time?: string | Date;
}

export function locationBody(options: LocationOptions): Uint8Array {
  let status = options.status;
  if (options.latitude < 0) status |= 0x04;
  if (options.longitude < 0) status |= 0x08;
  const latitude = Math.round(Math.abs(options.latitude) * 1e6);
  const longitude = Math.round(Math.abs(options.longitude) * 1e6);
  return concatBytes(
    u32(options.alarm),
    u32(status),
    u32(latitude),
    u32(longitude),
    u16(options.altitude),
    u16(Math.round(options.speed * 10)),
    u16(options.direction),
    encodeBcdTime(options.time ?? new Date()),
  );
}
