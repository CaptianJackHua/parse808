import { bytesToHex, idHex } from './codec';
import { standardDecoders } from './messages';
import type { BodyDecodeResult, Direction, MessageDefinition } from './types';
import { field } from './types';

const definitions: MessageDefinition[] = [
  { id: 0x0001, name: '终端通用应答', direction: '终端→平台' },
  { id: 0x8001, name: '平台通用应答', direction: '平台→终端' },
  { id: 0x0002, name: '终端心跳', direction: '终端→平台' },
  { id: 0x0003, name: '终端注销', direction: '终端→平台' },
  { id: 0x0004, name: '查询服务器时间请求', direction: '终端→平台' },
  { id: 0x8004, name: '查询服务器时间应答', direction: '平台→终端' },
  { id: 0x0100, name: '终端注册', direction: '终端→平台' },
  { id: 0x8100, name: '终端注册应答', direction: '平台→终端' },
  { id: 0x0102, name: '终端鉴权', direction: '终端→平台' },
  { id: 0x0104, name: '查询终端参数应答', direction: '终端→平台' },
  { id: 0x0200, name: '位置信息汇报', direction: '终端→平台' },
  { id: 0x0500, name: '车辆控制应答', direction: '终端→平台' },
  { id: 0x0704, name: '定位数据批量上传', direction: '终端→平台' },
  { id: 0x0801, name: '多媒体数据上传', direction: '终端→平台' },
  { id: 0x0805, name: '摄像头立即拍摄命令应答', direction: '终端→平台' },
  { id: 0x0900, name: '数据上行透传', direction: '终端→平台' },
  { id: 0x1003, name: '终端上传音视频属性', direction: '终端→平台' },
  { id: 0x8103, name: '设置终端参数', direction: '平台→终端' },
  { id: 0x8104, name: '查询终端参数', direction: '平台→终端' },
  { id: 0x8105, name: '终端控制', direction: '平台→终端' },
  { id: 0x8106, name: '查询指定终端参数', direction: '平台→终端' },
  { id: 0x8107, name: '查询终端属性', direction: '平台→终端' },
  { id: 0x0107, name: '查询终端属性应答', direction: '终端→平台' },
  { id: 0x8300, name: '文本信息下发', direction: '平台→终端' },
  { id: 0x8500, name: '车辆控制信息扩展', direction: '平台→终端' },
  { id: 0x8801, name: '摄像头立即拍摄命令', direction: '平台→终端' },
  { id: 0x8900, name: '数据下行透传', direction: '平台→终端' },
  { id: 0x9003, name: '查询终端音视频属性', direction: '平台→终端' },
];

for (const definition of definitions) definition.decode = standardDecoders[definition.id];

export function getMessageDefinition(id: number): MessageDefinition | undefined {
  return definitions.find((definition) => definition.id === id);
}

export function getMessageName(id: number): string {
  return getMessageDefinition(id)?.name ?? '未知消息';
}

export function getMessageDirection(id: number): Direction {
  return getMessageDefinition(id)?.direction ?? '未知方向';
}

export function getMessageDefinitions(): readonly MessageDefinition[] {
  return definitions;
}

export function decodeMessage(id: number, body: Uint8Array, version?: number): BodyDecodeResult {
  const definition = getMessageDefinition(id);
  if (!definition?.decode) {
    return {
      fields: [field('消息体原始数据', bytesToHex(body), { length: body.length })],
      summary: body.length === 0 ? '消息体为空' : `${definition?.name ?? idHex(id)}，消息体 ${body.length} 字节`,
    };
  }
  try {
    return definition.decode(body, version);
  } catch (error) {
    return {
      fields: [field('消息体原始数据', bytesToHex(body), { length: body.length })],
      warnings: [`业务解析中断：${error instanceof Error ? error.message : String(error)}`],
      summary: `${definition.name}（部分解析失败）`,
    };
  }
}
