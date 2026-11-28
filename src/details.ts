import type { FieldNode, ParseResult } from './protocol/types';

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function valueText(node: FieldNode): string {
  if (node.display !== undefined) return node.display;
  if (node.value === undefined) return node.children ? `${node.children.length} 项` : '—';
  if (valueIsObject(node.value)) return JSON.stringify(node.value);
  return String(node.value);
}

function valueIsObject(value: unknown): value is object {
  return typeof value === 'object' && value !== null;
}

function fieldItem(node: FieldNode): HTMLLIElement {
  const item = element('li', 'field-item');
  const row = element('div', 'field-row');
  row.append(element('span', 'field-name', node.name));
  const value = element('span', 'field-value', valueText(node));
  if (node.unit) value.append(element('span', 'field-unit', ` ${node.unit}`));
  row.append(value);
  item.append(row);
  const metadata = [
    node.offset !== undefined ? `偏移 ${node.offset}` : '',
    node.length !== undefined ? `${node.length} 字节` : '',
    node.raw ? `HEX ${node.raw}` : '',
  ].filter(Boolean).join(' · ');
  if (metadata) item.append(element('div', 'field-meta', metadata));
  if (node.children?.length) {
    const children = element('ul', 'field-list field-children');
    for (const child of node.children) children.append(fieldItem(child));
    item.append(children);
  }
  return item;
}

function fieldSection(title: string, fields: FieldNode[], emptyText: string): HTMLElement {
  const section = element('section', 'detail-section');
  const heading = element('div', 'section-heading');
  heading.append(element('h3', undefined, title), element('span', 'section-count', `${fields.length} 项`));
  section.append(heading);
  if (fields.length) {
    const list = element('ul', 'field-list');
    for (const node of fields) list.append(fieldItem(node));
    section.append(list);
  } else {
    section.append(element('p', 'muted empty-fields', emptyText));
  }
  return section;
}

function codeBlock(title: string, content: string): HTMLElement {
  const details = element('details', 'code-details');
  const summary = element('summary');
  summary.append(element('span', undefined, title));
  const copy = element('button', 'text-button', '复制');
  copy.type = 'button';
  copy.addEventListener('click', async (event) => {
    event.preventDefault();
    event.stopPropagation();
    try {
      await navigator.clipboard.writeText(content);
      copy.textContent = '已复制';
      window.setTimeout(() => { copy.textContent = '复制'; }, 1200);
    } catch {
      copy.textContent = '复制失败';
    }
  });
  summary.append(copy);
  details.append(summary, element('pre', 'code-block', content || '—'));
  return details;
}

export function createEmptyDetails(message = '解析结果将在这里显示'): HTMLElement {
  const empty = element('div', 'details-empty');
  empty.innerHTML = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M10 7h20l8 8v26H10z"/><path d="M30 7v9h8M17 24h14M17 31h14"/></svg>';
  empty.append(element('p', undefined, message), element('span', undefined, '支持标准消息、位置附加项与自定义透传'));
  return empty;
}

export function createDetails(result: ParseResult): HTMLElement {
  const root = element('div', 'parse-details');
  const hero = element('div', `result-hero ${result.ok ? 'is-success' : 'is-error'}`);
  const titleRow = element('div', 'result-title-row');
  const title = element('div');
  title.append(
    element('span', 'result-message-id', result.header?.messageId ?? 'FRAME'),
    element('h2', undefined, result.header?.messageName ?? '报文解析失败'),
  );
  titleRow.append(title, element('span', `status-pill ${result.ok ? 'success' : 'error'}`, result.ok ? '解析成功' : '解析异常'));
  hero.append(titleRow);
  if (result.summary) hero.append(element('p', 'result-summary', result.summary));
  if (result.header) {
    const chips = element('div', 'meta-chips');
    const entries = [
      result.header.direction,
      `JT/T 808 ${result.header.protocolVersion}`,
      `终端 ${result.header.phone}`,
      `流水号 ${result.header.serialNumber}`,
      `消息体 ${result.header.actualBodyLength}/${result.header.bodyLength} 字节`,
      result.header.encryptionName,
    ];
    if (result.header.isSubpackage) entries.push(`分包 ${result.header.packageIndex}/${result.header.totalPackages}`);
    for (const entry of entries) chips.append(element('span', 'meta-chip', entry));
    hero.append(chips);
  }
  root.append(hero);

  if (result.errors.length || result.warnings.length) {
    const issues = element('div', 'issue-list');
    for (const message of result.errors) issues.append(element('div', 'issue error', `错误 · ${message}`));
    for (const message of result.warnings) issues.append(element('div', 'issue warning', `提示 · ${message}`));
    root.append(issues);
  }

  if (result.fields.length) root.append(fieldSection('消息头', result.fields, '未解析到消息头'));
  root.append(fieldSection('消息体字段', result.bodyFields, result.header ? '消息体为空或未定义业务字段' : '尚未解析消息体'));

  const rawSection = element('section', 'detail-section raw-section');
  const heading = element('div', 'section-heading');
  heading.append(element('h3', undefined, '原始数据'));
  rawSection.append(heading);
  rawSection.append(codeBlock('原始报文', result.rawHex));
  if (result.unescapedHex) rawSection.append(codeBlock('反转义报文（含校验码）', result.unescapedHex));
  if (result.bodyHex !== undefined) rawSection.append(codeBlock('消息体 HEX', result.bodyHex));
  rawSection.append(codeBlock('结构化 JSON', JSON.stringify(result, null, 2)));
  root.append(rawSection);
  return root;
}
