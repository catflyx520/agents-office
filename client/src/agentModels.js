import { getLanguage } from './i18n.js';

// Model dropdown for the local version: one global provider (Models & sign-in), and each teammate
// keeps its model in its agent file (`model` for Claude, `codexModel` for Codex).
const text = (zh, en) => getLanguage() === 'zh' ? zh : en;

export function setupAgentModels(office) {
  let catalog = null, provider = 'claude', draft = null;
  const select = document.getElementById('og-f-agent-model');
  const encode = choice => `${choice.provider}:${choice.modelId}`;
  const decode = value => { const at = value.indexOf(':'); return { provider: value.slice(0, at), modelId: value.slice(at + 1) }; };
  const resolve = agent => ({ provider, modelId: (provider === 'codex' ? agent?.codexModel : agent?.model) || '' });
  function describe(agent) {
    const choice = resolve(agent), group = catalog?.providers.find(item => item.id === choice.provider);
    const label = !choice.modelId ? text('账号默认', 'Account default') : group?.models.find(item => item.id === choice.modelId)?.label || choice.modelId;
    return `${group?.label || (choice.provider === 'codex' ? 'GPT / Codex' : 'Claude')} · ${label}`;
  }
  function renderHeader() {
    const element = document.getElementById('og-active-model'), agent = office.byId?.[office.activeId];
    if (element) element.textContent = agent ? text('模型：', 'Model: ') + describe(agent) : '';
  }
  function renderPicker(choice) {
    select.replaceChildren();
    select.disabled = !catalog;
    document.getElementById('og-f-model-label').textContent = text('模型', 'Model');
    document.getElementById('og-f-model-note').textContent = catalog
      ? text(`列表更新：${catalog.updatedAt}。使用本机 CLI 登录的账号；账号默认由 CLI 决定。`,
        `Updated ${catalog.updatedAt}. Uses the account signed in to the local CLI; Account default is chosen by the CLI.`)
      : text('模型列表未加载完成，请稍后重试。', 'The model list has not loaded. Please try again shortly.');
    const group = catalog?.providers.find(item => item.id === provider);
    if (!group) return;
    const options = document.createElement('optgroup'); options.label = group.label;
    for (const model of [{ id: '', label: text('账号默认', 'Account default') }, ...group.models]) {
      options.append(Object.assign(document.createElement('option'), { value: encode({ provider, modelId: model.id }), textContent: `${group.label} · ${model.label}` }));
    }
    select.append(options);
    const value = encode(choice);
    // Keep a model typed into an agent file by hand, even when it is not in the list.
    if (![...select.options].some(option => option.value === value)) select.append(Object.assign(document.createElement('option'), { value, textContent: `${group.label} · ${choice.modelId}` }));
    select.value = value;
  }
  office.ws.addEventListener('auth_status_result', event => {
    if (['claude', 'codex'].includes(event.detail.activeProvider)) provider = event.detail.activeProvider;
    document.getElementById('og-provider-description').textContent = text('选择全局服务商，并管理本机 CLI 登录。', 'Choose the global provider and manage the local CLI sign-in.');
    document.getElementById('og-provider-default-label').textContent = text('首选模型服务商：', 'Active provider:');
    renderHeader();
  });
  window.addEventListener('office-language', () => {
    renderHeader();
    if (document.getElementById('og-edit').style.display !== 'none' && office.editingId !== '__self') renderPicker(draft || resolve(null));
  });
  fetch(new URL('../data/models.json', import.meta.url), { cache: 'no-store' }).then(response => {
    if (!response.ok) throw new Error('CATALOG_UNAVAILABLE'); return response.json();
  }).then(value => {
    catalog = value; renderHeader();
    if (document.getElementById('og-edit').style.display !== 'none' && office.editingId !== '__self') renderPicker(draft || resolve(null));
  }).catch(() => { document.getElementById('og-f-model-note').textContent = text('模型列表加载失败，请刷新页面。', 'Model list failed to load. Refresh the page.'); });
  return { describe, renderHeader,
    open(agent) { draft = resolve(agent); renderPicker(draft); },
    selection() {
      if (select.disabled || !select.value) { office._toast(text('请等待模型列表加载完成。', 'Wait for the model list to load.')); return null; }
      const choice = decode(select.value);
      return { modelProvider: choice.provider, modelId: choice.modelId };
    },
  };
}
