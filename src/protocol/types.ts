export type Direction = '终端→平台' | '平台→终端' | '未知方向';

export interface FieldNode {
  name: string;
  value?: unknown;
  display?: string;
  unit?: string;
  offset?: number;
  length?: number;
  raw?: string;
  children?: FieldNode[];
}

export interface DecodeIssue {
  level: 'warning' | 'error';
  message: string;
  offset?: number;
}

export interface BodyDecodeResult {
  fields: FieldNode[];
  warnings?: string[];
  summary?: string;
}

export interface MessageHeader {
  messageId: string;
  messageName: string;
  direction: Direction;
  bodyLength: number;
  actualBodyLength: number;
  encryption: number;
  encryptionName: string;
  isSubpackage: boolean;
  hasVersion: boolean;
  protocolVersion: '2011' | '2019';
  versionNumber?: number;
  phone: string;
  serialNumber: number;
  totalPackages?: number;
  packageIndex?: number;
  headerLength: number;
}

export interface ParseResult {
  ok: boolean;
  rawHex: string;
  unescapedHex?: string;
  bodyHex?: string;
  expectedChecksum?: string;
  actualChecksum?: string;
  checksumValid?: boolean;
  header?: MessageHeader;
  fields: FieldNode[];
  bodyFields: FieldNode[];
  errors: string[];
  warnings: string[];
  summary?: string;
  timestamp?: string;
  sourceLine?: number;
}

export interface MessageDefinition {
  id: number;
  name: string;
  direction: Direction;
  decode?: (body: Uint8Array, version?: number) => BodyDecodeResult;
}

export function field(
  name: string,
  value?: unknown,
  options: Partial<Omit<FieldNode, 'name' | 'value'>> = {},
): FieldNode {
  return { name, value, ...options };
}
