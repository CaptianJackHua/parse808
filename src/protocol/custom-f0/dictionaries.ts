export type KeyKind = 'u8' | 'u16' | 'u32' | 'i8' | 'f32' | 'time' | 'string' | 'mac' | 'bytes' | 'u16Array' | 'f32Array' | 'batteryWork' | 'batteryState' | 'mutual' | 'faultList' | 'gnss';

export interface KeyDefinition {
  name: string;
  kind: KeyKind;
  unit?: string;
  length?: number;
  enums?: Readonly<Record<number, string>>;
}

const time: KeyDefinition = { name: '时间', kind: 'time', length: 6 };

export const vehicleKeys: Readonly<Record<number, KeyDefinition>> = {
  0x0001: time,
  0x0002: { name: '车速', kind: 'f32', unit: 'km/h' },
  0x0003: { name: '发动机转速', kind: 'u16', unit: 'rpm', length: 2 },
  0x0004: { name: '档位', kind: 'u8', length: 1, enums: { 0: '空档' } },
  0x0005: { name: '总里程', kind: 'u32', unit: 'km', length: 4 },
  0x0006: { name: '小计里程', kind: 'f32', unit: 'km', length: 4 },
  0x0007: { name: '续航里程', kind: 'u32', unit: 'km', length: 4 },
  0x0008: { name: '动力电池剩余电量', kind: 'u8', unit: '%', length: 1 },
  0x0009: { name: '剩余油量', kind: 'u8', unit: '%', length: 1 },
  0x000a: { name: '动力电瓶电压', kind: 'f32', unit: 'V', length: 4 },
  0x000b: { name: '辅助电瓶电压', kind: 'f32', unit: 'V', length: 4 },
  0x000c: { name: '环境大气压力', kind: 'u32', unit: 'kPa', length: 4 },
  0x000d: { name: '环境空气温度', kind: 'f32', unit: '℃', length: 4 },
  0x000e: { name: '发动机冷却剂温度', kind: 'f32', unit: '℃', length: 4 },
  0x000f: { name: '主电池预估健康度', kind: 'u8', unit: '%', length: 1 },
  0x0010: { name: '辅助电瓶电量', kind: 'u8', unit: '%', length: 1 },
};

export const vehicleModels: Readonly<Record<number, string>> = {
  0xfffe: '通用', 0xf001: '力帆 K1905', 0xf002: '力帆 K1909', 0xf003: '力帆 KPV350',
  0xf004: '力帆平台化标准车型', 0xf005: '力帆 ODB', 0xf006: '力帆 KWP2000', 0xf007: '杰迪车厂 CAN',
  0xf008: '新大洲', 0xf009: '绿驹', 0xf00a: '五星钻豹',
};

export const batteryKeys: Readonly<Record<number, KeyDefinition>> = {
  0x0000: time,
  0x0001: { name: '电池编码', kind: 'string' },
  0x0002: { name: '电池厂商', kind: 'u8', length: 1 },
  0x0003: { name: '电池型号', kind: 'u8', length: 1 },
  0x0004: { name: '电芯材料', kind: 'u8', length: 1 },
  0x0100: { name: '额定电压', kind: 'u8', unit: 'V', length: 1 },
  0x0101: { name: '额定容量', kind: 'u8', unit: 'Ah', length: 1 },
  0x0102: { name: 'SOC', kind: 'u8', unit: '%', length: 1 },
  0x0103: { name: 'SOH', kind: 'u8', unit: '%', length: 1 },
  0x0104: { name: '电池当前工作电压', kind: 'f32', unit: 'V', length: 4 },
  0x0105: { name: '电池当前工作电流', kind: 'f32', unit: 'A', length: 4 },
  0x0106: { name: '最大允许放电电流', kind: 'u8', unit: 'A', length: 1 },
  0x0107: { name: '最大允许回馈电流', kind: 'f32', unit: 'A', length: 4 },
  0x0108: { name: '请求充电电压', kind: 'f32', unit: 'V', length: 4 },
  0x0109: { name: '请求充电电流', kind: 'f32', unit: 'A', length: 4 },
  0x010a: { name: '所有单串电池电压', kind: 'u16Array', unit: 'mV' },
  0x010b: { name: '电芯最高电压', kind: 'u16', unit: 'mV', length: 2 },
  0x010c: { name: '电芯最低电压', kind: 'u16', unit: 'mV', length: 2 },
  0x010d: { name: '电芯最高电压位置', kind: 'u8', length: 1 },
  0x010e: { name: '电芯最低电压位置', kind: 'u8', length: 1 },
  0x010f: { name: '所有单串电池温度', kind: 'f32Array', unit: '℃' },
  0x0110: { name: '所有单串电池 MOS 温度', kind: 'f32Array', unit: '℃' },
  0x0111: { name: '电芯最高温度', kind: 'f32', unit: '℃', length: 4 },
  0x0112: { name: '电芯最低温度', kind: 'f32', unit: '℃', length: 4 },
  0x0113: { name: '电芯最高温度位置', kind: 'u8', length: 1 },
  0x0114: { name: '电芯最低温度位置', kind: 'u8', length: 1 },
  0x0115: { name: '电池循环次数', kind: 'u16', unit: '次', length: 2 },
  0x0200: { name: '电池工作状态', kind: 'batteryWork', length: 2 },
  0x0201: { name: '电池状态', kind: 'batteryState', length: 2 },
  0x0202: { name: '充电互认状态', kind: 'mutual', length: 1 },
  0x0203: { name: '放电互认状态', kind: 'mutual', length: 1 },
  0x0300: { name: '电池故障列表', kind: 'faultList' },
};

export const networkKeys: Readonly<Record<number, KeyDefinition>> = {
  0x0000: time,
  0x0001: { name: 'ICCID', kind: 'string' },
  0x0002: { name: 'IMSI', kind: 'string' },
  0x0003: { name: 'SIM 卡号', kind: 'string' },
  0x0004: { name: '运营商信息', kind: 'u8', length: 1, enums: { 0: '移动', 1: '联通', 2: '电信', 3: '广电' } },
  0x0005: { name: '联网制式', kind: 'u8', length: 1, enums: { 1: '2G', 2: '3G', 3: '4G', 4: '5G', 5: '6G', 6: '蓝牙', 7: 'WiFi', 8: 'LoRa', 9: 'ZigBee', 10: '其他' } },
};

export const bluetoothKeys: Readonly<Record<number, KeyDefinition>> = {
  0x0000: time,
  0x0001: { name: '蓝牙 MAC 地址', kind: 'mac', length: 6 },
  0x0002: { name: '蓝牙 RSSI', kind: 'i8', unit: 'dBm', length: 1 },
  0x0003: { name: '蓝牙连接状态', kind: 'u8', length: 1, enums: { 0: '未连接', 1: '已连接，ID 1', 2: '已连接，ID 2', 3: '已连接，ID 3', 4: '已连接，ID 4', 5: '已连接，ID 5', 6: '已连接，ID 6', 7: '已连接，ID 7', 0xff: '无效值' } },
  0x0004: { name: '蓝牙感应状态', kind: 'u8', length: 1, enums: { 0: '关闭', 1: '开启' } },
  0x0005: { name: '蓝牙秘钥', kind: 'string' },
  0x0006: { name: '协议类型', kind: 'u8', length: 1, enums: { 1: '保镖协议', 2: 'IOT 协议' } },
  0x0007: { name: '蓝牙软件版本', kind: 'string' },
};

export const gnssKeys: Readonly<Record<number, KeyDefinition>> = {
  0x0000: time,
  0x0001: { name: '定位模块型号', kind: 'string' },
  0x0002: { name: '定位模块编号', kind: 'string' },
  0x0003: { name: '定位模块芯片型号', kind: 'string' },
  0x0004: { name: '定位模块芯片序列号', kind: 'string' },
};

export const weatherKeys: Readonly<Record<number, KeyDefinition>> = {
  0x0001: { name: '天气类型', kind: 'u8', length: 1, enums: { 1: '晴', 2: '阴', 3: '雨', 4: '雪', 5: '尘', 6: '雾' } },
  0x0002: { name: '白天温度', kind: 'i8', unit: '℃', length: 1 },
  0x0003: { name: '夜间温度', kind: 'i8', unit: '℃', length: 1 },
  0x0004: { name: '实时温度', kind: 'i8', unit: '℃', length: 1 },
  0x0005: { name: '风向', kind: 'u8', length: 1, enums: { 0: '无风', 1: '东风', 2: '西风', 3: '南风', 4: '北风', 5: '东南风', 6: '东北风', 7: '西南风', 8: '西北风', 9: '旋转不定' } },
  0x0006: { name: '风力等级', kind: 'u8', length: 1 },
  0x0007: { name: '空气湿度', kind: 'u8', unit: '%', length: 1 },
};

export const weatherRequestKeys: Readonly<Record<number, KeyDefinition>> = {
  0x0001: { name: '日期', kind: 'u8', length: 1, enums: { 0: '当日' } },
  0x0002: { name: 'GNSS 定位', kind: 'gnss', length: 12 },
};

export interface CustomParameterDefinition {
  name: string;
  unit?: string;
  enums?: Readonly<Record<number, string>>;
  kind?: 'number' | 'accounts' | 'bcd' | 'empty';
}

const onOff = { 0: '关闭', 1: '开启' } as const;
export const vehicleParameters: Readonly<Record<number, CustomParameterDefinition>> = {
  0x0001: { name: '电压可选配置', enums: { 0: '不可选', 1: '可选' } },
  0x0002: { name: '电压设置', unit: 'V' },
  0x0003: { name: '电流调节', enums: { 1: '1 级', 2: '2 级', 3: '3 级' } },
  0x0004: { name: '能量回收', enums: { 0: '关闭', 1: '1 级 5%', 2: '2 级 15%', 3: '3 级 20%' } },
  0x0005: { name: '启动强度', enums: { 0: '无此设置', 1: '1 级', 2: '2 级', 3: '3 级' } },
  0x0006: { name: 'ARB 防溜坡', enums: onOff }, 0x0007: { name: 'HDC 陡坡缓降', enums: onOff },
  0x0008: { name: 'TCS 牵引力控制', enums: onOff }, 0x0009: { name: '乘坐感应', enums: onOff },
  0x000a: { name: '定速巡航', enums: onOff }, 0x000b: { name: '单撑断电', enums: onOff },
  0x000c: { name: '倒车辅助', enums: onOff }, 0x000d: { name: '推车辅助', enums: onOff },
  0x000e: { name: '赛道模式', enums: onOff }, 0x000f: { name: '电池容量选择', unit: 'Ah' },
  0x1001: { name: '车辆前后移动', enums: { 0: '向前', 1: '向后' } },
  0x1002: { name: '车窗一键升降', enums: { 0: '上升', 1: '下降' } },
  0x1003: { name: '左前窗一键升降', enums: { 0: '上升', 1: '下降' } },
  0x1004: { name: '左后窗一键升降', enums: { 0: '上升', 1: '下降' } },
  0x1005: { name: '右前窗一键升降', enums: { 0: '上升', 1: '下降' } },
  0x1006: { name: '右后窗一键升降', enums: { 0: '上升', 1: '下降' } },
  0x1007: { name: '空调开关', enums: onOff },
  0x1008: { name: '制冷制热模式', enums: { 0: '制冷', 1: '制热' } },
  0x1009: { name: '空调风速', unit: '档' }, 0x1010: { name: '后备箱锁', enums: onOff },
  0x1012: { name: '空调运行时长', unit: 'min' },
};

const soundNames = ['开机', '关机', '设防', '撤防', '报警', '寻车', '超速提示', '倒车', '转向', '左转向', '右转向', '开座桶锁', '关座桶锁', '操作成功', '操作失败', '蓝牙距离不足', '来电提示', '防溜坡提示', '开龙头锁', '操作成功提示'];
export const soundParameters: Readonly<Record<number, CustomParameterDefinition>> = Object.fromEntries(
  soundNames.map((name, index) => [index + 1, { name }]),
);

export const peripheralParameters: Readonly<Record<number, CustomParameterDefinition>> = {
  0x0001: { name: 'NFC 开关', enums: { 0: '禁用', 1: '启用' } },
  0x0002: { name: 'NFC 录入', kind: 'empty' }, 0x0003: { name: 'NFC 账户查询', kind: 'empty' },
  0x0004: { name: 'NFC 删卡' }, 0x0005: { name: 'NFC 账号', kind: 'accounts' },
  0x0006: { name: '数字钥匙开关', enums: { 0: '禁用', 1: '启用' } },
  0x0007: { name: '数字钥匙设置', kind: 'bcd' },
  0x0008: { name: '掌纹开关', enums: { 0: '禁用', 1: '启用' } },
  0x0009: { name: '掌纹录入', kind: 'empty' }, 0x000a: { name: '掌纹查询', kind: 'empty' },
  0x000b: { name: '掌纹账户删除' }, 0x000c: { name: '掌纹账号', kind: 'accounts' },
  0x000d: { name: '人脸识别开关', enums: { 0: '禁用', 1: '启用' } },
  0x000e: { name: '人脸识别录入', kind: 'empty' }, 0x000f: { name: '人脸识别查询', kind: 'empty' },
  0x0010: { name: '人脸识别账户删除' }, 0x0011: { name: '人脸识别账号', kind: 'accounts' },
};
