let schemaDocs = {};
let queryPresets = {};
let quickCommands = [];
let commandsModalItems = [];
let allAchievements = [];
let queryEditor = null;
let totalPackets = 0;

const INTROSPECTION_QUERY = `query IntrospectionQuery {
  __schema {
    queryType { name }
    types {
      kind
      name
      description
      fields(includeDeprecated: true) {
        name
        description
        args {
          name
          description
          type {
            kind
            name
            ofType { kind name ofType { kind name ofType { kind name ofType { kind name } } } }
          }
        }
        type {
          kind
          name
          ofType { kind name ofType { kind name ofType { kind name ofType { kind name ofType { kind name } } } } }
        }
      }
    }
  }
}`;

const SAMPLE_ID_BY_TYPE = {
  Achievement: 'achievements-traveler',
  Quest: 'shooting-cans',
  Item: 'sample',
  Trader: 'prapor',
  HideoutStation: 'workbench',
};

const FALLBACK_SCHEMA_DOCS = {
  Query: {
    description: 'The root query fields.',
    fields: [
      { name: 'achievements', args: [], type: '[Achievement!]!', typeName: 'Achievement', desc: 'Get all achievements.' },
      { name: 'achievement', args: [{ name: 'id', type: 'String!', required: true, typeName: 'String' }], type: 'Achievement', typeName: 'Achievement', desc: 'Get a single achievement by its id.' },
      { name: 'achievementsByRarity', args: [{ name: 'rarity', type: 'String!', required: true, typeName: 'String' }], type: '[Achievement!]!', typeName: 'Achievement', desc: 'Get achievements filtered by rarity.' },
      { name: 'achievementsMeta', args: [], type: 'AchievementsMeta', typeName: 'AchievementsMeta', desc: 'Get achievements metadata (wikilinks, etc.).' },
    ],
  },
  Achievement: {
    description: 'An achievement that can be unlocked by performing specific actions.',
    fields: [
      { name: 'id', args: [], type: 'String!', typeName: null, desc: 'Unique identifier for this achievement.' },
      { name: 'name', args: [], type: 'String!', typeName: null, desc: 'Display name of the achievement.' },
      { name: 'description', args: [], type: 'String', typeName: null, desc: 'Description of how to unlock the achievement.' },
      { name: 'rarity', args: [], type: 'String', typeName: null, desc: 'Rarity tier (e.g. Common, Rare, Legendary).' },
      { name: 'normalizedRarity', args: [], type: 'String', typeName: null, desc: 'Lowercase normalized rarity value.' },
      { name: 'hidden', args: [], type: 'Boolean', typeName: null, desc: 'Whether the achievement is hidden until unlocked.' },
      { name: 'imageLink', args: [], type: 'String', typeName: null, desc: 'URL to the achievement icon.' },
      { name: 'gameId', args: [], type: 'String', typeName: null, desc: 'Raw internal game database hash.' },
      { name: 'category', args: [], type: 'String', typeName: null, desc: 'Category the achievement belongs to (e.g. raid, kill).' },
      { name: 'PvPOnly', args: [], type: 'Boolean', typeName: null, desc: 'Whether this achievement requires PvP mode.' },
    ],
  },
  AchievementsMeta: {
    description: 'Metadata for achievements including wiki links.',
    fields: [
      { name: 'wikilink', args: [], type: 'String', typeName: null, desc: 'Link to the Tarkov wiki achievements page.' },
      { name: 'antifandomLink', args: [], type: 'String', typeName: null, desc: 'Link to the antifandom wiki achievements page.' },
    ],
  },
};

window.addEventListener('DOMContentLoaded', async () => {
  initEditor();
  initTheme();

  await loadSchemaFromServer();
  buildSchemaNav();
  buildQueryPresets();
  buildQuickCommands();
  buildPresetsBar();
  buildExplorer();
  buildCommandsModal();

  const defaultQuery = queryPresets.achievements || Object.values(queryPresets)[0] || `query {
  achievements {
    id
    name
  }
}`;
  queryEditor.setValue(defaultQuery);
  showSchemaType('Query');
  checkStatus();

  await fetchAllAchievementsFromServer();
});

// ---------------------
// Schema loading (live introspection, falls back to static docs)
// ---------------------
async function loadSchemaFromServer() {
  try {
    const res = await fetch('/graphql', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({ query: INTROSPECTION_QUERY }),
    });
    const result = await res.json();
    if (!res.ok || result.errors) {
      throw new Error(result.errors ? result.errors.map((e) => e.message).join('; ') : `HTTP ${res.status}`);
    }
    buildSchemaDocs(result.data.__schema);
    return;
  } catch (err) {
    console.error('Failed to load GraphQL schema from server, using fallback docs:', err);
    schemaDocs = FALLBACK_SCHEMA_DOCS;
  }
}

function namedType(t) {
  if (!t) return null;
  if (t.kind === 'NON_NULL' || t.kind === 'LIST') return namedType(t.ofType);
  return t;
}

function printType(t) {
  if (!t) return null;
  if (t.kind === 'NON_NULL' || t.kind === 'LIST') {
    const inner = printType(t.ofType);
    if (inner === null) return null;
    return t.kind === 'LIST' ? `[${inner}]` : `${inner}!`;
  }
  return t.name;
}

function buildSchemaDocs(schema) {
  const next = {};
  for (const t of schema.types) {
    if (t.kind !== 'OBJECT') continue;
    next[t.name] = {
      description: t.description || '',
      fields: (t.fields || []).map((f) => ({
        name: f.name,
        desc: f.description || '',
        type: printType(f.type) || 'String',
        typeName: (namedType(f.type) || {}).name || null,
        args: (f.args || []).map((a) => ({
          name: a.name,
          type: printType(a.type) || 'String',
          required: !!(a.type && a.type.kind === 'NON_NULL'),
          typeName: (namedType(a.type) || { name: 'String' }).name,
        })),
      })),
    };
  }
  schemaDocs = next;
}

// ---------------------
// Schema docs -> UI builders
// ---------------------
function buildSchemaNav() {
  const list = document.getElementById('schema-nav-list');
  const names = Object.keys(schemaDocs)
    .filter((n) => !n.startsWith('__'))
    .sort((a, b) => {
      if (a === 'Query') return -1;
      if (b === 'Query') return 1;
      return a.localeCompare(b);
    });
  list.innerHTML = names.map((n) => `
    <div class="schema-nav-item" onclick="showSchemaType('${n}')">${n}
      <span class="schema-nav-badge">${n === 'Query' ? 'Query' : 'Type'}</span>
    </div>`).join('');
}

function buildQueryPresets() {
  queryPresets = {};
  const rootFields = schemaDocs.Query ? schemaDocs.Query.fields : [];
  for (const f of rootFields) {
    const key = f.name.split('(')[0];
    queryPresets[key] = presetForField(f);
  }
}

function buildQuickCommands() {
  quickCommands = [];
  const rootFields = schemaDocs.Query ? schemaDocs.Query.fields : [];
  for (const f of rootFields) {
    const key = f.name.split('(')[0];
    if (!queryPresets[key]) continue;
    quickCommands.push({
      title: `Fetch ${key}`,
      desc: f.desc || `${f.name} root query.`,
      query: queryPresets[key],
    });
  }
}

function buildPresetsBar() {
  const bar = document.getElementById('presets-bar');
  const buttons = Object.keys(queryPresets).map((key) =>
    `<button class="btn-tarkov" onclick="loadQueryPreset('${key}')">${key}</button>`).join('');
  bar.innerHTML = `<span class="presets-label">Presets:</span>${buttons}`;
}

// ---------------------
// Preset query generation
// ---------------------
function sampleArgValue(a, ownerType) {
  if (a.name === 'id' && SAMPLE_ID_BY_TYPE[ownerType]) return `"${SAMPLE_ID_BY_TYPE[ownerType]}"`;
  if (a.name === 'name') return '"customs"';
  if (a.name === 'gameId') return '"sample"';
  if (a.name === 'rarity') return '"legendary"';
  if (a.name === 'search') return '"gas"';
  if (a.name === 'map') return '"customs"';
  if (a.name === 'trader') return '"prapor"';
  const t = (a.typeName || '').toLowerCase();
  if (t === 'int' || t === 'float') return '0';
  if (t === 'boolean') return 'true';
  return 'null';
}

function sampleSelection(typeName, depth) {
  const doc = schemaDocs[typeName];
  if (!doc || !doc.fields) return 'id';
  const lines = [];
  for (const f of doc.fields) {
    const fieldName = f.name.split('(')[0];
    const isObject = !!schemaDocs[f.typeName];
    if (!isObject) {
      lines.push(fieldName);
    } else if (depth > 0) {
      const child = sampleSelection(f.typeName, depth - 1);
      if (child) lines.push(`${fieldName} {\n    ${child}\n  }`);
    }
    if (lines.length >= 6) break;
  }
  return lines.join('\n    ');
}

function presetForField(f) {
  const fieldName = f.name.split('(')[0];
  const requiredArgs = (f.args || []).filter((a) => a.required);
  const argsStr = requiredArgs.length
    ? `(${requiredArgs.map((a) => `${a.name}: ${sampleArgValue(a, f.typeName)}`).join(', ')})`
    : '';
  const sel = sampleSelection(f.typeName, 2);
  const opName = fieldName.charAt(0).toUpperCase() + fieldName.slice(1);
  return `query Fetch${opName} {\n  ${fieldName}${argsStr} {\n    ${sel}\n  }\n}`;
}

// ---------------------
// Explorer
// ---------------------
function findRootField(opName) {
  if (!schemaDocs.Query) return null;
  return schemaDocs.Query.fields.find((f) => f.name.split('(')[0] === opName) || null;
}

function buildExplorer() {
  const select = document.getElementById('explorer-operation');
  const rootFields = schemaDocs.Query ? schemaDocs.Query.fields : [];
  select.innerHTML = rootFields.map((f) => {
    const fieldName = f.name.split('(')[0];
    const argsStr = f.args && f.args.length ? `(${f.args.map((a) => a.name).join(', ')})` : '';
    return `<option value="${fieldName}">${fieldName}${argsStr} — ${f.type}</option>`;
  }).join('');
  onExplorerOperationChange();
}

function onExplorerOperationChange() {
  const opName = document.getElementById('explorer-operation').value;
  const field = findRootField(opName);
  const idInput = document.getElementById('explorer-id-input');
  const idArg = field ? field.args.find((a) => a.required && a.typeName === 'String') : null;
  idInput.classList.toggle('d-none', !idArg);
  if (idArg) {
    idInput.value = sampleArgValue(idArg, field.typeName).replace(/"/g, '');
    idInput.placeholder = `${idArg.name} value`;
  }
  buildExplorerTree(field ? field.typeName : null);
}

function buildExplorerTree(rootTypeName) {
  const treeEl = document.getElementById('explorer-tree');
  if (!rootTypeName || !schemaDocs[rootTypeName]) {
    treeEl.innerHTML = '<div style="padding:10px;font-size:12px;color:var(--text-muted);">No selectable fields for this operation.</div>';
    return;
  }
  treeEl.innerHTML = buildExplorerFieldsHTML(rootTypeName, '', 0);
}

function buildExplorerFieldsHTML(typeName, pathPrefix, depth) {
  const doc = schemaDocs[typeName];
  if (!doc || !doc.fields || depth > 4) return '';

  return doc.fields.map((f) => {
    const fieldName = f.name.split('(')[0];
    const childType = f.typeName;
    const isObject = !!schemaDocs[childType];
    const path = pathPrefix ? `${pathPrefix}.${fieldName}` : fieldName;

    if (isObject) {
      return `
        <details class="explorer-node">
          <summary>
            <label onclick="event.stopPropagation()">
              <input type="checkbox" data-path="${path}" onclick="onExplorerCheck(event)">
              <span class="explorer-field-name">${fieldName}</span>
              <span class="explorer-field-type">${childType}</span>
            </label>
          </summary>
          <div class="explorer-children">
            ${buildExplorerFieldsHTML(childType, path, depth + 1)}
          </div>
        </details>`;
    }

    return `
      <div class="explorer-leaf">
        <label>
          <input type="checkbox" data-path="${path}" onclick="onExplorerCheck(event)">
          <span class="explorer-field-name">${fieldName}</span>
          <span class="explorer-field-type">${f.type}</span>
        </label>
      </div>`;
  }).join('');
}

function onExplorerCheck(e) {
  const cb = e.target;
  let parentNode = cb.closest('.explorer-children');
  while (parentNode) {
    const parentDetails = parentNode.closest('.explorer-node');
    if (!parentDetails) break;
    const parentCheckbox = parentDetails.querySelector(':scope > summary input[type="checkbox"]');
    if (cb.checked && parentCheckbox) parentCheckbox.checked = true;
    parentNode = parentDetails.parentElement.closest('.explorer-children');
  }
}

function clearExplorerSelection() {
  document.querySelectorAll('#explorer-tree input[type="checkbox"]').forEach((cb) => cb.checked = false);
}

function buildSelectionSetFromPaths(paths) {
  const tree = {};
  paths.forEach((p) => {
    const parts = p.split('.');
    let node = tree;
    parts.forEach((part) => {
      node[part] = node[part] || {};
      node = node[part];
    });
  });

  function stringify(node, indent) {
    const pad = '  '.repeat(indent);
    return Object.keys(node).map((key) => {
      const children = node[key];
      if (Object.keys(children).length === 0) {
        return `${pad}${key}`;
      }
      return `${pad}${key} {\n${stringify(children, indent + 1)}\n${pad}}`;
    }).join('\n');
  }

  return stringify(tree, 2);
}

function generateExplorerQuery() {
  const checked = Array.from(document.querySelectorAll('#explorer-tree input[type="checkbox"]:checked'))
    .map((cb) => cb.dataset.path);

  if (checked.length === 0) {
    alert('Select at least one field in the explorer tree.');
    return;
  }

  const selectionSet = buildSelectionSetFromPaths(checked);
  const opName = document.getElementById('explorer-operation').value;
  const field = findRootField(opName);
  let argsStr = '';
  if (field) {
    const idArg = field.args.find((a) => a.required && a.typeName === 'String');
    if (idArg) {
      const value = document.getElementById('explorer-id-input').value.trim()
        || sampleArgValue(idArg, field.typeName).replace(/"/g, '');
      argsStr = `(${idArg.name}: "${value}")`;
    }
  }

  queryEditor.setValue(`query ExplorerQuery {\n  ${opName}${argsStr} {\n${selectionSet}\n  }\n}`);
}

// ---------------------
// Schema reference tab
// ---------------------
function showSchemaType(typeName) {
  document.querySelectorAll('.schema-nav-item').forEach((item) => {
    item.classList.toggle('active', item.textContent.includes(typeName));
  });

  const doc = schemaDocs[typeName];
  const contentEl = document.getElementById('schema-details-content');
  if (!doc) return;

  const fieldsHtml = (doc.fields || []).map((f) => {
    const argsStr = f.args && f.args.length
      ? `(${f.args.map((a) => `${a.name}: ${a.type}`).join(', ')})`
      : '';
    return `
      <tr>
        <td class="field-name">${f.name.split('(')[0]}${argsStr}</td>
        <td class="field-type">${f.type}</td>
        <td class="field-desc">${f.desc}</td>
      </tr>`;
  }).join('');

  contentEl.innerHTML = `
    <div class="schema-details-title">
      ${typeName.toUpperCase()}
      <span class="schema-details-subtitle">Schema Type</span>
    </div>
    <div class="schema-description">${doc.description || 'No description.'}</div>

    <h3 style="font-family: var(--font-header); font-size: 14px; letter-spacing: 0.5px; color: var(--text-bright); margin-bottom: 8px;">Fields</h3>
    <table class="schema-table">
      <thead>
        <tr>
          <th style="width: 30%;">Field</th>
          <th style="width: 20%;">Type</th>
          <th>Description</th>
        </tr>
      </thead>
      <tbody>
        ${fieldsHtml || '<tr><td colspan="3">No fields.</td></tr>'}
      </tbody>
    </table>

    <div style="margin-top: 20px; display: flex; gap: 8px; align-items: center;">
      <button class="btn-tarkov" style="font-size: 11px;" onclick="loadPresetForType('${typeName}')">Load template in console</button>
    </div>
  `;
}

function loadPresetForType(typeName) {
  const rootField = schemaDocs.Query
    ? schemaDocs.Query.fields.find((f) => f.typeName === typeName)
    : null;
  const key = rootField ? rootField.name.split('(')[0] : Object.keys(queryPresets)[0];
  if (key) loadQueryPreset(key);
  switchTab('console-tab');
}

// ---------------------
// Editor / query execution
// ---------------------
function initEditor() {
  const editorTextarea = document.getElementById('graphql-editor');
  queryEditor = CodeMirror.fromTextArea(editorTextarea, {
    mode: 'javascript',
    lineNumbers: true,
    theme: 'default',
    tabSize: 2,
    indentWithTabs: false,
    lineWrapping: true
  });
}

function loadQueryPreset(presetKey) {
  if (queryPresets[presetKey]) {
    queryEditor.setValue(queryPresets[presetKey]);
  }
}

async function runQuery() {
  const query = queryEditor.getValue();
  const deployBtn = document.getElementById('btn-deploy');
  const outputEl = document.getElementById('telemetry-output');
  const uplinkVal = document.getElementById('uplink-status-value');

  deployBtn.disabled = true;
  deployBtn.textContent = 'EXECUTING...';
  uplinkVal.textContent = 'Sending...';

  const startTime = performance.now();

  try {
    const res = await fetch('/graphql', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      body: JSON.stringify({ query })
    });

    const duration = (performance.now() - startTime).toFixed(0);
    const data = await res.json();

    totalPackets++;
    document.getElementById('packets-count').textContent = totalPackets;

    outputEl.textContent = JSON.stringify(data, null, 2);
    outputEl.style.color = data.errors ? 'var(--accent-red-bright)' : '#9fadb5';

    document.getElementById('telemetry-status').textContent = `${res.status} ${res.statusText}`;
    document.getElementById('telemetry-status').style.color = res.ok ? 'var(--accent-green-bright)' : 'var(--accent-red-bright)';
    document.getElementById('telemetry-rtt').textContent = `${duration}ms`;

    const size = (JSON.stringify(data).length / 1024).toFixed(2);
    document.getElementById('telemetry-size').textContent = `${size} KB`;

    uplinkVal.textContent = data.errors ? 'Errors Returned' : 'Success';

  } catch (err) {
    const duration = (performance.now() - startTime).toFixed(0);
    outputEl.textContent = JSON.stringify({ error: err.message }, null, 2);
    outputEl.style.color = 'var(--accent-red-bright)';
    document.getElementById('telemetry-status').textContent = 'Error';
    document.getElementById('telemetry-status').style.color = 'var(--accent-red-bright)';
    document.getElementById('telemetry-rtt').textContent = `${duration}ms`;
    document.getElementById('telemetry-size').textContent = '0 KB';
    uplinkVal.textContent = 'Connection Failed';
  } finally {
    deployBtn.disabled = false;
    deployBtn.textContent = 'RUN QUERY';
  }
}

async function fetchAllAchievementsFromServer() {
  const query = `query {
    achievements {
      id
      name
      description
      rarity
      normalizedRarity
      hidden
      imageLink
      gameId
      category
      PvPOnly
    }
  }`;

  try {
    const res = await fetch('/graphql', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
      body: JSON.stringify({ query })
    });
    const result = await res.json();
    if (result.data && result.data.achievements) {
      allAchievements = result.data.achievements;
      totalPackets += 1;
      document.getElementById('packets-count').textContent = totalPackets;
    }
  } catch (err) {
    console.error("Failed to load achievements database:", err);
  }
}

async function checkStatus() {
  const el = document.getElementById('api-status');
  if (!el) return;
  try {
    const res = await fetch('/health');
    el.textContent = res.ok ? 'ONLINE' : `HTTP ${res.status}`;
    el.style.color = res.ok ? 'var(--accent-green-bright)' : 'var(--accent-red-bright)';
  } catch {
    el.textContent = 'OFFLINE';
    el.style.color = 'var(--accent-red-bright)';
  }
}

// ---------------------
// Tabs / theme / commands modal
// ---------------------
function switchTab(tabId) {
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-tab') === tabId);
  });

  document.querySelectorAll('.tab-pane').forEach((pane) => {
    pane.classList.toggle('active', pane.id === tabId);
    if (tabId === 'console-tab' && queryEditor) {
      setTimeout(() => queryEditor.refresh(), 10);
    }
  });
}

function initTheme() {
  const saved = localStorage.getItem('tarkovlab-theme') || 'dark';
  setTheme(saved);

  document.addEventListener('click', (e) => {
    const panel = document.getElementById('settings-panel');
    const btn = document.getElementById('settings-btn');
    if (!panel.classList.contains('d-none') && !panel.contains(e.target) && e.target !== btn && !btn.contains(e.target)) {
      panel.classList.add('d-none');
    }
  });
}

function toggleSettingsPanel() {
  document.getElementById('settings-panel').classList.toggle('d-none');
}

function setTheme(theme) {
  document.body.classList.toggle('theme-light', theme === 'light');
  document.getElementById('theme-btn-dark').classList.toggle('active', theme === 'dark');
  document.getElementById('theme-btn-light').classList.toggle('active', theme === 'light');
  localStorage.setItem('tarkovlab-theme', theme);
  if (queryEditor) {
    setTimeout(() => queryEditor.refresh(), 10);
  }
}

function buildCommandsModal() {
  commandsModalItems = quickCommands.slice(0, 12);
  commandsModalItems.push({
    title: 'Named query & field alias',
    desc: 'Name your operation and rename a field with an alias.',
    query: 'query MyQuery {\n  achievements {\n    achievementName: name\n  }\n}'
  });

  const body = document.getElementById('commands-modal-body');
  body.innerHTML = commandsModalItems.map((c, idx) => `
    <div class="command-card">
      <div class="command-card-head">
        <span class="command-card-title">${c.title}</span>
        <button class="btn-tarkov" style="font-size: 10.5px; padding: 5px 10px;" onclick="useQuickCommand(${idx})">Use</button>
      </div>
      <div class="command-card-desc">${c.desc}</div>
      <pre class="command-card-code">${escapeHtml(c.query)}</pre>
    </div>
  `).join('');
}

function useQuickCommand(idx) {
  const item = commandsModalItems[idx];
  if (!item) return;
  queryEditor.setValue(item.query);
  toggleCommandsModal();
  switchTab('console-tab');
}

function toggleCommandsModal() {
  document.getElementById('commands-modal-overlay').classList.toggle('d-none');
}

function closeCommandsModalOnOverlay(e) {
  if (e.target.id === 'commands-modal-overlay') {
    toggleCommandsModal();
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
