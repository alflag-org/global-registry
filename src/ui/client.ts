export const client = String.raw`
'use strict';
const main = document.getElementById('main');
let storedLang;
try {
  storedLang = localStorage.getItem('registry-lang');
} catch {
  // Browser storage can be unavailable; use the browser language instead.
}
const LANG =
  storedLang === 'en' || storedLang === 'ja'
    ? storedLang
    : (navigator.language || '').toLowerCase().startsWith('ja') ? 'ja' : 'en';
document.documentElement.lang = LANG;
const entityNames = {
  en: {
    locations: 'Locations',
    devices: 'Devices',
    'virtual-machines': 'Virtual Machines',
    interfaces: 'Interfaces',
    vlans: 'VLANs',
    prefixes: 'Prefixes',
    'ip-addresses': 'IP Addresses',
    'audit-log': 'Audit Log',
  },
  ja: {
    locations: 'ロケーション',
    devices: 'デバイス',
    'virtual-machines': '仮想マシン',
    interfaces: 'インターフェース',
    vlans: 'VLAN',
    prefixes: 'プレフィックス',
    'ip-addresses': 'IPアドレス',
    'audit-log': '監査ログ',
  },
};
const singular = {
  en: {
    locations: 'Location',
    devices: 'Device',
    'virtual-machines': 'Virtual Machine',
    interfaces: 'Interface',
    vlans: 'VLAN',
    prefixes: 'Prefix',
    'ip-addresses': 'IP Address',
  },
  ja: {
    locations: 'ロケーション',
    devices: 'デバイス',
    'virtual-machines': '仮想マシン',
    interfaces: 'インターフェース',
    vlans: 'VLAN',
    prefixes: 'プレフィックス',
    'ip-addresses': 'IPアドレス',
  },
};
const fieldNames = {
  en: {
    name: 'Name',
    slug: 'Slug',
    description: 'Description',
    role: 'Role',
    location_id: 'Location',
    host_device_id: 'Host device',
    device_id: 'Device',
    virtual_machine_id: 'Virtual machine',
    vlan_id: 'VLAN',
    prefix_id: 'Prefix',
    interface_id: 'Interface',
    address: 'Address',
    status: 'Status',
    dns_name: 'DNS name',
    mac_address: 'MAC address',
    vid: 'VLAN ID',
    cidr: 'CIDR',
    vcpu: 'vCPU',
    memory_mb: 'Memory (MB)',
    disk_mb: 'Disk (MB)',
    source: 'Source',
    source_scope: 'Source scope',
    source_id: 'Source ID',
    serial_number: 'Serial number',
    manufacturer: 'Manufacturer',
    model: 'Model',
    actor: 'Actor',
    action: 'Action',
    entity_type: 'Entity type',
    entity_id: 'Entity ID',
    entity: 'Entity',
    created_at: 'Created at',
    updated_at: 'Updated at',
    before_json: 'Before JSON',
    after_json: 'After JSON',
    q: 'Keyword',
    location: 'Location',
    host_device: 'Host device',
    vlan: 'VLAN',
    interfaces: 'Interfaces',
    ip_addresses: 'IP addresses',
    virtual_machines: 'Virtual machines',
    more_specific_prefixes: 'More specific prefixes',
  },
  ja: {
    name: '名前',
    slug: 'スラッグ',
    description: '説明',
    role: 'ロール',
    location_id: 'ロケーション',
    host_device_id: 'ホストデバイス',
    device_id: 'デバイス',
    virtual_machine_id: '仮想マシン',
    vlan_id: 'VLAN',
    prefix_id: 'プレフィックス',
    interface_id: 'インターフェース',
    address: 'アドレス',
    status: 'ステータス',
    dns_name: 'DNS名',
    mac_address: 'MACアドレス',
    vid: 'VLAN ID',
    cidr: 'CIDR',
    vcpu: 'vCPU',
    memory_mb: 'メモリ (MB)',
    disk_mb: 'ディスク (MB)',
    source: 'ソース',
    source_scope: 'ソーススコープ',
    source_id: 'ソースID',
    serial_number: 'シリアル番号',
    manufacturer: 'メーカー',
    model: 'モデル',
    actor: 'アクター',
    action: 'アクション',
    entity_type: 'エンティティ種別',
    entity_id: 'エンティティID',
    entity: 'エンティティ',
    created_at: '作成日時',
    updated_at: '更新日時',
    before_json: '変更前',
    after_json: '変更後',
    q: 'キーワード',
    location: 'ロケーション',
    host_device: 'ホストデバイス',
    vlan: 'VLAN',
    interfaces: 'インターフェース',
    ip_addresses: 'IPアドレス',
    virtual_machines: '仮想マシン',
    more_specific_prefixes: '下位プレフィックス',
  },
};
const valueLabels = {
  en: {
    assigned: 'assigned',
    reserved: 'reserved',
    create: 'create',
    update: 'update',
    delete: 'delete',
    allocate: 'allocate',
    release: 'release',
  },
  ja: {
    assigned: '割当済み',
    reserved: '予約済み',
    create: '作成',
    update: '更新',
    delete: '削除',
    allocate: '割り当て',
    release: '解放',
  },
};
const messages = {
  en: {
    loading: 'Loading inventory…',
    search: 'Search',
    searchPlaceholder: 'Search name, description…',
    records: (n) => n + ' records',
    previous: 'Previous',
    next: 'Next',
    relatedPage: (n) => 'Related records — page ' + n,
    noRecords: 'No records.',
    create: (s) => 'Create ' + s,
    createRecord: 'Create record',
    save: 'Save changes',
    cancel: 'Cancel',
    edit: 'Edit',
    del: 'Delete',
    release: 'Release IP address',
    allocate: 'Allocate IP address',
    addInterface: 'Add interface',
    registerIp: 'Register IP address',
    backTo: (n) => 'Back to ' + n,
    choose: 'Choose…',
    none: '— None —',
    confirmDelete:
      'Delete this record? Dependent allocations are retained; required relationships may prevent deletion.',
    requestFailed: 'Request failed.',
    notFound: 'Page not found.',
    unknown: 'Unknown',
    builds: 'Builds',
    homeTitle: 'Infrastructure inventory',
    language: 'Language',
    sectionInfrastructure: 'Infrastructure',
    sectionNetwork: 'Network',
    sectionActivity: 'Activity',
    apiDocs: 'API documentation',
  },
  ja: {
    loading: '読み込み中…',
    search: '検索',
    searchPlaceholder: '名前・説明などで検索',
    records: (n) => n + ' 件',
    previous: '前へ',
    next: '次へ',
    relatedPage: (n) => '関連レコード — ' + n + ' ページ目',
    noRecords: 'レコードがありません。',
    create: (s) => s + ' を作成',
    createRecord: '作成',
    save: '変更を保存',
    cancel: 'キャンセル',
    edit: '編集',
    del: '削除',
    release: 'IPアドレスを解放',
    allocate: 'IPアドレスを割り当て',
    addInterface: 'インターフェースを追加',
    registerIp: 'IPアドレスを登録',
    backTo: (n) => n + ' に戻る',
    choose: '選択してください',
    none: '— なし —',
    confirmDelete:
      'このレコードを削除しますか？依存する割り当ては保持されますが、必須の関連付けがある場合は削除できません。',
    requestFailed: 'リクエストに失敗しました。',
    notFound: 'ページが見つかりません。',
    unknown: '不明',
    builds: 'ビルド',
    homeTitle: 'ダッシュボード',
    language: '言語',
    sectionInfrastructure: 'インフラ',
    sectionNetwork: 'ネットワーク',
    sectionActivity: 'アクティビティ',
    apiDocs: 'API ドキュメント',
  },
};
const t = (key, ...args) => {
  const v = (messages[LANG] && messages[LANG][key]) ?? messages.en[key];
  return typeof v === 'function' ? v(...args) : v;
};
const names = entityNames[LANG] || entityNames.en;
const one = singular[LANG] || singular.en;
const title = (k) =>
  (fieldNames[LANG] && fieldNames[LANG][k]) ??
  fieldNames.en[k] ??
  k.replace(/_/g, ' ').replace(/^./, (x) => x.toUpperCase());
const valueLabel = (v) => (valueLabels[LANG] && valueLabels[LANG][v]) ?? v;
for (const e of document.querySelectorAll('[data-i18n]')) {
  const v = names[e.dataset.i18n] ?? t(e.dataset.i18n);
  if (v) e.textContent = v;
}
const langSelect = document.getElementById('lang');
langSelect.value = LANG;
document.documentElement.removeAttribute('data-i18n-pending');
langSelect.addEventListener('change', () => {
  localStorage.setItem('registry-lang', langSelect.value);
  location.reload();
});
const refs = {
  location_id: 'locations',
  host_device_id: 'devices',
  device_id: 'devices',
  virtual_machine_id: 'virtual-machines',
  vlan_id: 'vlans',
  prefix_id: 'prefixes',
  interface_id: 'interfaces',
};
// Filter parameters that become dropdowns instead of free-text inputs.
const filterChoices = {
  entity_type: ['builds', 'devices', 'interfaces', 'ip_addresses', 'locations', 'prefixes', 'virtual_machines', 'vlans'],
  action: ['allocate', 'create', 'delete', 'release', 'update'],
};
// Editor fields that offer suggestions from existing records while staying free-text.
const sourceKeys = ['source', 'source_scope', 'source_id'];
let spec;
const el = (tag, text, attrs = {}) => {
  const e = document.createElement(tag);
  if (text !== undefined) e.textContent = text;
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  return e;
};
const link = (text, href, cls) => el('a', text, { href, ...(cls ? { class: cls } : {}) });
const errorBox = (error) => {
  let box = document.getElementById('error');
  if (!box) {
    box = el('p', '', { class: 'error', role: 'alert', id: 'error' });
    main.prepend(box);
  }
  box.textContent = error.message || String(error);
};
async function request(path, options = {}) {
  const headers = {
    Accept: 'application/json',
    ...(options.body ? { 'Content-Type': 'application/json' } : {}),
    ...options.headers,
  };
  const response = await fetch(path, { ...options, headers, credentials: 'same-origin' });
  if (!response.ok) {
    const data = await response.json().catch(() => ({ message: t('requestFailed') }));
    throw new Error(data.message);
  }
  return response.status === 204 ? null : response.json();
}
function resolve(schema) {
  return schema && schema.$ref
    ? resolve(
        schema.$ref
          .split('/')
          .slice(1)
          .reduce((v, k) => v[k], spec),
      )
    : schema;
}
function primitive(schema) {
  schema = resolve(schema);
  if (schema.anyOf) return primitive(schema.anyOf.find((x) => x.type !== 'null'));
  return {
    ...schema,
    type: Array.isArray(schema.type) ? schema.type.find((type) => type !== 'null') : schema.type,
  };
}
function display(row) {
  if (row.entity_type) {
    // Use the recorded name even after a rename, release or deletion.
    try {
      row = JSON.parse(row.after_json ?? row.before_json) ?? {};
    } catch {
      return t('unknown');
    }
  }
  if (row.cidr && row.name) return row.name + ' (' + row.cidr + ')';
  if (row.vid) return row.name + ' (' + row.vid + ')';
  return row.name || row.cidr || row.address || row.slug || t('unknown');
}
const labels = new Map();
const referencePath = (path, id) => '/' + path + '/' + id;
async function optionsFor(path, ids) {
  const rows = [];
  for (;;) {
    const params = new URLSearchParams({ limit: 200, offset: rows.length });
    if (ids) params.set('ids', ids.join(','));
    const page = await request('/api/v1/' + path + '?' + params);
    rows.push(...page.items);
    const more = page.has_more ?? rows.length < page.total;
    if (!more || !page.items.length) return rows;
  }
}
async function loadReferences(path, ids) {
  const rows = await optionsFor('references/' + path, ids);
  const counts = new Map();
  for (const { label } of rows) counts.set(label, (counts.get(label) || 0) + 1);
  return rows.map(({ id, label, context }) => {
    const text = counts.get(label) > 1 && context ? label + ' · ' + context : label;
    labels.set(referencePath(path, id), text);
    return { id, text };
  });
}
async function detailReferences(path, row, related) {
  // Reuse embedded records and batch the remaining IDs across all visible tables.
  for (const [target, item] of [
    [path, row],
    ['locations', row.location],
    ['devices', row.host_device],
    ['vlans', row.vlan],
  ])
    if (item) labels.set(referencePath(target, item.id), display(item));
  for (const nic of row.interfaces || [])
    labels.set(referencePath('interfaces', nic.id), row.name + ' / ' + nic.name);
  const missing = new Map();
  for (const item of [row, ...related]) {
    for (const [key, target] of Object.entries(refs)) {
      const id = item[key];
      if (!id || labels.has(referencePath(target, id))) continue;
      if (!missing.has(target)) missing.set(target, new Set());
      missing.get(target).add(id);
    }
  }
  await Promise.all(
    Array.from(missing, ([target, ids]) => loadReferences(target, [...ids]).catch(errorBox)),
  );
}
function valueNode(key, row) {
  const value = row[key];
  if (key === 'entity_id') return el('span', display(row));
  if (key === 'entity_type') return el('span', choiceLabel(key, value));
  if (value == null) return el('span', '—', { class: 'muted' });
  if (refs[key]) {
    const href = referencePath(refs[key], value);
    return link(labels.get(href) || t('unknown'), href);
  }
  if (key === 'action' || key === 'status') return el('span', valueLabel(value));
  if (key.endsWith('_json')) {
    const details = el('details');
    details.append(el('summary', 'JSON'));
    try {
      details.append(el('pre', JSON.stringify(JSON.parse(value), null, 2)));
    } catch {
      details.append(el('pre', value));
    }
    return details;
  }
  return el('span', String(value));
}
const columnTitle = (key) => title(key === 'entity_id' ? 'entity' : key);
function table(path, rows) {
  if (!rows.length) return el('p', t('noRecords'), { class: 'muted' });
  const preferred = {
    locations: ['name', 'slug', 'description'],
    devices: ['name', 'role', 'location_id', 'source'],
    'virtual-machines': ['name', 'host_device_id', 'vcpu', 'memory_mb', 'source'],
    interfaces: ['name', 'device_id', 'virtual_machine_id', 'mac_address'],
    vlans: ['vid', 'name', 'location_id'],
    prefixes: ['cidr', 'name', 'location_id', 'vlan_id'],
    'ip-addresses': ['address', 'status', 'prefix_id', 'interface_id', 'dns_name'],
    'audit-log': ['created_at', 'actor', 'action', 'entity_type', 'entity_id'],
  };
  const columns = preferred[path];
  const t2 = el('table');
  const head = el('tr');
  for (const col of columns) head.append(el('th', columnTitle(col)));
  t2.append(el('thead'));
  t2.firstChild.append(head);
  const body = el('tbody');
  for (const row of rows) {
    const tr = el('tr');
    columns.forEach((col, index) => {
      const td = el('td');
      td.append(
        index === 0
          ? link(String(row[col] ?? '—'), '/' + path + '/' + row.id)
          : valueNode(col, row),
      );
      tr.append(td);
    });
    body.append(tr);
  }
  t2.append(body);
  const wrapper = el('div', undefined, { class: 'table-wrap' });
  wrapper.append(t2);
  return wrapper;
}
let sourceRows;
async function sourceSuggestions(key) {
  if (!sourceRows) {
    sourceRows = [];
    for (const path of ['devices', 'virtual-machines']) sourceRows.push(...(await optionsFor(path)));
  }
  return [...new Set(sourceRows.map((row) => row[key]).filter(Boolean))].sort();
}
function choiceLabel(key, value) {
  if (key === 'entity_type' && value === 'builds') return t('builds');
  if (key === 'entity_type') return names[value.replace(/_/g, '-')] || value;
  return valueLabel(value);
}
async function field(key, schema, value, required) {
  const base = primitive(schema);
  let input;
  if (refs[key]) {
    input = el('select');
    if (!required) input.append(el('option', t('none'), { value: '' }));
    else input.append(el('option', t('choose'), { value: '' }));
    for (const { id, text } of await loadReferences(refs[key]))
      input.append(el('option', text, { value: id }));
  } else if (base.enum || filterChoices[key]) {
    input = el('select');
    if (!required) input.append(el('option', t('none'), { value: '' }));
    for (const v of base.enum || filterChoices[key])
      input.append(el('option', choiceLabel(key, v), { value: v }));
  } else if (key === 'description') input = el('textarea');
  else if (sourceKeys.includes(key)) {
    input = el('input', undefined, { type: 'text', list: 'dl-' + key });
    const dl = el('datalist', undefined, { id: 'dl-' + key });
    for (const v of await sourceSuggestions(key)) dl.append(el('option', undefined, { value: v }));
    const label2 = el('label', title(key) + (required ? ' *' : ''));
    input.name = key;
    input.required = required;
    if (base.maxLength) input.maxLength = base.maxLength;
    if (value != null) input.value = value;
    label2.append(input, dl);
    return { label: label2, input, base };
  } else {
    input = el('input', undefined, {
      type: base.type === 'integer' || base.type === 'number' ? 'number' : 'text',
    });
  }
  input.name = key;
  input.required = required;
  if (key === 'q') input.placeholder = t('searchPlaceholder');
  if (base.minimum !== undefined) input.min = base.minimum;
  if (base.maximum !== undefined) input.max = base.maximum;
  if (base.maxLength) input.maxLength = base.maxLength;
  if (base.type === 'integer') {
    input.step = '1';
    if (base.exclusiveMinimum !== undefined) input.min = base.exclusiveMinimum + 1;
  }
  if (value != null) input.value = value;
  const label = el('label', title(key) + (required ? ' *' : ''));
  label.append(input);
  return { label, input, base };
}
async function editor(path, existing, allocation = false) {
  const endpoint = '/api/v1/' + path + (allocation ? '/{id}/allocate' : '');
  const schema = resolve(spec.paths[endpoint].post.requestBody.content['application/json'].schema);
  const form = el('form', undefined, { class: 'editor' });
  const inputs = [];
  const preset = Object.fromEntries(new URLSearchParams(location.search));
  for (const [key, definition] of Object.entries(schema.properties)) {
    const f = await field(
      key,
      definition,
      existing ? existing[key] : preset[key],
      (schema.required || []).includes(key),
    );
    form.append(f.label);
    inputs.push({ key, ...f });
  }
  const buttons = el('div', undefined, { class: 'actions' });
  const submit = el(
    'button',
    allocation ? t('allocate') : existing ? t('save') : t('createRecord'),
    { type: 'submit' },
  );
  buttons.append(
    submit,
    link(t('cancel'), '/' + path + (existing ? '/' + existing.id : ''), 'button secondary'),
  );
  form.append(buttons);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    submit.disabled = true;
    try {
      const body = {};
      for (const f of inputs) {
        const value = f.input.value;
        body[f.key] =
          value === ''
            ? null
            : f.base.type === 'integer' || f.base.type === 'number'
              ? Number(value)
              : value;
      }
      const url =
        '/api/v1/' +
        path +
        (allocation ? '/' + existing.id + '/allocate' : existing ? '/' + existing.id : '');
      const row = await request(url, {
        method: allocation || !existing ? 'POST' : 'PATCH',
        body: JSON.stringify(body),
      });
      location.href = '/' + (allocation ? 'ip-addresses' : path) + '/' + row.id;
    } catch (error) {
      errorBox(error);
      submit.disabled = false;
    }
  });
  main.append(form);
}
async function listPage(path) {
  const params = new URLSearchParams(location.search);
  const filters = el('form', undefined, { class: 'filters' });
  const route = spec.paths['/api/v1/' + path].get;
  for (const parameter of route.parameters || []) {
    if (parameter.in !== 'query' || ['limit', 'offset'].includes(parameter.name)) continue;
    const f = await field(parameter.name, parameter.schema, params.get(parameter.name), false);
    filters.append(f.label);
  }
  filters.append(el('button', t('search'), { type: 'submit' }));
  filters.addEventListener('submit', (event) => {
    event.preventDefault();
    const next = new URLSearchParams();
    for (const [k, v] of new FormData(filters)) if (v) next.set(k, v);
    location.search = next.toString();
  });
  const toolbar = el('div', undefined, { class: 'toolbar' });
  toolbar.append(filters);
  if (path !== 'audit-log')
    toolbar.append(link(t('create', one[path]), '/' + path + '/new', 'button'));
  main.append(toolbar);
  const result = await request('/api/v1/' + path + '?' + params.toString());
  main.append(el('p', t('records', result.total), { class: 'muted' }), table(path, result.items));
  const offset = Number(params.get('offset') || 0),
    limit = Number(params.get('limit') || 50);
  const pager = el('div', undefined, { class: 'actions' });
  if (offset > 0) {
    const prev = new URLSearchParams(params);
    prev.set('offset', Math.max(0, offset - limit));
    pager.append(link(t('previous'), '?' + prev.toString(), 'button secondary'));
  }
  if (offset + result.items.length < result.total) {
    const next = new URLSearchParams(params);
    next.set('offset', offset + limit);
    pager.append(link(t('next'), '?' + next.toString(), 'button secondary'));
  }
  main.append(pager);
}
async function detailPage(path, id) {
  const params = new URLSearchParams(location.search);
  const query = new URLSearchParams();
  for (const key of ['related_limit', 'related_offset'])
    if (params.has(key)) query.set(key, params.get(key));
  const row = await request('/api/v1/' + path + '/' + id + '?' + query.toString());
  main.querySelector('h1').textContent = display(row);
  if (new URLSearchParams(location.search).has('edit') && path !== 'audit-log')
    return editor(path, row);
  if (new URLSearchParams(location.search).has('allocate') && path === 'prefixes')
    return editor(path, row, true);
  const actions = el('div', undefined, { class: 'actions' });
  actions.append(link(t('backTo', names[path]), '/' + path, 'button secondary'));
  if (path !== 'audit-log') {
    actions.append(link(t('edit'), '?edit', 'button'));
    const remove = el('button', path === 'ip-addresses' ? t('release') : t('del'), {
      class: 'danger',
      type: 'button',
    });
    remove.addEventListener('click', async () => {
      if (!confirm(t('confirmDelete'))) return;
      remove.disabled = true;
      try {
        await request('/api/v1/' + path + '/' + id, { method: 'DELETE' });
        location.href = '/' + path;
      } catch (error) {
        errorBox(error);
        remove.disabled = false;
      }
    });
    actions.append(remove);
  }
  if (path === 'prefixes') actions.append(link(t('allocate'), '?allocate', 'button'));
  if (path === 'devices' || path === 'virtual-machines')
    actions.append(
      link(
        t('addInterface'),
        '/interfaces/new?' + (path === 'devices' ? 'device_id' : 'virtual_machine_id') + '=' + id,
        'button',
      ),
    );
  if (path === 'interfaces')
    actions.append(link(t('registerIp'), '/ip-addresses/new?interface_id=' + id, 'button'));
  main.append(actions);
  const related = [
    ['interfaces', 'interfaces'],
    ['ip_addresses', 'ip-addresses'],
    ['virtual_machines', 'virtual-machines'],
    ['more_specific_prefixes', 'prefixes'],
  ].filter(([key]) => row[key]);
  await detailReferences(path, row, related.flatMap(([key]) => row[key]));
  const fields = path === 'virtual-machines' ? { ...row, location_id: row.location?.id } : row;
  const dl = el('dl');
  for (const [key, value] of Object.entries(fields)) {
    if (['id', 'location', 'host_device', 'vlan'].includes(key)) continue;
    if (value !== null && typeof value === 'object') continue;
    dl.append(el('dt', columnTitle(key)), el('dd'));
    dl.lastChild.append(valueNode(key, fields));
  }
  main.append(dl);
  for (const [key, target] of related)
    main.append(el('h2', title(key)), table(target, row[key]));
  if (row.related_page) {
    const { limit, offset, has_more } = row.related_page;
    main.append(el('p', t('relatedPage', Math.floor(offset / limit) + 1), { class: 'muted' }));
    const pager = el('div', undefined, { class: 'actions' });
    for (const [label, target] of [
      ...(offset > 0 ? [['previous', Math.max(0, offset - limit)]] : []),
      ...(Object.values(has_more).some(Boolean) && offset + limit <= 1000000 ? [['next', offset + limit]] : []),
    ]) {
      const next = new URLSearchParams(query);
      next.set('related_offset', target);
      pager.append(link(t(label), '?' + next.toString(), 'button secondary'));
    }
    main.append(pager);
  }
}
async function render() {
  if (!spec) spec = await request('/openapi.json');
  main.replaceChildren();
  const [path, id] = location.pathname.split('/').filter(Boolean);
  for (const a of document.querySelectorAll('nav a'))
    if (a.getAttribute('href') === '/' + path) a.setAttribute('aria-current', 'page');
  if (!path) {
    main.append(el('h1', t('homeTitle')));
    const cards = el('div', undefined, { class: 'cards' });
    main.append(cards);
    for (const p of ['locations', 'devices', 'virtual-machines', 'prefixes', 'ip-addresses']) {
      const result = await request('/api/v1/' + p + '?limit=1');
      const card = el('div', undefined, { class: 'card' });
      card.append(link(names[p], '/' + p), el('strong', String(result.total)));
      cards.append(card);
    }
    return;
  }
  if (!names[path]) throw new Error(t('notFound'));
  main.append(el('h1', names[path]));
  if (id === 'new' && path !== 'audit-log') await editor(path);
  else if (id) await detailPage(path, id);
  else await listPage(path);
}
render().catch(errorBox);
`;
