import { activeBits, ByteReader, bytesToHex, idHex } from '../codec';
import { parseLocationBase } from '../location';
import type { BodyDecodeResult, FieldNode } from '../types';
import { field } from '../types';
import { bytesNode, emptyBody, enumText, rawRest, readNode, resultText, textNode } from './utils';

export function decodeGeneralResponse(body: Uint8Array, platform: boolean): BodyDecodeResult {
  const reader = new ByteReader(body);
  const resultMap = platform ? resultText : { 0: '成功/确认', 1: '失败', 2: '消息有误', 3: '不支持' };
  const serial = readNode(reader, '应答流水号', 2, () => reader.u16());
  const id = reader.u16('应答 ID');
  const result = reader.u8('应答结果');
  return {
    fields: [serial, field('应答 ID', idHex(id)), field('结果', result, { display: enumText(resultMap, result) })],
    summary: `${idHex(id)}：${enumText(resultMap, result)}`,
  };
}

export function decodeServerTime(body: Uint8Array): BodyDecodeResult {
  const reader = new ByteReader(body);
  return { fields: [readNode(reader, '服务器时间（UTC）', 6, () => reader.bcdTime())], summary: '服务器时间应答' };
}

const plateColors = { 0: '未上牌', 1: '蓝色', 2: '黄色', 3: '黑色', 4: '白色', 5: '绿色', 9: '其他' } as const;

export function decodeRegistration(body: Uint8Array, version?: number): BodyDecodeResult {
  const reader = new ByteReader(body);
  const manufacturerLength = version === undefined ? 5 : 11;
  const modelLength = version === undefined ? 8 : 30;
  const terminalLength = version === undefined ? 7 : 30;
  const fields = [
    readNode(reader, '省域 ID', 2, () => reader.u16()),
    readNode(reader, '市县域 ID', 2, () => reader.u16()),
    textNode(reader, '制造商 ID', manufacturerLength, 'ascii'),
    textNode(reader, '终端型号', modelLength, 'ascii'),
    textNode(reader, '终端 ID', terminalLength, 'ascii'),
  ];
  const color = reader.u8('车牌颜色');
  fields.push(field('车牌颜色', color, { display: enumText(plateColors, color) }));
  if (reader.remaining) fields.push(textNode(reader, '车牌', reader.remaining));
  return { fields, summary: `终端注册，${enumText(plateColors, color)}` };
}

export function decodeRegistrationResponse(body: Uint8Array): BodyDecodeResult {
  const reader = new ByteReader(body);
  const fields = [readNode(reader, '应答流水号', 2, () => reader.u16())];
  const result = reader.u8('注册结果');
  const results = { 0: '成功', 1: '车辆已被注册', 2: '数据库中无该车辆', 3: '终端已被注册', 4: '数据库中无该终端' };
  fields.push(field('结果', result, { display: enumText(results, result) }));
  if (result === 0 && reader.remaining) fields.push(textNode(reader, '鉴权码', reader.remaining));
  if (reader.remaining) fields.push(rawRest(reader, '额外数据'));
  return { fields, summary: `注册${enumText(results, result)}` };
}

export function decodeAuthentication(body: Uint8Array): BodyDecodeResult {
  const reader = new ByteReader(body);
  const length = reader.u8('鉴权码长度');
  const fields = [field('鉴权码长度', length), textNode(reader, '鉴权码', length)];
  if (reader.remaining >= 15) fields.push(textNode(reader, '终端 IMEI', 15, 'ascii'));
  if (reader.remaining >= 20) fields.push(textNode(reader, '软件版本号', 20, 'ascii'));
  if (reader.remaining) fields.push(rawRest(reader));
  return { fields, summary: `鉴权码 ${length} 字节` };
}

export function decodeQueryParameters(body: Uint8Array): BodyDecodeResult {
  const reader = new ByteReader(body);
  const count = reader.u8('参数总数');
  const fields: FieldNode[] = [field('参数总数', count)];
  for (let index = 0; index < count; index += 1) {
    fields.push(readNode(reader, `参数 ID ${index + 1}`, 4, () => idHex(reader.u32())));
  }
  return { fields, summary: `查询 ${count} 个终端参数` };
}

export function decodeTerminalControl(body: Uint8Array): BodyDecodeResult {
  const reader = new ByteReader(body);
  const command = reader.u8('命令字');
  const commands = { 4: '终端复位', 5: '终端恢复出厂设置' };
  const fields: FieldNode[] = [field('命令字', command, { display: enumText(commands, command) })];
  if (reader.remaining) fields.push(textNode(reader, '命令参数', reader.remaining));
  return { fields, summary: enumText(commands, command) };
}

export function decodeTextMessage(body: Uint8Array): BodyDecodeResult {
  const reader = new ByteReader(body);
  const flags = reader.u8('文本标志');
  const type = reader.u8('文本类型');
  const fields = [
    field('标志', flags, {
      children: [
        field('服务/紧急/通知', ['服务', '紧急', '通知', '保留'][flags & 0x03]),
        field('终端显示器显示', (flags & 0x04) ? '是' : '否'),
        field('终端 TTS 播读', (flags & 0x08) ? '是' : '否'),
        field('信息类别', (flags & 0x20) ? 'CAN 故障码信息' : '中心导航信息'),
      ],
    }),
    field('文本类型', type, { display: enumText({ 1: '通知', 2: '服务' }, type) }),
  ];
  if (reader.remaining) fields.push(textNode(reader, '文本信息', reader.remaining));
  return { fields, summary: fields[fields.length - 1].value?.toString() ?? '文本信息下发' };
}

export function decodeTerminalAttributes(body: Uint8Array): BodyDecodeResult {
  const reader = new ByteReader(body);
  const terminalType = reader.u16('终端类型');
  const fields: FieldNode[] = [
    field('终端类型', idHex(terminalType), {
      children: activeBits(terminalType, ['适用客运车辆', '适用危险品车辆', '适用普通货运车辆', '适用出租车辆', '', '', '支持硬盘录像', '分体机', '适用挂车']).map((name) => field(name, '是')),
    }),
    textNode(reader, '制造商 ID', 5, 'ascii'),
    textNode(reader, '终端型号', 30, 'ascii'),
    textNode(reader, '终端 ID', 30, 'ascii'),
    readNode(reader, '终端 SIM 卡 ICCID', 10, () => reader.bcd(10)),
  ];
  const hardwareLength = reader.u8('硬件版本号长度');
  fields.push(field('硬件版本号长度', hardwareLength), textNode(reader, '终端硬件版本号', hardwareLength));
  const firmwareLength = reader.u8('固件版本号长度');
  fields.push(field('固件版本号长度', firmwareLength), textNode(reader, '终端固件版本号', firmwareLength));
  const gnss = reader.u8('GNSS 模块属性');
  const communication = reader.u8('通信模块属性');
  fields.push(
    field('GNSS 模块属性', gnss, { children: activeBits(gnss, ['GPS', '北斗', 'GLONASS', 'Galileo']).map((name) => field(name, '支持')) }),
    field('通信模块属性', communication, { children: activeBits(communication, ['GPRS', 'CDMA', 'TD-SCDMA', 'WCDMA', 'CDMA2000', 'TD-LTE', '', '其他通信方式']).map((name) => field(name, '支持')) }),
  );
  return { fields, summary: '终端属性应答' };
}

export function decodeCameraCommand(body: Uint8Array): BodyDecodeResult {
  const reader = new ByteReader(body);
  const fields = [readNode(reader, '通道 ID', 1, () => reader.u8())];
  const shooting = reader.u16('拍摄命令');
  const resolutionMap = { 0: '最低分辨率', 1: '320×240', 2: '640×480', 3: '800×600', 4: '1024×768', 5: '176×144', 6: '352×288', 7: '704×288', 8: '704×576', 255: '最高分辨率' };
  fields.push(
    field('拍摄命令', shooting, { display: shooting === 0 ? '停止拍摄' : shooting === 0xffff ? '录像' : `${shooting} 张` }),
    readNode(reader, '拍照间隔/录像时间', 2, () => reader.u16(), { unit: 's' }),
    readNode(reader, '保存标志', 1, () => reader.u8(), { display: body[5] ? '保存' : '实时上传' }),
  );
  const resolution = reader.u8('分辨率');
  fields.push(
    field('分辨率', resolution, { display: enumText(resolutionMap, resolution) }),
    readNode(reader, '图像/视频质量', 1, () => reader.u8()),
    readNode(reader, '亮度', 1, () => reader.u8()),
    readNode(reader, '对比度', 1, () => reader.u8()),
    readNode(reader, '饱和度', 1, () => reader.u8()),
    readNode(reader, '色度', 1, () => reader.u8()),
  );
  return { fields, summary: `通道 ${body[0]} 拍摄命令` };
}

export function decodeCameraResponse(body: Uint8Array): BodyDecodeResult {
  const reader = new ByteReader(body);
  const fields = [readNode(reader, '应答流水号', 2, () => reader.u16())];
  const result = reader.u8('拍摄结果');
  fields.push(field('结果', result, { display: enumText({ 0: '成功', 1: '失败', 2: '通道不支持' }, result) }));
  if (result === 0 && reader.remaining >= 2) {
    const count = reader.u16('多媒体 ID 个数');
    fields.push(field('ID 个数', count));
    for (let index = 0; index < count; index += 1) fields.push(readNode(reader, `多媒体 ID ${index + 1}`, 4, () => reader.u32()));
  }
  return { fields, summary: `拍摄${enumText({ 0: '成功', 1: '失败', 2: '通道不支持' }, result)}` };
}

export function decodeMultimedia(body: Uint8Array): BodyDecodeResult {
  const reader = new ByteReader(body);
  const type = reader.u32('多媒体 ID');
  const mediaType = reader.u8('多媒体类型');
  const format = reader.u16('多媒体格式编码');
  const event = reader.u8('事件项编码');
  const fields: FieldNode[] = [
    field('多媒体 ID', type),
    field('多媒体类型', mediaType, { display: enumText({ 0: '图像', 1: '音频', 2: '视频' }, mediaType) }),
    field('多媒体格式编码', format, { display: enumText({ 0: 'JPEG', 1: 'TIF', 2: 'MP3', 3: 'WAV', 5: 'WMV' }, format) }),
    field('事件项编码', event, { display: enumText({ 0: '平台下发指令', 1: '定时动作', 2: '抢劫报警触发', 3: '碰撞侧翻报警触发', 4: '打开车门', 5: '关闭车门' }, event) }),
    readNode(reader, '通道 ID', 1, () => reader.u8()),
  ];
  const warnings: string[] = [];
  fields.push(parseLocationBase(reader, warnings).node);
  const packetLength = reader.remaining;
  if (packetLength) fields.push(bytesNode(reader, '多媒体数据包', packetLength));
  return { fields, warnings, summary: `${enumText({ 0: '图像', 1: '音频', 2: '视频' }, mediaType)}，${packetLength} 字节数据` };
}

const controlTypes: Record<number, { name: string; values?: Record<number, string> }> = {
  0x0001: { name: '车门', values: { 0: '车门锁闭', 1: '车门开启' } },
  0xf001: { name: '远程设防撤防', values: { 0: '撤防', 1: '设防' } },
  0xf002: { name: '远程上电下电', values: { 0: '下电', 1: '上电' } },
  0xf003: { name: '远程点火熄火', values: { 0: '熄火', 1: '点火' } },
  0xf004: { name: '远程开闭龙头锁', values: { 0: '闭锁', 1: '开锁' } },
  0xf005: { name: '远程开闭座桶锁', values: { 0: '闭锁', 1: '开锁' } },
  0xf006: { name: '远程寻找车辆', values: { 1: '寻找车辆' } },
  0xf007: { name: '远程限制车速' },
};

export function decodeVehicleControl(body: Uint8Array): BodyDecodeResult {
  const reader = new ByteReader(body);
  const count = body[0] === 0 && body.length > 1 ? reader.u16('控制类型数量') : reader.u8('控制类型数量');
  const fields: FieldNode[] = [field('控制类型数量', count)];
  const warnings: string[] = [];
  for (let index = 0; index < count && reader.remaining >= 3; index += 1) {
    const id = reader.u16('控制类型 ID');
    const value = reader.u8('控制参数');
    const definition = controlTypes[id];
    fields.push(field(`${index + 1}. ${definition?.name ?? '未知控制类型'}`, value, {
      display: definition?.values ? enumText(definition.values, value) : id === 0xf007 ? `${value} km/h` : undefined,
      children: [field('控制类型 ID', idHex(id))],
    }));
  }
  if (reader.remaining) warnings.push(`车辆控制列表后仍有 ${reader.remaining} 字节`);
  return { fields, warnings, summary: `${count} 项车辆控制` };
}

export function decodeUndefinedBody(body: Uint8Array, label: string): BodyDecodeResult {
  return {
    fields: body.length ? [field('消息体原始数据', bytesToHex(body))] : [],
    warnings: body.length ? [`${label}在当前文档中未提供字段表，保留原始数据`] : undefined,
    summary: label,
  };
}

export { emptyBody };
