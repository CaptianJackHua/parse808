import {
  authenticationBody,
  buildFrame,
  cameraCommandBody,
  downlinkPassthroughBody,
  generalResponseBody,
  locationBody,
  queryParametersBody,
  registrationBody,
  registrationResponseBody,
  setParametersBody,
  terminalControlBody,
  textMessageBody,
  u32,
} from './protocol/encode';
import { parseFrame } from './protocol/frame';
import type { ParseResult } from './protocol/types';

export interface WorkbenchHandlers {
  onSendToParser(hex: string): void;
  onOpenDetails(result: ParseResult, source: string): void;
}

interface FieldSpec {
  key: string;
  label: string;
  type: 'text' | 'number' | 'select' | 'datetime';
  value: string;
  options?: { value: string; label: string }[];
  hint?: string;
  wide?: boolean;
}

interface CommandSpec {
  id: number;
  name: string;
  direction: 'up' | 'down';
  fields: FieldSpec[];
  encode(values: Record<string, string>, version2019: boolean): Uint8Array;
}

const nowLocal = (): string => {
  const date = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
};

function num(value: string | undefined, fallback = 0): number {
  const parsed = Number((value ?? '').trim());
  return Number.isFinite(parsed) ? parsed : fallback;
}

function hexNum(value: string | undefined, fallback = 0): number {
  const cleaned = (value ?? '').trim().replace(/^0x/i, '');
  if (!cleaned) return fallback;
  const parsed = Number.parseInt(cleaned, 16);
  return Number.isFinite(parsed) ? parsed : fallback;
}

const commands: CommandSpec[] = [
  {
    id: 0x8001,
    name: '平台通用应答',
    direction: 'down',
    fields: [
      { key: 'ackSerial', label: '应答流水号', type: 'number', value: '1' },
      { key: 'ackId', label: '应答消息 ID', type: 'text', value: '0x0200' },
      { key: 'result', label: '应答结果', type: 'select', value: '0', options: [
        { value: '0', label: '0 · 成功/确认' },
        { value: '1', label: '1 · 失败' },
        { value: '2', label: '2 · 消息有误' },
        { value: '3', label: '3 · 不支持' },
      ] },
    ],
    encode: (values) => generalResponseBody(num(values.ackSerial), hexNum(values.ackId), num(values.result)),
  },
  {
    id: 0x8100,
    name: '终端注册应答',
    direction: 'down',
    fields: [
      { key: 'ackSerial', label: '应答流水号', type: 'number', value: '1' },
      { key: 'result', label: '注册结果', type: 'select', value: '0', options: [
        { value: '0', label: '0 · 成功' },
        { value: '1', label: '1 · 车辆已被注册' },
        { value: '2', label: '2 · 数据库中无该车辆' },
        { value: '3', label: '3 · 终端已被注册' },
        { value: '4', label: '4 · 数据库中无该终端' },
      ] },
      { key: 'authCode', label: '鉴权码（结果成功时下发）', type: 'text', value: 'AUTH-2026', wide: true },
    ],
    encode: (values) => registrationResponseBody(num(values.ackSerial), num(values.result), values.authCode ?? ''),
  },
  {
    id: 0x8103,
    name: '设置终端参数',
    direction: 'down',
    fields: [
      { key: 'heartbeat', label: '终端心跳间隔 0x0001（秒）', type: 'number', value: '60' },
      { key: 'strategy', label: '位置汇报策略 0x0020', type: 'select', value: '0', options: [
        { value: '0', label: '0 · 定时汇报' },
        { value: '1', label: '1 · 定距汇报' },
        { value: '2', label: '2 · 定时和定距汇报' },
      ] },
      { key: 'interval', label: '缺省时间汇报间隔 0x0029（秒）', type: 'number', value: '60' },
      { key: 'maxSpeed', label: '最高速度 0x0055（km/h）', type: 'number', value: '60' },
    ],
    encode: (values) => {
      const items: { id: number; data: Uint8Array }[] = [];
      if ((values.heartbeat ?? '').trim()) items.push({ id: 0x0001, data: u32(num(values.heartbeat)) });
      items.push({ id: 0x0020, data: u32(num(values.strategy)) });
      if ((values.interval ?? '').trim()) items.push({ id: 0x0029, data: u32(num(values.interval)) });
      if ((values.maxSpeed ?? '').trim()) items.push({ id: 0x0055, data: u32(num(values.maxSpeed)) });
      return setParametersBody(items);
    },
  },
  {
    id: 0x8104,
    name: '查询终端参数',
    direction: 'down',
    fields: [],
    encode: () => new Uint8Array(),
  },
  {
    id: 0x8105,
    name: '终端控制',
    direction: 'down',
    fields: [
      { key: 'command', label: '命令字', type: 'select', value: '4', options: [
        { value: '4', label: '4 · 终端复位' },
        { value: '5', label: '5 · 终端恢复出厂设置' },
      ] },
      { key: 'params', label: '命令参数（可空）', type: 'text', value: '', wide: true },
    ],
    encode: (values) => terminalControlBody(num(values.command, 4), values.params ?? ''),
  },
  {
    id: 0x8106,
    name: '查询指定终端参数',
    direction: 'down',
    fields: [
      { key: 'ids', label: '参数 ID 列表（逗号分隔）', type: 'text', value: '0x0001, 0x0020, 0x0029', wide: true, hint: '支持 0x0001 或 0001 写法' },
    ],
    encode: (values) => queryParametersBody((values.ids ?? '').split(/[,，\s]+/).filter(Boolean).map((item) => hexNum(item))),
  },
  {
    id: 0x8300,
    name: '文本信息下发',
    direction: 'down',
    fields: [
      { key: 'flags', label: '文本标志', type: 'select', value: '4', options: [
        { value: '0', label: '0 · 仅下发' },
        { value: '4', label: '0x04 · 终端显示器显示' },
        { value: '8', label: '0x08 · 终端 TTS 播读' },
        { value: '12', label: '0x0C · 显示 + TTS' },
      ] },
      { key: 'type', label: '文本类型', type: 'select', value: '1', options: [
        { value: '1', label: '1 · 通知' },
        { value: '2', label: '2 · 服务' },
      ] },
      { key: 'text', label: '文本内容（GBK 编码）', type: 'text', value: '请减速慢行', wide: true },
    ],
    encode: (values) => textMessageBody(num(values.flags, 4), num(values.type, 1), values.text ?? ''),
  },
  {
    id: 0x8801,
    name: '摄像头立即拍摄',
    direction: 'down',
    fields: [
      { key: 'channel', label: '通道 ID', type: 'number', value: '1' },
      { key: 'command', label: '拍摄命令（张，0 停止 / 65535 录像）', type: 'number', value: '1' },
      { key: 'interval', label: '拍照间隔（秒）', type: 'number', value: '0' },
      { key: 'save', label: '保存标志', type: 'select', value: '0', options: [
        { value: '0', label: '0 · 实时上传' },
        { value: '1', label: '1 · 保存' },
      ] },
      { key: 'resolution', label: '分辨率', type: 'select', value: '2', options: [
        { value: '1', label: '320×240' }, { value: '2', label: '640×480' }, { value: '3', label: '800×600' },
        { value: '4', label: '1024×768' }, { value: '5', label: '176×144' }, { value: '6', label: '352×288' },
        { value: '255', label: '最高分辨率' },
      ] },
      { key: 'quality', label: '图像/视频质量（1-10）', type: 'number', value: '5' },
      { key: 'brightness', label: '亮度（0-255）', type: 'number', value: '128' },
      { key: 'contrast', label: '对比度（0-255）', type: 'number', value: '128' },
      { key: 'saturation', label: '饱和度（0-255）', type: 'number', value: '128' },
      { key: 'chroma', label: '色度（0-255）', type: 'number', value: '128' },
    ],
    encode: (values) => cameraCommandBody({
      channel: num(values.channel, 1),
      command: num(values.command, 1),
      interval: num(values.interval),
      save: num(values.save),
      resolution: num(values.resolution, 2),
      quality: num(values.quality, 5),
      brightness: num(values.brightness, 128),
      contrast: num(values.contrast, 128),
      saturation: num(values.saturation, 128),
      chroma: num(values.chroma, 128),
    }),
  },
  {
    id: 0x8900,
    name: '数据下行透传',
    direction: 'down',
    fields: [
      { key: 'subtype', label: '透传数据类型', type: 'select', value: '0x04', options: [
        { value: '0x01', label: '0x01 · 车载通信数据' },
        { value: '0x02', label: '0x02 · 电动车电池数据' },
        { value: '0x03', label: '0x03 · 通信卡网络信息' },
        { value: '0x04', label: '0x04 · 蓝牙信息' },
        { value: '0x05', label: '0x05 · 定位模块信息' },
        { value: '0x10', label: '0x10 · OTA 升级' },
        { value: '0x11', label: '0x11 · 自定义调测' },
        { value: '0x20', label: '0x20 · 参数指令' },
        { value: '0x21', label: '0x21 · 天气数据请求' },
      ] },
      { key: 'payload', label: '透传数据（HEX，可空）', type: 'text', value: '', wide: true, hint: '例如 0x11 调测可填 41542B5645523F（AT+VER?）' },
    ],
    encode: (values) => downlinkPassthroughBody(hexNum(values.subtype, 0x04), values.payload ?? ''),
  },
  {
    id: 0x0100,
    name: '终端注册',
    direction: 'up',
    fields: [
      { key: 'province', label: '省域 ID', type: 'number', value: '11' },
      { key: 'city', label: '市县域 ID', type: 'number', value: '1' },
      { key: 'manufacturer', label: '制造商 ID（5/11 字节）', type: 'text', value: 'TEST1' },
      { key: 'model', label: '终端型号（8/30 字节）', type: 'text', value: 'JT808-T1' },
      { key: 'terminalId', label: '终端 ID（7/30 字节）', type: 'text', value: '1234567' },
      { key: 'plateColor', label: '车牌颜色', type: 'select', value: '2', options: [
        { value: '0', label: '0 · 未上牌' }, { value: '1', label: '1 · 蓝色' }, { value: '2', label: '2 · 黄色' },
        { value: '3', label: '3 · 黑色' }, { value: '4', label: '4 · 白色' }, { value: '5', label: '5 · 绿色' },
      ] },
      { key: 'plate', label: '车牌号', type: 'text', value: '京A12345' },
    ],
    encode: (values, version2019) => registrationBody({
      province: num(values.province),
      city: num(values.city),
      manufacturer: values.manufacturer ?? '',
      model: values.model ?? '',
      terminalId: values.terminalId ?? '',
      plateColor: num(values.plateColor),
      plate: values.plate ?? '',
      version2019,
    }),
  },
  {
    id: 0x0102,
    name: '终端鉴权',
    direction: 'up',
    fields: [
      { key: 'authCode', label: '鉴权码', type: 'text', value: 'AUTH-2026', wide: true, hint: '长度按实际字节写入首字节' },
    ],
    encode: (values) => authenticationBody(values.authCode ?? ''),
  },
  {
    id: 0x0002,
    name: '终端心跳',
    direction: 'up',
    fields: [],
    encode: () => new Uint8Array(),
  },
  {
    id: 0x0200,
    name: '位置信息汇报',
    direction: 'up',
    fields: [
      { key: 'alarm', label: '报警标志（HEX）', type: 'text', value: '0x00000000' },
      { key: 'status', label: '状态（HEX）', type: 'text', value: '0x00000002' },
      { key: 'latitude', label: '纬度（度，负数为南纬）', type: 'text', value: '39.908722' },
      { key: 'longitude', label: '经度（度，负数为西经）', type: 'text', value: '116.397499' },
      { key: 'altitude', label: '高程（米）', type: 'number', value: '30' },
      { key: 'speed', label: '速度（km/h）', type: 'text', value: '45.5' },
      { key: 'direction', label: '方向（0-359）', type: 'number', value: '90' },
      { key: 'time', label: '定位时间', type: 'datetime', value: nowLocal(), wide: true },
    ],
    encode: (values) => locationBody({
      alarm: hexNum(values.alarm),
      status: hexNum(values.status, 2),
      latitude: num(values.latitude, 39.908722),
      longitude: num(values.longitude, 116.397499),
      altitude: num(values.altitude, 30),
      speed: num(values.speed, 0),
      direction: num(values.direction, 90),
      time: values.time || new Date(),
    }),
  },
];

interface ScenarioFrame {
  direction: 'up' | 'down';
  note: string;
  frame: string;
}

interface Scenario {
  key: string;
  name: string;
  description: string;
  build(): ScenarioFrame[];
}

const sessionPhone = '000000123456';
const frame = (messageId: number, serial: number, body: Uint8Array, _direction: 'up' | 'down'): ScenarioFrame['frame'] =>
  buildFrame({ messageId, phone: sessionPhone, serial, body, version2019: false });

const scenarios: Scenario[] = [
  {
    key: 'register',
    name: '注册 → 鉴权 → 心跳',
    description: '终端首次接入的完整链路，含平台注册应答与鉴权码下发。',
    build: () => [
      { direction: 'up', note: '终端上报注册信息', frame: frame(0x0100, 1, registrationBody({
        province: 11, city: 1, manufacturer: 'TEST1', model: 'JT808-T1', terminalId: '1234567', plateColor: 2, plate: '京A12345',
      }), 'up') },
      { direction: 'down', note: '平台应答成功并下发鉴权码', frame: frame(0x8100, 1, registrationResponseBody(1, 0, 'AUTH-2026'), 'down') },
      { direction: 'up', note: '终端通用应答确认收到注册应答', frame: frame(0x0001, 2, generalResponseBody(1, 0x8100, 0), 'up') },
      { direction: 'up', note: '终端使用鉴权码鉴权', frame: frame(0x0102, 3, authenticationBody('AUTH-2026'), 'up') },
      { direction: 'up', note: '终端心跳保活', frame: frame(0x0002, 4, new Uint8Array(), 'up') },
      { direction: 'down', note: '平台应答心跳', frame: frame(0x8001, 2, generalResponseBody(4, 0x0002, 0), 'down') },
    ],
  },
  {
    key: 'command',
    name: '参数设置 → 文本下发',
    description: '平台下发参数与文本，终端逐条通用应答。',
    build: () => [
      { direction: 'down', note: '平台设置心跳间隔、汇报策略等 4 个参数', frame: frame(0x8103, 10, setParametersBody([
        { id: 0x0001, data: u32(60) },
        { id: 0x0020, data: u32(0) },
        { id: 0x0029, data: u32(60) },
        { id: 0x0055, data: u32(60) },
      ]), 'down') },
      { direction: 'up', note: '终端通用应答', frame: frame(0x0001, 11, generalResponseBody(10, 0x8103, 0), 'up') },
      { direction: 'down', note: '平台下发文本信息', frame: frame(0x8300, 12, textMessageBody(4, 1, '请减速慢行'), 'down') },
      { direction: 'up', note: '终端通用应答', frame: frame(0x0001, 13, generalResponseBody(12, 0x8300, 0), 'up') },
      { direction: 'down', note: '平台查询指定终端参数', frame: frame(0x8106, 14, queryParametersBody([0x0001, 0x0020, 0x0029]), 'down') },
      { direction: 'up', note: '终端通用应答', frame: frame(0x0001, 15, generalResponseBody(14, 0x8106, 0), 'up') },
    ],
  },
  {
    key: 'location',
    name: '位置汇报 → 透传查询',
    description: '位置上报、平台应答，以及下行透传查询与终端应答。',
    build: () => [
      { direction: 'up', note: '终端上报位置信息', frame: frame(0x0200, 20, locationBody({
        alarm: 0, status: 2, latitude: 39.908722, longitude: 116.397499,
        altitude: 30, speed: 45.5, direction: 90, time: new Date(),
      }), 'up') },
      { direction: 'down', note: '平台应答位置汇报', frame: frame(0x8001, 20, generalResponseBody(20, 0x0200, 0), 'down') },
      { direction: 'down', note: '平台查询蓝牙信息（透传 0x04）', frame: frame(0x8900, 21, downlinkPassthroughBody(0x04), 'down') },
      { direction: 'up', note: '终端通用应答', frame: frame(0x0001, 22, generalResponseBody(21, 0x8900, 0), 'up') },
      { direction: 'down', note: '平台下发调测指令（透传 0x11）', frame: frame(0x8900, 23, downlinkPassthroughBody(0x11, '41542B5645523F'), 'down') },
      { direction: 'up', note: '终端通用应答', frame: frame(0x0001, 24, generalResponseBody(23, 0x8900, 0), 'up') },
    ],
  },
];

const directionText = { up: '上行', down: '下行' } as const;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function mountWorkbench(handlers: WorkbenchHandlers): HTMLElement {
  const root = el('div', 'workbench-grid');
  root.innerHTML = `
    <section class="panel builder-panel">
      <div class="panel-heading">
        <div><span class="step-index">01</span><h2>指令构造</h2></div>
        <span class="subtle-label">平台 ↔ 终端</span>
      </div>
      <div class="builder-body">
        <div class="form-grid">
          <label class="form-field form-field-wide"><span>指令</span><select id="wbCommand"></select></label>
          <label class="form-field"><span>协议版本</span><select id="wbVersion"><option value="2011">2011</option><option value="2019">2019</option></select></label>
          <label class="form-field"><span>终端手机号</span><input id="wbPhone" value="000000123456" spellcheck="false" /></label>
          <label class="form-field"><span>消息流水号</span><input id="wbSerial" type="number" min="0" max="65535" value="1" /></label>
        </div>
        <div class="form-section-title"><span>指令参数</span><small id="wbHint"></small></div>
        <div id="wbFields" class="form-grid form-grid-2"></div>
        <div class="button-row builder-actions">
          <button id="wbGenerate" class="button primary" type="button">生成报文</button>
          <button id="wbCopy" class="button secondary" type="button">复制</button>
          <button id="wbSend" class="button ghost" type="button">送入解析器</button>
        </div>
        <div id="wbMessage" class="inline-message" role="status"></div>
      </div>
    </section>
    <section class="panel output-panel workbench-output">
      <div class="panel-heading">
        <div><span class="step-index">02</span><h2>生成结果</h2></div>
        <span id="wbMeta" class="subtle-label">—</span>
      </div>
      <div id="wbPreview" class="wb-preview"></div>
      <div class="session-heading">
        <div><h2>联调会话模拟</h2><span class="subtle-label">纯前端演示，不连接真实终端</span></div>
      </div>
      <div class="session-actions" id="wbScenarios"></div>
      <div id="wbSession" class="session-list"><p class="session-empty">选择上方场景，查看一段可对照的上下行会话。</p></div>
    </section>
  `;

  const $ = <T extends HTMLElement>(selector: string): T => root.querySelector<T>(selector)!;
  const commandSelect = $<HTMLSelectElement>('#wbCommand');
  const versionSelect = $<HTMLSelectElement>('#wbVersion');
  const phoneInput = $<HTMLInputElement>('#wbPhone');
  const serialInput = $<HTMLInputElement>('#wbSerial');
  const fieldsHost = $<HTMLDivElement>('#wbFields');
  const previewHost = $<HTMLDivElement>('#wbPreview');
  const messageHost = $<HTMLDivElement>('#wbMessage');
  const metaHost = $<HTMLSpanElement>('#wbMeta');
  const hintHost = $<HTMLElement>('#wbHint');
  const sessionHost = $<HTMLDivElement>('#wbSession');
  const scenarioHost = $<HTMLDivElement>('#wbScenarios');

  let current: CommandSpec = commands[1];
  let lastFrame = '';

  const downGroup = el('optgroup');
  downGroup.label = '平台 → 终端';
  const upGroup = el('optgroup');
  upGroup.label = '终端 → 平台';
  for (const command of commands) {
    const option = new Option(`${command.name}（0x${command.id.toString(16).toUpperCase().padStart(4, '0')}）`, String(command.id));
    (command.direction === 'down' ? downGroup : upGroup).append(option);
  }
  commandSelect.append(upGroup, downGroup);

  function showMessage(text: string, success = true): void {
    messageHost.textContent = text;
    messageHost.className = `inline-message visible ${success ? 'success-text' : 'error-text'}`;
  }

  function readValues(): Record<string, string> {
    const values: Record<string, string> = {};
    for (const input of fieldsHost.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-key]')) {
      values[input.dataset.key!] = input.value;
    }
    return values;
  }

  function renderFields(): void {
    fieldsHost.replaceChildren();
    hintHost.textContent = current.fields.length ? '' : '该指令消息体为空';
    for (const spec of current.fields) {
      const label = el('label', `form-field${spec.wide ? ' form-field-wide' : ''}`);
      label.append(el('span', undefined, spec.label));
      let input: HTMLInputElement | HTMLSelectElement;
      if (spec.type === 'select') {
        const select = el('select');
        for (const option of spec.options ?? []) select.append(new Option(option.label, option.value));
        select.value = spec.value;
        input = select;
      } else {
        const fieldInput = el('input');
        fieldInput.type = spec.type === 'datetime' ? 'datetime-local' : spec.type;
        if (spec.type === 'datetime') fieldInput.step = '1';
        fieldInput.value = spec.value;
        fieldInput.spellcheck = false;
        input = fieldInput;
      }
      input.dataset.key = spec.key;
      label.append(input);
      if (spec.hint) label.append(el('small', 'form-hint', spec.hint));
      fieldsHost.append(label);
    }
  }

  function renderScenarioButtons(): void {
    for (const scenario of scenarios) {
      const button = el('button', 'button secondary scenario-button', scenario.name);
      button.type = 'button';
      button.title = scenario.description;
      button.addEventListener('click', () => {
        scenarioHost.querySelectorAll('.scenario-button').forEach((node) => node.classList.remove('active'));
        button.classList.add('active');
        renderSession(scenario);
      });
      scenarioHost.append(button);
    }
  }

  function renderSession(scenario: Scenario): void {
    sessionHost.replaceChildren();
    const frames = scenario.build();
    for (const item of frames) {
      const result = parseFrame(item.frame);
      const name = result.header?.messageName ?? '未知消息';
      const row = el('button', `session-item ${item.direction}`);
      row.type = 'button';
      const badge = el('span', `session-badge ${item.direction}`, directionText[item.direction]);
      const main = el('div', 'session-main');
      const title = el('strong', undefined, name);
      const meta = el('small', undefined, `${result.header?.messageId ?? '—'} · 流水号 ${result.header?.serialNumber ?? '—'}`);
      const note = el('p', undefined, item.note);
      main.append(title, meta, note);
      const hex = el('code', 'session-hex', item.frame);
      row.append(badge, main, hex);
      row.addEventListener('click', () => handlers.onOpenDetails(result, `${scenario.name} · ${directionText[item.direction]} · ${item.note}`));
      sessionHost.append(row);
    }
    sessionHost.append(el('p', 'session-note', `场景「${scenario.name}」共 ${frames.length} 帧，点击任意一行查看逐字段解析。`));
  }

  function renderPreview(frameHex: string): void {
    previewHost.replaceChildren();
    if (!frameHex) {
      previewHost.append(el('p', 'session-empty', '点击「生成报文」后在这里查看完整 7E 帧。'));
      metaHost.textContent = '—';
      return;
    }
    const result = parseFrame(frameHex);
    const hex = el('pre', 'generated-hex', frameHex);
    const chips = el('div', 'meta-chips');
    chips.append(
      el('span', 'meta-chip', result.header?.messageId ?? '未知'),
      el('span', 'meta-chip', result.header?.messageName ?? '—'),
      el('span', 'meta-chip', `消息体 ${result.header?.actualBodyLength ?? 0} 字节`),
      el('span', 'meta-chip', `流水号 ${result.header?.serialNumber ?? '—'}`),
      el('span', `meta-chip ${result.ok ? 'chip-success' : 'chip-error'}`, result.ok ? 'XOR 校验通过' : `校验异常：${result.expectedChecksum} ≠ ${result.actualChecksum}`),
    );
    previewHost.append(hex, chips);
    metaHost.textContent = `${result.rawHex.replaceAll(' ', '').length / 2} 字节 · 7E 帧`;
    lastFrame = frameHex;
  }

  function generate(): void {
    try {
      const body = current.encode(readValues(), versionSelect.value === '2019');
      const serial = num(serialInput.value) & 0xffff;
      const frameHex = buildFrame({
        messageId: current.id,
        phone: phoneInput.value,
        serial,
        body,
        version2019: versionSelect.value === '2019',
      });
      renderPreview(frameHex);
      serialInput.value = String((serial + 1) & 0xffff);
      showMessage(`已生成 ${current.name}，共 ${body.length} 字节消息体。`);
    } catch (error) {
      showMessage(`生成失败：${error instanceof Error ? error.message : String(error)}`, false);
    }
  }

  async function copyFrame(): Promise<void> {
    if (!lastFrame) {
      showMessage('请先生成报文。', false);
      return;
    }
    try {
      await navigator.clipboard.writeText(lastFrame);
      showMessage('已复制到剪贴板。');
    } catch {
      showMessage('浏览器未允许剪贴板访问，请手动复制。', false);
    }
  }

  commandSelect.addEventListener('change', () => {
    current = commands.find((command) => String(command.id) === commandSelect.value) ?? commands[0];
    renderFields();
    generate();
  });
  $<HTMLButtonElement>('#wbGenerate').addEventListener('click', generate);
  $<HTMLButtonElement>('#wbCopy').addEventListener('click', copyFrame);
  $<HTMLButtonElement>('#wbSend').addEventListener('click', () => {
    if (!lastFrame) {
      showMessage('请先生成报文。', false);
      return;
    }
    handlers.onSendToParser(lastFrame);
  });

  commandSelect.value = String(current.id);
  renderFields();
  renderScenarioButtons();
  renderPreview('');
  generate();
  return root;
}
