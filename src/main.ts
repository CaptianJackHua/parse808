import './style.css';
import { getBatchStats, parseBatchLog } from './batch';
import type { BatchRecord } from './batch';
import { createDetails, createEmptyDetails } from './details';
import { normalizeHex } from './protocol/codec';
import { parseFrame } from './protocol/frame';
import type { ParseResult } from './protocol/types';
import { mountWorkbench } from './workbench';

const sampleFrame = '7E 00 02 00 00 00 00 00 12 34 56 00 01 73 7E';
const pageSize = 12;

const app = document.querySelector<HTMLDivElement>('#app')!;
app.innerHTML = `
  <header class="app-header">
    <a class="brand" href="#" aria-label="JT808 报文解析工具首页">
      <span class="brand-mark">JT<span>808</span></span>
      <span class="brand-copy"><strong>报文解析工具</strong><small>MESSAGE ANALYZER</small></span>
    </a>
    <div class="header-meta">
      <span class="protocol-badge">JT/T 808 · V5.6</span>
      <span class="local-badge"><i></i> 浏览器本地解析</span>
    </div>
  </header>
  <main class="app-main">
    <section class="intro">
      <div>
        <p class="eyebrow">PROTOCOL WORKBENCH</p>
        <h1>让每一字节，都清晰可读</h1>
        <p>解析消息头、位置附加项、终端参数与自定义透传，数据不会离开当前设备。</p>
      </div>
      <div class="intro-feature"><span>2011 / 2019</span><small>双版本消息头</small></div>
    </section>
    <nav class="workspace-tabs" aria-label="解析模式">
      <button id="singleTab" class="workspace-tab active" type="button" aria-selected="true">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 9l-4 3 4 3m8-6 4 3-4 3m-3-9-2 12"/></svg>
        单条报文解析
      </button>
      <button id="batchTab" class="workspace-tab" type="button" aria-selected="false">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h16M4 18h10"/></svg>
        批量日志解析
      </button>
      <button id="workbenchTab" class="workspace-tab" type="button" aria-selected="false">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 6h6v6m0-6-8 8M10 6H5v13h13v-5"/></svg>
        联调工作台
      </button>
    </nav>

    <section id="singlePanel" class="tab-panel">
      <div class="single-grid">
        <section class="panel input-panel">
          <div class="panel-heading">
            <div><span class="step-index">01</span><h2>输入报文</h2></div>
            <span id="byteCounter" class="subtle-label">0 字节</span>
          </div>
          <label class="sr-only" for="hexInput">十六进制 JT808 报文</label>
          <textarea id="hexInput" spellcheck="false" placeholder="粘贴以 7E 开头、7E 结尾的十六进制报文…"></textarea>
          <div class="input-hint"><span>支持空格、换行、逗号及 0x 前缀</span><span>Ctrl + Enter 解析</span></div>
          <div id="singleMessage" class="inline-message" role="status"></div>
          <div class="button-row">
            <button id="parseButton" class="button primary" type="button">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>解析报文
            </button>
            <button id="exampleButton" class="button secondary" type="button">载入示例</button>
            <button id="clearButton" class="button ghost" type="button">清空</button>
            <button id="copyInputButton" class="button ghost icon-button" type="button" title="复制原始报文" aria-label="复制原始报文">
              <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/></svg>
            </button>
          </div>
          <div class="format-note">
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v6m0-10v1"/></svg>
            <p>工具会验证标识位、转义、XOR 校验和消息体长度。异常报文也会尽量保留已解析字段。</p>
          </div>
        </section>
        <section class="panel output-panel">
          <div class="panel-heading">
            <div><span class="step-index">02</span><h2>解析结果</h2></div>
            <span class="subtle-label">字段 / HEX / JSON</span>
          </div>
          <div id="singleResult" class="result-container"></div>
        </section>
      </div>
    </section>

    <section id="batchPanel" class="tab-panel" hidden>
      <section id="dropZone" class="drop-zone" tabindex="0" role="button" aria-label="选择或拖入日志文件">
        <input id="fileInput" type="file" accept=".log,.txt,text/plain" hidden />
        <div class="upload-icon"><svg viewBox="0 0 32 32" aria-hidden="true"><path d="M16 22V6m-6 6 6-6 6 6M6 20v6h20v-6"/></svg></div>
        <div><h2>拖入日志文件，开始批量解析</h2><p>或点击选择 <strong>.log / .txt</strong> 文件，支持一行多帧与上下行混合日志</p></div>
        <button id="chooseFileButton" class="button secondary" type="button">选择日志文件</button>
      </section>
      <div id="batchMessage" class="inline-message batch-message" role="status"></div>
      <div id="batchWorkspace" hidden>
        <div class="file-toolbar">
          <div class="file-identity"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 2h8l4 4v16H6zM14 2v5h5"/></svg><div><strong id="fileName"></strong><span id="fileMeta"></span></div></div>
          <button id="resetBatchButton" class="button ghost" type="button">解析其他文件</button>
        </div>
        <section class="stats-grid" aria-label="批量统计">
          <article class="stat-card"><span>提取报文</span><strong id="statTotal">0</strong><small>总帧数</small></article>
          <article class="stat-card success"><span>解析成功</span><strong id="statSuccess">0</strong><small id="successRate">0%</small></article>
          <article class="stat-card error"><span>解析异常</span><strong id="statFailed">0</strong><small>单帧错误已隔离</small></article>
          <article class="stat-card uplink"><span>终端上行</span><strong id="statUplink">0</strong><small>终端 → 平台</small></article>
          <article class="stat-card downlink"><span>平台下行</span><strong id="statDownlink">0</strong><small>平台 → 终端</small></article>
        </section>
        <section class="panel type-panel">
          <div class="panel-heading"><div><h2>消息类型分布</h2></div><span class="subtle-label">点击类型可快速筛选</span></div>
          <div id="typeDistribution" class="type-distribution"></div>
        </section>
        <section class="panel records-panel">
          <div class="records-heading"><div><h2>报文明细</h2><span id="filterSummary" class="subtle-label"></span></div><span class="subtle-label">点击记录查看完整字段</span></div>
          <div class="filters">
            <label class="search-box"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></svg><input id="searchFilter" type="search" placeholder="搜索手机号、摘要或 Hex" /></label>
            <select id="typeFilter" aria-label="按消息类型筛选"><option value="">全部消息类型</option></select>
            <select id="directionFilter" aria-label="按方向筛选"><option value="">全部方向</option><option>终端→平台</option><option>平台→终端</option><option>未知方向</option></select>
            <select id="statusFilter" aria-label="按状态筛选"><option value="">全部状态</option><option value="success">解析成功</option><option value="failed">解析异常</option></select>
            <button id="resetFiltersButton" class="button ghost" type="button">重置筛选</button>
          </div>
          <div class="table-scroll">
            <table>
              <thead><tr><th>时间 / 行号</th><th>消息类型</th><th>方向</th><th>流水号</th><th>解析摘要</th><th>原始报文</th><th>状态</th></tr></thead>
              <tbody id="recordRows"></tbody>
            </table>
          </div>
          <div class="pagination"><span id="pageInfo"></span><div><button id="previousPage" class="button ghost" type="button">上一页</button><button id="nextPage" class="button ghost" type="button">下一页</button></div></div>
        </section>
      </div>
    </section>

    <section id="workbenchPanel" class="tab-panel" hidden></section>
  </main>
  <footer class="app-footer"><span>JT808 Message Analyzer</span><span>协议定义依据 JT/T 808 V5.6 · 所有数据仅在本地处理</span></footer>
  <dialog id="detailDialog" class="detail-dialog">
    <div class="dialog-heading"><div><span class="eyebrow">MESSAGE DETAIL</span><h2>报文完整详情</h2></div><button id="closeDialogButton" class="dialog-close" type="button" aria-label="关闭详情">×</button></div>
    <div id="dialogResult" class="dialog-result"></div>
  </dialog>
`;

function $<T extends HTMLElement>(selector: string): T {
  return document.querySelector<T>(selector)!;
}

const hexInput = $<HTMLTextAreaElement>('#hexInput');
const singleResult = $<HTMLDivElement>('#singleResult');
const singleMessage = $<HTMLDivElement>('#singleMessage');
const batchWorkspace = $<HTMLDivElement>('#batchWorkspace');
const batchMessage = $<HTMLDivElement>('#batchMessage');
const fileInput = $<HTMLInputElement>('#fileInput');
const dropZone = $<HTMLElement>('#dropZone');
const detailDialog = $<HTMLDialogElement>('#detailDialog');
const dialogResult = $<HTMLDivElement>('#dialogResult');
let batchRecords: BatchRecord[] = [];
let currentPage = 1;

type TabKey = 'single' | 'batch' | 'workbench';

function switchTab(tab: TabKey): void {
  const tabs: { key: TabKey; button: string; panel: string }[] = [
    { key: 'single', button: '#singleTab', panel: '#singlePanel' },
    { key: 'batch', button: '#batchTab', panel: '#batchPanel' },
    { key: 'workbench', button: '#workbenchTab', panel: '#workbenchPanel' },
  ];
  for (const item of tabs) {
    const active = item.key === tab;
    $<HTMLButtonElement>(item.button).classList.toggle('active', active);
    $<HTMLButtonElement>(item.button).setAttribute('aria-selected', String(active));
    $<HTMLElement>(item.panel).hidden = !active;
  }
}

function updateByteCounter(): void {
  try {
    $<HTMLSpanElement>('#byteCounter').textContent = `${normalizeHex(hexInput.value).length / 2} 字节`;
  } catch {
    $<HTMLSpanElement>('#byteCounter').textContent = '等待有效 Hex';
  }
}

function showSingleResult(result: ParseResult): void {
  singleResult.replaceChildren(createDetails(result));
  singleResult.scrollTo({ top: 0 });
  singleMessage.textContent = result.ok ? '解析完成，校验通过。' : `已完成可恢复解析：${result.errors[0] ?? '请查看异常提示'}`;
  singleMessage.className = `inline-message visible ${result.ok ? 'success-text' : 'error-text'}`;
}

function parseSingle(): void {
  showSingleResult(parseFrame(hexInput.value));
}

function loadExample(): void {
  hexInput.value = sampleFrame;
  updateByteCounter();
  parseSingle();
}

function clearSingle(): void {
  hexInput.value = '';
  singleResult.replaceChildren(createEmptyDetails());
  singleMessage.textContent = '';
  singleMessage.className = 'inline-message';
  updateByteCounter();
  hexInput.focus();
}

async function copyText(text: string, button: HTMLButtonElement): Promise<void> {
  try {
    await navigator.clipboard.writeText(text);
    const original = button.getAttribute('aria-label') ?? '复制';
    button.setAttribute('aria-label', '已复制');
    window.setTimeout(() => button.setAttribute('aria-label', original), 1200);
  } catch {
    singleMessage.textContent = '浏览器未允许剪贴板访问，请手动复制。';
    singleMessage.className = 'inline-message visible error-text';
  }
}

function filteredRecords(): BatchRecord[] {
  const keyword = $<HTMLInputElement>('#searchFilter').value.trim().toLowerCase();
  const type = $<HTMLSelectElement>('#typeFilter').value;
  const direction = $<HTMLSelectElement>('#directionFilter').value;
  const status = $<HTMLSelectElement>('#statusFilter').value;
  return batchRecords.filter((record) => {
    const result = record.result;
    const recordType = result.header?.messageId ?? '解析失败';
    if (type && recordType !== type) return false;
    if (direction && record.direction !== direction) return false;
    if (status === 'success' && !result.ok) return false;
    if (status === 'failed' && result.ok) return false;
    if (!keyword) return true;
    const haystack = [result.rawHex, result.summary, result.header?.phone, result.header?.messageName, record.timestamp]
      .filter(Boolean).join(' ').toLowerCase();
    return haystack.includes(keyword);
  });
}

function textCell(text: string, className = ''): HTMLTableCellElement {
  const cell = document.createElement('td');
  cell.textContent = text;
  if (className) cell.className = className;
  return cell;
}

function openDetails(result: ParseResult, sourceText: string): void {
  const source = document.createElement('div');
  source.className = 'record-source';
  source.textContent = sourceText;
  dialogResult.replaceChildren(source, createDetails(result));
  detailDialog.showModal();
}

function openRecord(record: BatchRecord): void {
  openDetails(record.result, `日志第 ${record.sourceLine} 行 · ${record.timestamp} · 日志方向 ${record.direction}`);
}

function renderBatchTable(): void {
  const records = filteredRecords();
  const totalPages = Math.max(1, Math.ceil(records.length / pageSize));
  currentPage = Math.min(currentPage, totalPages);
  const pageRecords = records.slice((currentPage - 1) * pageSize, currentPage * pageSize);
  const rows = $<HTMLTableSectionElement>('#recordRows');
  rows.replaceChildren();
  if (!pageRecords.length) {
    const row = document.createElement('tr');
    const cell = textCell('没有符合当前筛选条件的报文', 'table-empty');
    cell.colSpan = 7;
    row.append(cell);
    rows.append(row);
  }
  for (const record of pageRecords) {
    const result = record.result;
    const row = document.createElement('tr');
    row.tabIndex = 0;
    const time = document.createElement('td');
    time.append(document.createTextNode(record.timestamp));
    const line = document.createElement('small');
    line.textContent = `第 ${record.sourceLine} 行`;
    time.append(line);
    row.append(time);
    const type = document.createElement('td');
    const typeName = document.createElement('strong');
    typeName.textContent = result.header?.messageName ?? '帧解析失败';
    const typeId = document.createElement('small');
    typeId.textContent = result.header?.messageId ?? '—';
    type.append(typeName, typeId);
    row.append(type);
    row.append(textCell(record.direction, record.direction === '终端→平台' ? 'direction-up' : record.direction === '平台→终端' ? 'direction-down' : ''));
    row.append(textCell(result.header ? String(result.header.serialNumber) : '—', 'mono'));
    row.append(textCell(result.summary ?? result.errors[0] ?? '—', 'summary-cell'));
    row.append(textCell(result.rawHex || '—', 'raw-cell mono'));
    const status = document.createElement('td');
    const pill = document.createElement('span');
    pill.className = `status-pill ${result.ok ? 'success' : 'error'}`;
    pill.textContent = result.ok ? '成功' : '异常';
    status.append(pill);
    row.append(status);
    row.addEventListener('click', () => openRecord(record));
    row.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openRecord(record);
      }
    });
    rows.append(row);
  }
  $<HTMLSpanElement>('#filterSummary').textContent = `筛选出 ${records.length} / ${batchRecords.length} 条`;
  $<HTMLSpanElement>('#pageInfo').textContent = `第 ${currentPage} / ${totalPages} 页 · 每页 ${pageSize} 条`;
  $<HTMLButtonElement>('#previousPage').disabled = currentPage <= 1;
  $<HTMLButtonElement>('#nextPage').disabled = currentPage >= totalPages;
}

function renderBatchStats(): void {
  const stats = getBatchStats(batchRecords);
  $<HTMLElement>('#statTotal').textContent = String(stats.total);
  $<HTMLElement>('#statSuccess').textContent = String(stats.success);
  $<HTMLElement>('#statFailed').textContent = String(stats.failed);
  $<HTMLElement>('#statUplink').textContent = String(stats.uplink);
  $<HTMLElement>('#statDownlink').textContent = String(stats.downlink);
  $<HTMLElement>('#successRate').textContent = `成功率 ${stats.total ? Math.round(stats.success / stats.total * 100) : 0}%`;
  const distribution = $<HTMLDivElement>('#typeDistribution');
  distribution.replaceChildren();
  const sorted = [...stats.messageTypes.entries()].sort((a, b) => b[1].count - a[1].count);
  for (const [id, item] of sorted) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'type-chip';
    const idNode = document.createElement('span');
    idNode.textContent = id;
    const name = document.createElement('strong');
    name.textContent = item.name;
    const count = document.createElement('b');
    count.textContent = String(item.count);
    button.append(idNode, name, count);
    button.addEventListener('click', () => {
      $<HTMLSelectElement>('#typeFilter').value = id;
      currentPage = 1;
      renderBatchTable();
    });
    distribution.append(button);
  }
  const typeFilter = $<HTMLSelectElement>('#typeFilter');
  typeFilter.replaceChildren(new Option('全部消息类型', ''));
  for (const [id, item] of sorted) typeFilter.append(new Option(`${id} ${item.name}`, id));
}

async function loadLogFile(file: File): Promise<void> {
  if (!/\.(log|txt)$/i.test(file.name)) {
    batchMessage.textContent = '请选择 .log 或 .txt 日志文件。';
    batchMessage.className = 'inline-message batch-message visible error-text';
    return;
  }
  batchMessage.textContent = '正在本地解析日志…';
  batchMessage.className = 'inline-message batch-message visible';
  try {
    const text = await file.text();
    batchRecords = parseBatchLog(text);
    currentPage = 1;
    $<HTMLElement>('#fileName').textContent = file.name;
    $<HTMLElement>('#fileMeta').textContent = `${(file.size / 1024).toFixed(1)} KB · ${text.split(/\r\n|\n|\r/).length} 行日志`;
    batchWorkspace.hidden = batchRecords.length === 0;
    for (const selector of ['#searchFilter', '#typeFilter', '#directionFilter', '#statusFilter']) {
      $<HTMLInputElement | HTMLSelectElement>(selector).value = '';
    }
    if (batchRecords.length) {
      renderBatchStats();
      renderBatchTable();
      batchMessage.textContent = `解析完成，共提取 ${batchRecords.length} 帧报文。`;
      batchMessage.className = 'inline-message batch-message visible success-text';
    } else {
      batchMessage.textContent = '日志中未识别到完整的 7E…7E 报文，请检查文件内容。';
      batchMessage.className = 'inline-message batch-message visible error-text';
    }
  } catch (error) {
    batchMessage.textContent = `文件读取失败：${error instanceof Error ? error.message : String(error)}`;
    batchMessage.className = 'inline-message batch-message visible error-text';
  }
}

function resetBatch(): void {
  batchRecords = [];
  currentPage = 1;
  fileInput.value = '';
  batchWorkspace.hidden = true;
  batchMessage.textContent = '';
  batchMessage.className = 'inline-message batch-message';
}

$<HTMLButtonElement>('#singleTab').addEventListener('click', () => switchTab('single'));
$<HTMLButtonElement>('#batchTab').addEventListener('click', () => switchTab('batch'));
$<HTMLButtonElement>('#workbenchTab').addEventListener('click', () => switchTab('workbench'));
$<HTMLElement>('#workbenchPanel').append(mountWorkbench({
  onSendToParser: (hex) => {
    hexInput.value = hex;
    updateByteCounter();
    switchTab('single');
    parseSingle();
  },
  onOpenDetails: openDetails,
}));
$<HTMLButtonElement>('#parseButton').addEventListener('click', parseSingle);
$<HTMLButtonElement>('#exampleButton').addEventListener('click', loadExample);
$<HTMLButtonElement>('#clearButton').addEventListener('click', clearSingle);
$<HTMLButtonElement>('#copyInputButton').addEventListener('click', (event) => copyText(hexInput.value, event.currentTarget as HTMLButtonElement));
hexInput.addEventListener('input', updateByteCounter);
hexInput.addEventListener('keydown', (event) => {
  if (event.ctrlKey && event.key === 'Enter') parseSingle();
});

dropZone.addEventListener('click', (event) => {
  if (event.target !== fileInput && event.target !== $<HTMLButtonElement>('#chooseFileButton')) fileInput.click();
});
$<HTMLButtonElement>('#chooseFileButton').addEventListener('click', () => fileInput.click());
dropZone.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') fileInput.click();
});
fileInput.addEventListener('change', () => {
  const file = fileInput.files?.[0];
  if (file) void loadLogFile(file);
});
for (const eventName of ['dragenter', 'dragover']) {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.add('dragging');
  });
}
for (const eventName of ['dragleave', 'drop']) {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.remove('dragging');
  });
}
dropZone.addEventListener('drop', (event) => {
  const file = event.dataTransfer?.files[0];
  if (file) void loadLogFile(file);
});
$<HTMLButtonElement>('#resetBatchButton').addEventListener('click', resetBatch);
for (const selector of ['#searchFilter', '#typeFilter', '#directionFilter', '#statusFilter']) {
  $<HTMLInputElement | HTMLSelectElement>(selector).addEventListener('input', () => {
    currentPage = 1;
    renderBatchTable();
  });
}
$<HTMLButtonElement>('#resetFiltersButton').addEventListener('click', () => {
  for (const selector of ['#searchFilter', '#typeFilter', '#directionFilter', '#statusFilter']) {
    $<HTMLInputElement | HTMLSelectElement>(selector).value = '';
  }
  currentPage = 1;
  renderBatchTable();
});
$<HTMLButtonElement>('#previousPage').addEventListener('click', () => {
  currentPage -= 1;
  renderBatchTable();
});
$<HTMLButtonElement>('#nextPage').addEventListener('click', () => {
  currentPage += 1;
  renderBatchTable();
});
$<HTMLButtonElement>('#closeDialogButton').addEventListener('click', () => detailDialog.close());
detailDialog.addEventListener('click', (event) => {
  if (event.target === detailDialog) detailDialog.close();
});

singleResult.replaceChildren(createEmptyDetails());
hexInput.value = sampleFrame;
updateByteCounter();
parseSingle();
