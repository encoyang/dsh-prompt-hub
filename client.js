window.__ModuleLoader__.load({id:"dsh-prompt-hub",factory(require){
const React=require("react");
// Explicit Typert contribution for this plain-JavaScript plugin. Shared by
// Host registration and Client $mount; no compiler reflection is required.
const stringCodec = Object.freeze({
  mode: 'strict',
  typeSymbol: 'string',
  create: () => ({
    parse(value) {
      if (typeof value !== 'string') throw new TypeError('Expected a string');
      return value;
    },
  }),
  jsonSchema: { type: 'string' },
});

const TYPERT_REMOTE = Object.freeze({
  package: 'dsh-prompt-hub',
  descriptors: Object.freeze([Object.freeze({
    id: 'dsh-prompt-hub#promptHub/execute',
    service: 'promptHub',
    namespace: 'promptHub',
    method: 'execute',
    invocation: { kind: 'direct' },
    parameters: [{ name: 'payload', wire: 'payload', source: 'json', codec: stringCodec }],
    cancellation: { parameter: 'signal' },
    result: stringCodec,
    description: 'Read and update the profile-wide prompt library without a session.',
  })]),
});

const TYPERT_HOST = Object.freeze({
  package: TYPERT_REMOTE.package,
  face: 'host',
  schemas: [],
  model: { services: [], events: [], objects: [] },
  invocations: TYPERT_REMOTE.descriptors,
});

function createUI(React, api) {
  const h = React.createElement;
  const { useState, useEffect, useRef, useId, useSyncExternalStore } = React;
  const t = (key, params) => api.t(key, params);
  const empty = { revision: 0, categories: [], templates: [] };
  const namePattern = /^[^{}\r\n]+$/u;
  const variablePattern = /\{\{\s*([^{}]*?)\s*\}\}/gu;
  const copy = (value) => navigator.clipboard.writeText(value);
  const modalStack = [];
  function syncModalStack() {
    modalStack.forEach((node, index) => {
      const top = index === modalStack.length - 1;
      node.parentElement.inert = !top;
      node.setAttribute('aria-modal', String(top));
    });
  }
  function parse(body) {
    const names = [], errors = [];
    for (let cursor = 0; cursor < body.length;) {
      if (body.startsWith('}}', cursor)) { errors.push(t('变量括号不完整，请使用 {{变量名}}')); break; }
      if (!body.startsWith('{{', cursor)) { cursor++; continue; }
      const end = body.indexOf('}}', cursor + 2);
      if (end === -1) { errors.push(t('变量括号不完整，请使用 {{变量名}}')); break; }
      const raw = body.slice(cursor + 2, end), name = raw.trim();
      if (!name || /[{}\r\n]/u.test(raw) || !namePattern.test(name) || name.length > 60) errors.push(t('变量名需为 1–60 个字符，不能包含花括号或换行'));
      else if (!names.includes(name)) names.push(name);
      cursor = end + 2;
    }
    return { names, errors: [...new Set(errors)] };
  }
  function metadata(template) {
    return parse(template.body || '').names.map(name => ({ name, required: true, multiline: false, defaultValue: '', ...(template.variables || []).find(v => v.name === name) }));
  }
  function renderPrompt(body, values, { keepEmptyNames = false } = {}) {
    return body.replace(variablePattern, (whole, raw) => {
      const name = raw.trim();
      if (!Object.prototype.hasOwnProperty.call(values, name)) return whole;
      const value = values[name];
      if (keepEmptyNames && !String(value ?? '').trim()) return `{{${name}}}`;
      return value;
    });
  }
  function previewSegments(body, values) {
    const parts = [];
    let last = 0;
    for (const match of body.matchAll(variablePattern)) {
      const name = match[1].trim();
      const start = match.index;
      if (start > last) parts.push({ type: 'text', text: body.slice(last, start) });
      if (!Object.prototype.hasOwnProperty.call(values, name)) parts.push({ type: 'text', text: match[0] });
      else if (String(values[name] ?? '').trim()) parts.push({ type: 'fill', text: String(values[name]) });
      else parts.push({ type: 'empty', text: name });
      last = start + match[0].length;
    }
    if (last < body.length) parts.push({ type: 'text', text: body.slice(last) });
    return parts;
  }
  function errorText(error, fallback) {
    if (error?.code === 'REVISION_CONFLICT') return t('模板库已更新，编辑内容已保留；请先复制需要的内容，再关闭并重新打开。');
    if (error?.code === 'NOT_FOUND') return t('模板已被删除，请复制内容后新建模板。');
    if (error?.code === 'CLOSED') return t('模板库已关闭，请重新打开');
    if (error?.code === 'ABORTED') return t('操作已取消，请重试');
    // Only surface host validation copy; keep connection/storage noise behind the local fallback.
    if (error?.code === 'VALIDATION' && typeof error?.message === 'string' && error.message.trim()) return error.message;
    return fallback;
  }
  function useLocale() {
    useSyncExternalStore(api.subscribeLocale, api.getLocaleSnapshot, api.getLocaleSnapshot);
  }
  const CATEGORY_ICONS = ['globe', 'image', 'video', 'chart', 'briefcase', 'pen', 'zap', 'folder', 'book', 'star'];
  // Keep in sync with model.js CUSTOM_ICON_MAX_LENGTH (ui.js is self-contained, no imports).
  const CUSTOM_ICON_MAX = 12000;
  function isCustomIcon(value) {
    return typeof value === 'string' && value.startsWith('path:') && value.length <= CUSTOM_ICON_MAX && /^path:[MLHVCSQTAZmlhvcsqtaz0-9\s,.\-+eE]+$/u.test(value);
  }
  /** @returns {{ ok: true, value: string } | { ok: false, reason: 'empty' | 'too_large' | 'invalid' }} */
  function packCustomIcon(raw) {
    const text = String(raw || '').trim();
    if (!text) return { ok: false, reason: 'empty' };
    const fromAttrs = [...text.matchAll(/\bd\s*=\s*["']([^"']+)["']/giu)].map(match => match[1].trim()).filter(Boolean);
    const rawD = fromAttrs.length ? '' : text.replace(/^path:/u, '').trim();
    // Prefer each path alone first (iconfont dual-path SVGs: solid glyph then outline), then joined. Same order as model.packCategoryIcon.
    const ordered = fromAttrs.length ? [...fromAttrs, fromAttrs.join(' ')] : [rawD];
    const seen = new Set();
    let sawTooLarge = false;
    for (const candidate of ordered) {
      const d = String(candidate || '').replace(/\s+/gu, ' ').trim();
      if (!d || seen.has(d)) continue;
      seen.add(d);
      const packed = `path:${d}`;
      if (isCustomIcon(packed)) return { ok: true, value: packed };
      if (packed.length > CUSTOM_ICON_MAX) sawTooLarge = true;
    }
    return { ok: false, reason: sawTooLarge ? 'too_large' : 'invalid' };
  }
  function customIconProps(d) {
    const nums = [...d.matchAll(/\d+(?:\.\d+)?/gu)].map(Number);
    const max = nums.reduce((high, value) => Math.max(high, value), 0);
    // Iconfont SVGs use a 1024 canvas; max-digit viewBoxes crop and look oversized.
    if (max > 64) return { viewBox: '0 0 1024 1024', fill: 'currentColor', stroke: 'none', fillIcon: true };
    return { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', fillIcon: false };
  }
  const FILL_ICON_PATHS = {
    image: "M872.83809523 0c84.8256 0 153.6 68.7744 153.6 153.6v716.8c0 84.8256-68.7744 153.6-153.6 153.6H156.03809523C71.21249523 1024 2.43809523 955.2256 2.43809523 870.4V153.6C2.43809523 68.7744 71.21249523 0 156.03809523 0h716.8zM719.23809523 482.0096L279.63489523 921.6H872.83809523a51.2 51.2 0 0 0 51.2-51.2V686.8096l-204.8-204.8zM872.83809523 102.4H156.03809523a51.2 51.2 0 0 0-51.2 51.2v716.8a51.2256 51.2256 0 0 0 33.2416 47.9616l544.96-544.96a51.2 51.2 0 0 1 72.3968 0L924.03809523 541.9904V153.6a51.2 51.2 0 0 0-51.2-51.2z m-537.6 102.4c70.6944 0 128 57.3056 128 128s-57.3056 128-128 128-128-57.3056-128-128 57.3056-128 128-128z m0 102.4a25.6 25.6 0 1 0 0 51.2 25.6 25.6 0 0 0 0-51.2z",
    briefcase: "M921.6 188.509091h-165.236364V79.127273c0-41.890909-37.236364-55.854545-83.781818-55.854546H339.781818c-46.545455 0-83.781818 11.636364-83.781818 55.854546v111.709091H90.763636c-46.545455 0-83.781818 37.236364-83.781818 83.781818v621.381818c0 46.545455 37.236364 83.781818 83.781818 83.781818h828.509091c46.545455 0 83.781818-37.236364 83.781818-83.781818V272.290909c0-46.545455-37.236364-83.781818-81.454545-83.781818z m-581.818182-81.454546h332.8v83.781819H339.781818V107.054545zM90.763636 272.290909h828.509091v167.563636c-2.327273 0-6.981818-2.327273-9.309091-2.327272H90.763636v-165.236364z m486.4 249.018182c-13.963636 25.6-41.890909 41.890909-72.145454 41.890909s-55.854545-16.290909-72.145455-41.890909h144.290909z m344.436364 372.363636H93.090909v-372.363636h253.672727c18.618182 72.145455 83.781818 123.345455 160.581819 123.345454 74.472727 0 141.963636-51.2 160.581818-123.345454h244.363636c2.327273 0 6.981818 0 9.309091-2.327273v374.690909z",
  };
  function Icon({ name, size = 18 }) {
    // Official ellipsis-outline paths (fill-only, radius 1 — not r=1.5).
    if (name === 'more') {
      const s = size === 18 ? 14 : size;
      return h('svg', { width: s, height: s, viewBox: '0 0 16 16', fill: 'currentColor', 'aria-hidden': true, className: 'ph-icon', 'data-icon': 'dsw-icon-ellipsis-outline-medium' },
        h('path', { d: 'M3 9C3.55228 9 4 8.55228 4 8C4 7.44772 3.55228 7 3 7C2.44772 7 2 7.44772 2 8C2 8.55228 2.44772 9 3 9Z' }),
        h('path', { d: 'M8 9C8.55228 9 9 8.55228 9 8C9 7.44772 8.55228 7 8 7C7.44772 7 7 7.44772 7 8C7 8.55228 7.44772 9 8 9Z' }),
        h('path', { d: 'M13 9C13.5523 9 14 8.55228 14 8C14 7.44772 13.5523 7 13 7C12.4477 7 12 7.44772 12 8C12 8.55228 12.4477 9 13 9Z' }));
    }
    if (typeof name === 'string' && name.startsWith('path:')) {
      const d = name.slice(5);
      const { fillIcon, ...svgProps } = customIconProps(d);
      const s = fillIcon ? Math.max(12, Math.round(size * 0.72)) : size;
      return h('svg', { width: s, height: s, 'aria-hidden': true, className: 'ph-icon', 'data-fill-icon': fillIcon || undefined, ...svgProps }, h('path', { d }));
    }
    if (name === 'image' || name === 'briefcase') {
      const s = Math.max(12, Math.round(size * 0.72));
      return h('svg', { width: s, height: s, viewBox: '0 0 1024 1024', fill: 'currentColor', 'aria-hidden': true, className: 'ph-icon', 'data-icon': name, 'data-fill-icon': true }, h('path', { d: FILL_ICON_PATHS[name] }));
    }
    const paths = {
      plus: 'M12 5v14M5 12h14', search: 'm21 21-4.4-4.4M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
      chevron: 'm7 10 5 5 5-5', close: 'm6 6 12 12M6 18 18 6',
      grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
      star: 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z',
      edit: 'm16 3 5 5-12 12-6 1 1-6L16 3zM13 6l5 5',
      copy: 'M9 9h12v12H9zM15 9V3H3v12h6', trash: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7',
      arrow: 'M4 12h16m-6-6 6 6-6 6', folder: 'M3 7V4h6l3 3h9v13H3V7z', check: 'm5 12 4 4L19 6',
      book: 'M4 3h13a3 3 0 0 1 3 3v15H7a3 3 0 0 1-3-3V3zM4 17h16M8 7h8M8 11h6',
      globe: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3.6 9h16.8M3.6 15h16.8M12 3c2.5 2.5 3.8 5.5 3.8 9S14.5 18.5 12 21c-2.5-2.5-3.8-5.5-3.8-9S9.5 5.5 12 3z',
      video: 'M4 7h11v10H4zM15 10l5-3v10l-5-3z',
      chart: 'M4 19h16M7 16V9m5 7V5m5 11v-6',
      pen: 'M4 20h4L19 9l-4-4L4 16v4zM13 7l4 4',
      zap: 'M13 2 4 14h7l-1 8 9-12h-7l1-8z',
    };
    return h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, className: 'ph-icon' }, h('path', { d: paths[name] || paths.folder }));
  }
  function Button({ children, icon, kind = '', className = '', ...props }) {
    const kinds = String(kind).split(/\s+/u).filter(Boolean).map(name => `ph-btn-${name}`).join(' ');
    return h('button', { type: 'button', ...props, className: `ph-btn ${kinds} ${className}` }, icon && h(Icon, { name: icon }), children);
  }
  function Modal({ title, subtitle, children, footer, onClose, className = '', busy = false }) {
    const ref = useRef(null), titleId = useId();
    const closeRef = useRef(onClose);
    closeRef.current = onClose;
    useEffect(() => {
      const previous = document.activeElement;
      const node = ref.current;
      modalStack.push(node);
      syncModalStack();
      const initial = node.querySelector('[data-autofocus]') || node.querySelector('input:not([disabled]), textarea:not([disabled]), select:not([disabled])') || node.querySelector('button:not([disabled])');
      (initial || node).focus();
      return () => {
        const index = modalStack.indexOf(node);
        if (index !== -1) modalStack.splice(index, 1);
        syncModalStack();
        queueMicrotask(() => { if (previous && previous.isConnected && previous.focus && !previous.closest('[inert]')) previous.focus(); });
      };
    }, []);
    function onKeyDown(event) {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); if (!busy) closeRef.current(); }
      if (event.key !== 'Tab') return;
      const nodes = [...ref.current.querySelectorAll('button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex="0"]')].filter(el => !el.hidden && !el.matches(':disabled') && el.getClientRects().length);
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (!first) { event.preventDefault(); ref.current.focus(); }
      else if (event.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
    return h('div', { className: 'ph-overlay' },
      h('div', { className: 'ph-mask', 'aria-hidden': true }),
      h('section', { ref, role: 'dialog', 'aria-modal': true, 'aria-labelledby': titleId, tabIndex: -1, className: `ph-modal ${className}`, onKeyDown, onMouseDown: e => e.stopPropagation() },
        h('header', { className: 'ph-modal-head' }, h('div', { className: 'ph-modal-heading' }, h('h2', { id: titleId }, title), subtitle && h('p', null, subtitle)), h(Button, { icon: 'close', kind: 'icon', 'aria-label': t('关闭'), disabled: busy, onClick: onClose })),
        h('div', { className: 'ph-modal-body' }, h('fieldset', { disabled: busy, style: { border: 0, padding: 0, margin: 0, minWidth: 0 } }, children)), footer && h('footer', { className: 'ph-modal-foot' }, footer)));
  }
  function Field({ label, hint, children, required = false, className = '' }) {
    return h('label', { className: `ph-field ${className}` }, h('span', { className: 'ph-field-label' }, label, required && h('span', { className: 'ph-required', 'aria-hidden': true }, ' *')), children, hint && h('span', { className: 'ph-hint' }, hint));
  }
  function Usage({ template, trial = false, onClose, confirm, notify }) {
    const variables = metadata(template), parsed = parse(template.body || '');
    const [values, setValues] = useState(() => Object.fromEntries(variables.map(v => [v.name, v.defaultValue || ''])));
    const [busy, setBusy] = useState(false), [error, setError] = useState(''), [sessions, setSessions] = useState(null), [target, setTarget] = useState(''), [deliveryMode, setDeliveryMode] = useState('ask');
    const [promptEdit, setPromptEdit] = useState(null), [editingPrompt, setEditingPrompt] = useState(false), [editBuffer, setEditBuffer] = useState('');
    const fieldRefs = useRef({}), promptEditorRef = useRef(null);
    const missing = variables.filter(v => v.required && !String(values[v.name] || '').trim());
    const autoPrompt = renderPrompt(template.body || '', values);
    const draftPrompt = renderPrompt(template.body || '', values, { keepEmptyNames: true });
    const prompt = promptEdit ?? autoPrompt;
    const valid = !parsed.errors.length && !missing.length && (promptEdit == null || !!String(promptEdit).trim());
    const segments = previewSegments(template.body || '', values);
    useEffect(() => {
      if (!editingPrompt) return;
      const node = promptEditorRef.current;
      if (!node) return;
      node.focus();
      const end = node.value.length;
      try { node.setSelectionRange(end, end); } catch { /* selection unsupported */ }
    }, [editingPrompt]);
    function setFieldValues(next) {
      setValues(next);
      setPromptEdit(null);
      setEditingPrompt(false);
      setEditBuffer('');
    }
    function beginPromptEdit() {
      if (busy) return;
      setEditBuffer(promptEdit ?? draftPrompt);
      setEditingPrompt(true);
    }
    function finishPromptEdit() {
      setEditingPrompt(false);
      if (editBuffer === draftPrompt) setPromptEdit(null);
      else setPromptEdit(editBuffer);
    }
    async function clipboard() {
      try { await copy(prompt); notify(t('已复制提示词')); } catch { setError(t('复制失败，请检查剪贴板权限')); }
    }
    async function deliver(mode = deliveryMode, targetId = target || undefined) {
      setBusy(true); setError('');
      try {
        const result = await api.sendToSession(prompt, mode, targetId);
        if (result.status === 'applied') { notify(t('已带入会话')); onClose(); }
        else if (result.status === 'choose') {
          setSessions(result.sessions || []);
          setTarget(result.targetId || '');
          setDeliveryMode('append');
          setError(result.hasDraft ? t('会话已有草稿，请选择追加或替换；替换前会再次确认。') : t('请选择要带入的会话'));
        } else setError(t('当前无法带入会话，请选择其他会话或复制提示词'));
      } catch { setError(t('带入失败，请重试或复制提示词')); }
      finally { setBusy(false); }
    }
    function submit() {
      if (deliveryMode === 'replace') confirm(t('替换会话草稿？'), t('目标会话中尚未发送的草稿将被本次提示词替换。'), () => deliver('replace'));
      else deliver();
    }
    return h(Modal, { title: template.title, subtitle: template.description || undefined, onClose, busy, className: 'ph-usage', footer: h(React.Fragment, null,
      missing.length ? h(Button, { kind: 'quiet', className: 'ph-footer-note', onClick: () => { const field = fieldRefs.current[missing[0].name]; field?.focus(); field?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } }, t('还有 {count} 个必填项', { count: missing.length })) : h('span', { className: 'ph-footer-note' }, t('已准备就绪')),
      h('div', { className: 'ph-actions' }, h(Button, { onClick: onClose, disabled: busy }, t('取消')), h(Button, { icon: 'copy', onClick: clipboard, disabled: !valid || busy }, t('复制提示词')), !trial && h(Button, { kind: 'primary', icon: 'arrow', onClick: submit, disabled: !valid || busy || (sessions !== null && !target) }, busy ? t('正在带入…') : t('带入会话')))) },
      h('div', { className: 'ph-usage-grid' }, h('div', { className: 'ph-usage-fields' },
        !variables.length && h('div', { className: 'ph-no-variables' }, h(Icon, { name: 'check', size: 24 }), h('p', null, t('此模板无需填写，可直接使用'))),
        variables.map(v => h(Field, { key: v.name, label: v.name, required: v.required, hint: v.required ? undefined : t('选填') }, h(v.multiline ? 'textarea' : 'input', { ref: node => { fieldRefs.current[v.name] = node; }, value: values[v.name], rows: v.multiline ? 3 : undefined, onChange: e => setFieldValues({ ...values, [v.name]: e.target.value }), placeholder: v.defaultValue || t('请输入'), 'aria-required': v.required })))),
        h('section', { className: `ph-preview${editingPrompt ? ' is-editing' : ''}` },
          h('div', { className: 'ph-preview-label' }, t('提示词')),
          editingPrompt
            ? h('textarea', { ref: promptEditorRef, className: 'ph-preview-editor', value: editBuffer, disabled: busy, 'aria-label': t('提示词'), onChange: e => setEditBuffer(e.target.value), onBlur: finishPromptEdit })
            : h('div', {
              className: 'ph-preview-body',
              role: 'textbox',
              tabIndex: busy ? -1 : 0,
              'aria-label': t('提示词'),
              'aria-readonly': false,
              onClick: beginPromptEdit,
              onKeyDown: event => {
                if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); beginPromptEdit(); }
              },
            }, promptEdit != null
              ? promptEdit
              : (segments.length
                ? segments.map((part, index) => part.type === 'text'
                  ? part.text
                  : h('span', { key: `${part.type}-${index}`, className: part.type === 'fill' ? 'ph-preview-fill' : 'ph-preview-empty' }, part.text))
                : h('span', { className: 'ph-preview-empty-state' }, t('提示词')))))),
      parsed.errors.map(msg => h('p', { className: 'ph-error', role: 'alert', key: msg }, msg)),
      sessions !== null && h('div', { className: 'ph-delivery' }, h(Field, { label: t('目标会话') }, h('select', { value: target, onChange: e => setTarget(e.target.value) }, h('option', { value: '' }, t('请选择会话')), sessions.map(s => h('option', { key: s.id, value: s.id }, s.title || t('未命名会话'))))), h(Field, { label: t('带入方式') }, h('select', { value: deliveryMode, onChange: e => setDeliveryMode(e.target.value) }, h('option', { value: 'append' }, t('追加到草稿')), h('option', { value: 'replace' }, t('替换草稿'))))),
      error && h('p', { className: 'ph-error', role: 'alert' }, error));
  }
  function Editor({ template, categories, onClose, onSave, confirm, notify }) {
    const themeCategories = categories.filter(c => c.id !== 'uncategorized');
    const defaultCategoryId = themeCategories[0]?.id || 'uncategorized';
    const initial = useRef(template
      ? { ...template, categoryId: themeCategories.some(c => c.id === template.categoryId) ? template.categoryId : defaultCategoryId, variables: metadata(template) }
      : { title: '', description: '', categoryId: defaultCategoryId, body: '', variables: [], favorite: false });
    const [draft, setDraft] = useState(initial.current), [error, setError] = useState(''), [busy, setBusy] = useState(false), [conflicted, setConflicted] = useState(false), [trial, setTrial] = useState(false), [activeVariable, setActiveVariable] = useState('');
    const bodyRef = useRef(null);
    const parsed = parse(draft.body), variables = metadata(draft);
    const dirty = JSON.stringify(draft) !== JSON.stringify(initial.current);
    const patch = data => setDraft(previous => ({ ...previous, ...data }));
    function close() { if (dirty) confirm(t('放弃未保存的修改？'), t('关闭后，本次修改不会保存。'), onClose); else onClose(); }
    function selectVariable() {
      const node = bodyRef.current;
      const start = node.selectionStart, end = node.selectionEnd;
      const name = draft.body.slice(start, end).trim();
      if (!name) { setError(t('请先在提示词中选中要设为填空的文字')); node.focus(); return; }
      if (name.startsWith('{{') || name.endsWith('}}')) { setError(t('选中内容已包含变量括号，请只选变量名')); return; }
      if (!namePattern.test(name) || name.length > 60) { setError(t('变量名需为 1–60 个字符，不能包含花括号或换行')); return; }
      patch({ body: `${draft.body.slice(0, start)}{{${name}}}${draft.body.slice(end)}` });
      setActiveVariable(name);
      setError('');
      queueMicrotask(() => { bodyRef.current?.focus(); bodyRef.current?.setSelectionRange(start + name.length + 4, start + name.length + 4); });
    }
    function updateVariable(name, data) {
      patch({ variables: variables.map(v => v.name === name ? { ...v, ...data } : v) });
    }
    async function save() {
      if (!draft.title.trim() || !draft.body.trim() || parsed.errors.length) { setError(t('请填写标题和提示词，并修正变量格式')); return; }
      setBusy(true); setError('');
      try { await onSave({ ...draft, title: draft.title.trim(), description: draft.description.trim(), variables }); onClose(); }
      catch (error) { if (error?.code === 'REVISION_CONFLICT') setConflicted(true); setError(errorText(error, t('保存失败，请重试；当前编辑内容已保留'))); }
      finally { setBusy(false); }
    }
    return h(React.Fragment, null, h(Modal, { title: template ? t('编辑模板') : t('新建模板'), onClose: close, busy, className: 'ph-editor', footer: h('div', { className: 'ph-actions ph-push-right' }, h(Button, { onClick: close, disabled: busy }, t('取消')), h(Button, { kind: 'primary', onClick: save, disabled: busy || conflicted || !draft.title.trim() || !draft.body.trim() || !!parsed.errors.length }, busy ? t('保存中…') : t('保存'))) },
      h('div', { className: 'ph-field' }, h('span', { className: 'ph-field-label' }, t('选择分类'), h('span', { className: 'ph-required', 'aria-hidden': true }, ' *')), h('div', { className: 'ph-tabs', role: 'group', 'aria-label': t('选择分类') }, themeCategories.map(category => h(Button, { key: category.id, kind: draft.categoryId === category.id ? 'selected' : 'tab', 'aria-pressed': draft.categoryId === category.id, onClick: () => patch({ categoryId: category.id }) }, category.name)))),
      h(Field, { label: t('标题'), required: true }, h('div', { className: 'ph-field-control' }, h('input', { value: draft.title, maxLength: 50, onChange: e => patch({ title: e.target.value }), placeholder: t('给模板起一个清楚的名字'), 'aria-required': true }), h('span', { className: 'ph-counter' }, `${draft.title.length}/50`))),
      h(Field, { label: t('一句话说明') }, h('div', { className: 'ph-field-control' }, h('input', { value: draft.description, maxLength: 120, onChange: e => patch({ description: e.target.value }), placeholder: t('选填，说明这个模板适合做什么') }), h('span', { className: 'ph-counter' }, `${draft.description.length}/120`))),
      h('div', { className: 'ph-field' }, h('div', { className: 'ph-field-toolbar' }, h('label', { htmlFor: 'ph-template-body', className: 'ph-field-label' }, t('提示词'), h('span', { className: 'ph-required' }, ' *')), h(Button, { onMouseDown: e => e.preventDefault(), onClick: selectVariable }, t('设为填空'))), h('textarea', { id: 'ph-template-body', ref: bodyRef, className: 'ph-body-editor', maxLength: 100000, rows: 8, value: draft.body, onChange: e => patch({ body: e.target.value }), placeholder: t('输入提示词，用 {{变量名}} 标记每次需要填写的内容'), 'aria-required': true })),
      h('div', { className: 'ph-variable-bar' }, h('div', { className: 'ph-variable-tags' }, h('span', { className: 'ph-hint' }, t('{count} 个填空', { count: variables.length })), variables.map(v => h(Button, { key: v.name, kind: activeVariable === v.name ? 'variable selected' : 'variable', onClick: () => setActiveVariable(activeVariable === v.name ? '' : v.name) }, v.name))), h(Button, { onClick: () => setTrial(true), disabled: !draft.body.trim() || !!parsed.errors.length }, t('试填一下'))),
      variables.filter(v => v.name === activeVariable).map(v => h('section', { className: 'ph-variable-settings', key: v.name }, h('div', { className: 'ph-variable-settings-head' }, h('strong', null, v.name), h('span', { className: 'ph-hint' }, t('变量设置'))), h('div', { className: 'ph-checkboxes' }, h('label', null, h('input', { type: 'checkbox', checked: v.required, onChange: e => updateVariable(v.name, { required: e.target.checked }) }), t('必填')), h('label', null, h('input', { type: 'checkbox', checked: v.multiline, onChange: e => updateVariable(v.name, { multiline: e.target.checked }) }), t('多行输入'))), h(Field, { label: t('默认值') }, h(v.multiline ? 'textarea' : 'input', { value: v.defaultValue, rows: 3, onChange: e => updateVariable(v.name, { defaultValue: e.target.value }), placeholder: t('选填') })))),
      parsed.errors.map(msg => h('p', { className: 'ph-error', role: 'alert', key: msg }, msg)), error && h('p', { className: 'ph-error', role: 'alert' }, error)),
      trial && h(Usage, { template: { ...draft, variables }, trial: true, onClose: () => setTrial(false), confirm, notify }));
  }
  function Categories({ categories, onClose, onSave, confirm }) {
    const withIcons = list => list.map(c => ({ ...c, icon: c.icon || 'folder', color: c.color || '#64748b' }));
    const [rows, setRows] = useState(() => withIcons(categories)), [busy, setBusy] = useState(false), [conflicted, setConflicted] = useState(false), [error, setError] = useState(''), [iconMenu, setIconMenu] = useState(null), [customDraft, setCustomDraft] = useState(''), [customError, setCustomError] = useState('');
    const rowsRef = useRef(rows);
    rowsRef.current = rows;
    const dirty = JSON.stringify(rows) !== JSON.stringify(withIcons(categories));
    const invalid = rows.some(c => !(c.id === 'uncategorized' ? true : c.name.trim()) || c.name.trim().length > 20) || new Set(rows.map(c => (c.id === 'uncategorized' ? '未分类' : c.name.trim()))).size !== rows.length;
    useEffect(() => {
      if (!iconMenu) return;
      function dismiss(event) { if (!event.target.closest('.ph-category-icon-wrap')) { setIconMenu(null); setCustomError(''); } }
      document.addEventListener('pointerdown', dismiss);
      return () => document.removeEventListener('pointerdown', dismiss);
    }, [iconMenu]);
    function close() { if (dirty) confirm(t('放弃分类修改？'), t('新增、改名和删除的分类尚未保存。'), onClose); else onClose(); }
    function customIconError(reason) {
      return t(reason === 'too_large' ? '图标过大，请换更简单的 SVG' : '无效的 SVG，请粘贴包含 path 的代码');
    }
    function flushCustomDraft(list) {
      const draft = customDraft.trim();
      if (!draft || !iconMenu) return { rows: list, error: '' };
      const packed = packCustomIcon(draft);
      if (!packed.ok) return { rows: list, error: customIconError(packed.reason) };
      return { rows: list.map(row => row.id === iconMenu ? { ...row, icon: packed.value } : row), error: '' };
    }
    async function save() {
      setBusy(true); setError(''); setCustomError('');
      const flushed = flushCustomDraft(rowsRef.current);
      if (flushed.error) {
        setCustomError(flushed.error);
        setError(flushed.error);
        setBusy(false);
        return;
      }
      if (flushed.rows !== rowsRef.current) {
        setRows(flushed.rows);
        rowsRef.current = flushed.rows;
        setIconMenu(null);
      }
      const payload = flushed.rows.map(c => ({ id: c.id, name: c.name.trim(), color: c.color || '#64748b', icon: c.icon || 'folder' }));
      try { await onSave(payload); onClose(); }
      catch (error) { if (error?.code === 'REVISION_CONFLICT') setConflicted(true); setError(errorText(error, t('分类保存失败，请重试'))); }
      finally { setBusy(false); }
    }
    function patchRow(index, data) { setRows(current => current.map((row, i) => i === index ? { ...row, ...data } : row)); }
    function pickIcon(index, icon, event) {
      event.preventDefault();
      event.stopPropagation();
      patchRow(index, { icon });
      setIconMenu(null);
      setCustomDraft('');
      setCustomError('');
    }
    function openIconMenu(category) {
      const next = iconMenu === category.id ? null : category.id;
      setIconMenu(next);
      setCustomError('');
      setCustomDraft(next && category.icon?.startsWith('path:') ? category.icon.slice(5) : '');
    }
    function applyCustomIcon(index, event) {
      event.preventDefault();
      event.stopPropagation();
      const packed = packCustomIcon(customDraft);
      if (!packed.ok) {
        setCustomError(customIconError(packed.reason));
        return;
      }
      patchRow(index, { icon: packed.value });
      setIconMenu(null);
      setCustomError('');
    }
    const draftPreview = customDraft.trim() ? packCustomIcon(customDraft) : null;
    return h(Modal, { title: t('模板分类'), onClose: close, busy, className: 'ph-categories', footer: h(React.Fragment, null, h(Button, { icon: 'plus', kind: 'quiet', disabled: busy, onClick: () => setRows([...rows, { id: `category-${crypto.randomUUID()}`, name: '', color: '#64748b', icon: 'folder' }]) }, t('新增分类')), h('div', { className: 'ph-actions' }, h(Button, { onClick: close, disabled: busy }, t('取消')), h(Button, { kind: 'primary', onClick: save, disabled: busy || conflicted || invalid }, busy ? t('保存中…') : t('完成')))) },
      h('p', { className: 'ph-hint ph-category-help' }, t('删除分类后，其中的模板将移至“未分类”。')),
      h('div', { className: 'ph-category-list' }, rows.map((category, index) => h('div', { key: category.id, className: 'ph-category-row' },
        h('div', { className: 'ph-menu-wrap ph-category-icon-wrap' },
          h(Button, { kind: 'icon', icon: category.icon || 'folder', 'aria-label': t('分类图标'), 'aria-expanded': iconMenu === category.id, onClick: () => openIconMenu(category) }),
          iconMenu === category.id && h('div', { className: 'ph-menu ph-icon-menu', role: 'listbox', 'aria-label': t('分类图标'), onClick: event => event.stopPropagation() },
            CATEGORY_ICONS.map(icon => h(Button, { key: icon, kind: (category.icon || 'folder') === icon ? 'selected' : 'icon', icon, 'aria-label': icon, onPointerDown: e => pickIcon(index, icon, e) })),
            h('div', { className: 'ph-icon-custom' },
              h('label', { className: 'ph-hint', htmlFor: `ph-icon-custom-${category.id}` }, t('自定义：粘贴 SVG')),
              h('textarea', { id: `ph-icon-custom-${category.id}`, className: 'ph-icon-custom-input', rows: 3, value: customDraft, placeholder: t('<svg>…</svg> 或 path 的 d'), onChange: e => { setCustomDraft(e.target.value); setCustomError(''); }, onPointerDown: e => e.stopPropagation() }),
              draftPreview?.ok && h('div', { className: 'ph-icon-custom-preview', 'aria-hidden': true }, h(Icon, { name: draftPreview.value, size: 18 })),
              customError && h('p', { className: 'ph-error', role: 'alert' }, customError),
              h(Button, { kind: category.icon?.startsWith('path:') ? 'selected' : 'quiet', onPointerDown: e => applyCustomIcon(index, e) }, t('使用此图标'))))),
        h('input', { value: category.id === 'uncategorized' ? t('未分类') : category.name, readOnly: category.id === 'uncategorized', maxLength: 20, 'aria-label': t('分类名称'), placeholder: t('分类名称'), onChange: e => patchRow(index, { name: e.target.value }) }),
        h(Button, { kind: 'quiet', disabled: category.id === 'uncategorized', onClick: () => confirm(t('删除这个分类？'), t('分类中的模板会保留，并在保存后移至“未分类”。'), () => setRows(rows.filter(row => row.id !== category.id))) }, t('删除'))))),
      !rows.length && h('p', { className: 'ph-hint' }, t('还没有分类，点击“新增分类”创建。')), invalid && h('p', { className: 'ph-error', role: 'alert' }, t('分类名不能为空、不能重复，且不超过 20 个字')), error && h('p', { className: 'ph-error', role: 'alert' }, error));
  }
  function Page() {
    useLocale();
    const [state, setState] = useState(empty), [loading, setLoading] = useState(true), [error, setError] = useState(''), [filter, setFilter] = useState('all'), [search, setSearch] = useState(''), [dialog, setDialog] = useState(null), [confirmation, setConfirmation] = useState(null), [menu, setMenu] = useState(false), [cardMenu, setCardMenu] = useState(null), [toast, setToast] = useState(''), [pending, setPending] = useState(false);
    const toastTimer = useRef(null), mounted = useRef(true), pageRef = useRef(null), filtersRef = useRef(null);
    const [filtersStuck, setFiltersStuck] = useState(false);
    const confirm = (title, description, action) => setConfirmation({ title, description, action });
    function notify(message) { clearTimeout(toastTimer.current); setToast(message); toastTimer.current = setTimeout(() => setToast(''), 3500); }
    async function request(payload) {
      try {
        const result = await api.request(payload);
        if (mounted.current) setState(result);
        return result;
      } catch (error) {
        if (payload.action !== 'list') {
          try {
            const refreshed = await api.request({ action: 'list' });
            if (mounted.current) setState(refreshed);
          } catch { /* Retain the current list and editor when refresh also fails. */ }
        }
        throw error;
      }
    }
    async function reload() {
      setLoading(true); setError('');
      try { await request({ action: 'list' }); } catch { setError(t('加载模板失败，请重试')); }
      finally { if (mounted.current) setLoading(false); }
    }
    useEffect(() => { mounted.current = true; reload(); return () => { mounted.current = false; clearTimeout(toastTimer.current); }; }, []);
    useEffect(() => {
      if (!menu && !cardMenu) return;
      function dismiss(event) { if (!event.target.closest('.ph-menu-wrap')) { setMenu(false); setCardMenu(null); } }
      function key(event) { if (event.key === 'Escape') { setMenu(false); setCardMenu(null); } }
      document.addEventListener('pointerdown', dismiss); document.addEventListener('keydown', key);
      return () => { document.removeEventListener('pointerdown', dismiss); document.removeEventListener('keydown', key); };
    }, [menu, cardMenu]);
    useEffect(() => { if (pageRef.current) pageRef.current.inert = !!dialog || !!confirmation; }, [dialog, confirmation]);
    useEffect(() => {
      const bar = filtersRef.current, root = bar?.closest('.ph-root');
      if (!bar || !root) return;
      const update = () => {
        const rootTop = root.getBoundingClientRect().top;
        setFiltersStuck(bar.getBoundingClientRect().top <= rootTop + 0.5);
      };
      update();
      root.addEventListener('scroll', update, { passive: true });
      window.addEventListener('resize', update);
      return () => { root.removeEventListener('scroll', update); window.removeEventListener('resize', update); };
    }, [loading]);
    async function mutate(payload, message) {
      if (pending) return;
      setPending(true);
      try { await request(payload); if (message) notify(message); } catch { setError(t('操作失败，请重试')); }
      finally { setPending(false); }
    }
    function categoryOf(id) { return state.categories.find(c => c.id === id); }
    function categoryName(id) { return categoryOf(id)?.name || t('未分类'); }
    const query = search.trim().toLocaleLowerCase();
    const visible = state.templates.filter(template => (filter === 'all' || (filter === 'favorites' ? template.favorite : template.categoryId === filter)) && (!query || `${template.title}\n${template.description}`.toLocaleLowerCase().includes(query))).sort((a, b) => (Date.parse(b.updatedAt) || 0) - (Date.parse(a.updatedAt) || 0));
    function renderTemplateCard(template) {
      const category = categoryOf(template.categoryId);
      function useTemplate(event) {
        event?.stopPropagation?.();
        open('use', template);
      }
      function onCardActivate(event) {
        if (event.target.closest('button, a, .ph-menu, .ph-menu-wrap')) return;
        useTemplate();
      }
      return h('article', {
        key: template.id,
        className: `ph-card${cardMenu === template.id ? ' is-menu-open' : ''}`,
        tabIndex: 0,
        'aria-label': t('使用模板：{title}', { title: template.title }),
        onClick: onCardActivate,
        onKeyDown: event => {
          if (event.target !== event.currentTarget) return;
          if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); useTemplate(); }
        },
      },
        h('div', { className: 'ph-card-top' },
          h('div', { className: 'ph-card-title' }, h(Icon, { name: category?.icon || 'folder', size: 18 }), h('h3', null, template.title)),
          h('div', { className: 'ph-menu-wrap' },
            h(Button, { icon: 'more', kind: 'icon', 'aria-label': t('模板操作'), 'aria-expanded': cardMenu === template.id, onClick: event => { event.stopPropagation(); setCardMenu(cardMenu === template.id ? null : template.id); } }),
            cardMenu === template.id && h('div', { className: 'ph-menu', onClick: event => event.stopPropagation() },
              h(Button, { icon: 'edit', kind: 'quiet', onClick: () => open('edit', template) }, t('编辑')),
              h(Button, { icon: 'star', kind: template.favorite ? 'favorite' : 'quiet', 'aria-pressed': !!template.favorite, disabled: pending, onClick: () => { setCardMenu(null); mutate({ action: 'favorite', id: template.id, favorite: !template.favorite }); } }, template.favorite ? t('取消收藏') : t('收藏模板')),
              h(Button, { icon: 'copy', kind: 'quiet', disabled: pending, onClick: () => { setCardMenu(null); mutate({ action: 'duplicate_template', id: template.id }, t('已复制模板')); } }, t('复制模板')),
              h(Button, { icon: 'trash', kind: 'danger-quiet', disabled: pending, onClick: () => { setCardMenu(null); confirm(t('删除这个模板？'), t('删除后无法恢复，请确认不再需要。'), () => mutate({ action: 'delete_template', id: template.id }, t('已删除模板'))); } }, t('删除'))))),
        h('p', { className: 'ph-card-description' }, template.description || t('暂无说明')),
        h('div', { className: 'ph-card-bottom' },
          h('span', { className: 'ph-badge' }, categoryName(template.categoryId)),
          h('div', { className: 'ph-actions' },
            h(Button, { kind: 'primary', className: 'ph-card-use', onClick: useTemplate }, t('使用')))));
    }
    function open(type, template) { setMenu(false); setCardMenu(null); setDialog({ type, template }); }
    function renderLibrarySkeleton() {
      return h('div', { className: 'ph-grid', role: 'status', 'aria-busy': 'true', 'aria-label': t('正在加载模板…') },
        [0, 1, 2, 3, 4, 5].map(index => h('article', { key: index, className: 'ph-card ph-card-skeleton', 'aria-hidden': 'true' },
          h('div', { className: 'ph-card-top' },
            h('div', { className: 'ph-card-title' },
              h('span', { className: 'ph-skeleton-fill ph-skeleton-icon' }),
              h('span', { className: 'ph-skeleton-text ph-skeleton-title' }, h('span', { className: 'ph-skeleton-fill ph-skeleton-bar' })))),
          h('div', { className: 'ph-card-description ph-skeleton-text ph-skeleton-description' },
            h('span', { className: 'ph-skeleton-fill ph-skeleton-bar' }),
            h('span', { className: 'ph-skeleton-fill ph-skeleton-bar ph-skeleton-bar-short' })),
          h('div', { className: 'ph-card-bottom' },
            h('span', { className: 'ph-skeleton-fill ph-skeleton-badge' })))));
    }
    return h('div', { className: 'ph-root' }, h('style', null, api.css || ''),
      h('main', { ref: pageRef, className: 'ph-page' },
        h('div', { className: 'ph-page-lead' }, h('div', { className: 'ph-column' },
          h('header', { className: 'ph-page-head' },
            h('div', null, h('h1', null, t('模板库')), h('p', { className: 'ph-subtitle' }, t('使用提示词模板一键套用'))),
            h('div', { className: 'ph-toolbar' },
              h(Button, { kind: filter === 'favorites' ? 'favorite' : 'outline', icon: 'star', disabled: loading, 'aria-pressed': filter === 'favorites', onClick: () => setFilter(filter === 'favorites' ? 'all' : 'favorites') }, t('收藏夹')),
              h('div', { className: 'ph-split ph-menu-wrap' },
                h(Button, { kind: 'primary', icon: 'plus', disabled: loading, onClick: () => open('edit') }, t('新建模板')),
                h(Button, { kind: 'primary', icon: 'chevron', disabled: loading, 'aria-label': t('更多模板操作'), 'aria-expanded': menu, onClick: () => setMenu(!menu) }),
                menu && h('div', { className: 'ph-menu' }, h(Button, { icon: 'folder', kind: 'quiet', disabled: loading, onClick: () => open('categories') }, t('管理分类')))))))),
        h('div', { ref: filtersRef, className: `ph-filters-bar${filtersStuck ? ' is-stuck' : ''}` }, h('div', { className: 'ph-column' },
          h('section', { className: 'ph-filters', 'aria-label': t('筛选模板') },
            h('div', { className: 'ph-tabs', role: 'group', 'aria-label': t('模板分类') },
              [{ id: 'all', name: t('全部') }, ...state.categories.filter(c => c.id !== 'uncategorized')].map(category =>
                h(Button, { key: category.id, kind: filter === category.id ? 'selected' : 'tab', 'aria-pressed': filter === category.id, onClick: () => setFilter(category.id) }, category.name))),
            h('label', { className: 'ph-search' }, h(Icon, { name: 'search' }), h('input', { type: 'search', value: search, onChange: e => setSearch(e.target.value), placeholder: t('搜一搜模板'), 'aria-label': t('搜索标题和说明') }))))),
        h('div', { className: 'ph-page-body' }, h('div', { className: 'ph-column' },
          error && h('div', { className: 'ph-alert', role: 'alert' }, h('span', null, error), h(Button, { onClick: reload }, t('重试'))),
          loading
            ? renderLibrarySkeleton()
            : visible.length
              ? h('div', { className: 'ph-grid' }, visible.map(renderTemplateCard))
              : h('div', { className: 'ph-empty' }, h('div', { className: 'ph-empty-icon' }, h(Icon, { name: query ? 'search' : 'book', size: 28 })), h('h3', null, query ? t('没有找到匹配的模板') : filter === 'favorites' ? t('还没有收藏的模板') : t('这里还没有模板')), h('p', null, query ? t('换个关键词，或查看其他分类。') : filter === 'favorites' ? t('收藏常用模板，下次更快找到。') : t('把常用提示词存成模板，随时填写并带入会话。')), h(Button, { onClick: () => query ? setSearch('') : open('edit') }, query ? t('清除搜索') : t('新建模板')))))),
      dialog?.type === 'edit' && h(Editor, { template: dialog.template, categories: state.categories, confirm, notify, onClose: () => setDialog(null), onSave: async template => { await request({ action: 'save_template', template }); notify(t('模板已保存')); setFilter(template.categoryId); setSearch(''); } }),
      dialog?.type === 'use' && h(Usage, { template: dialog.template, onClose: () => setDialog(null), confirm, notify }),
      dialog?.type === 'categories' && h(Categories, { categories: state.categories, onClose: () => setDialog(null), confirm, onSave: async categories => { await request({ action: 'save_categories', categories }); notify(t('分类已保存')); if (!['all', 'favorites'].includes(filter) && !categories.some(c => c.id === filter)) setFilter('all'); } }),
      confirmation && h(Modal, { title: confirmation.title, className: 'ph-confirm', onClose: () => setConfirmation(null), footer: h('div', { className: 'ph-actions ph-push-right' }, h(Button, { 'data-autofocus': true, onClick: () => setConfirmation(null) }, t('取消')), h(Button, { kind: 'primary', onClick: () => { const action = confirmation.action; setConfirmation(null); action(); } }, t('确认'))) }, h('p', { className: 'ph-confirm-description' }, confirmation.description)),
      h('div', { className: 'ph-toast-region', role: 'status', 'aria-live': 'polite', 'aria-atomic': true }, toast && h('div', { className: 'ph-toast' }, h(Icon, { name: 'check' }), toast)));
  }
  return { Page };
}

function apply(ctx, React, createUI, css, en) {
  const mounted = ctx.remote.$mount(TYPERT_REMOTE);
  // $mount installs a separate Cordis service. UI access must declare that
  // namespace dependency, and its registrations must retire with the service.
  ctx.inject(['remote.promptHub'], ctx => {
    const getLocale = () => ctx.locale.getLocale().active;
    const t = (key, values = {}) => {
      const lang = getLocale();
      let text = lang.startsWith('zh') ? key : (en[key] || key);
      for (const [name, value] of Object.entries(values)) text = text.replaceAll('{' + name + '}', String(value));
      return text;
    };
    const list = () => ctx.sessions.list.getSnapshot();
    const sessionRows = () => {
      const snapshot = list();
      return snapshot.ids.map(id => ({ id, title: snapshot.byId[id]?.projectionValues?.title || snapshot.byId[id]?.title || id })).filter(row => snapshot.byId[row.id]?.origin !== 'subagent');
    };
    const currentId = () => sessionRows().find(row => (ctx.sessions.retainInfo(row.id).getSnapshot().retainedBy.mainView || 0) > 0)?.id;
    let revision;
    let disposed = false;
    const aborter = new AbortController();
    const request = async payload => {
      await mounted;
      const response = await ctx.remote.promptHub.execute(JSON.stringify({ ...payload, ...(payload.action === 'list' ? {} : { revision }) }), aborter.signal);
      if (disposed) throw new Error(t('模板库已关闭，请重新打开'));
      if (!response.ok) throw new Error(response.error?.message || t('无法连接模板库，请重试'));
      const envelope = JSON.parse(response.value || 'null');
      if (!envelope?.ok) {
        const error = new Error(envelope?.error || t('模板库返回了无效数据，请重试'));
        error.code = envelope?.code;
        throw error;
      }
      revision = envelope.state.revision;
      return envelope.state;
    };
    const sendToSession = async (prompt, mode = 'ask', targetId) => {
      const id = targetId || currentId();
      if (!id) return { status: 'choose', sessions: sessionRows(), hasDraft: false };
      return ctx.sessions.using(id, { source: 'promptHub' }, ref => {
        const result = ctx.conversation.input.requestDraftInitialization(ref.binding, { prompt, whenDraftExists: mode === 'ask' ? 'keep' : mode });
        if (result === 'preserved') return { status: 'choose', sessions: sessionRows(), hasDraft: true, targetId: id };
        if (result === 'blocked') return { status: 'blocked' };
        ctx.uiWorkspace.openSession(ref.sessionId);
        ctx.layout.selectPanel(null);
        return { status: 'applied' };
      });
    };
    const api = { css, t, request, sendToSession, getLocaleSnapshot: getLocale, subscribeLocale: callback => ctx.locale.subscribe(callback) };
    const { Page } = createUI(React, api);
    // Layout glyph: tall panel + two tiles (fill, matches product SVG).
    // Host passes 18 in the collapsed rail; scale down so the dense fill glyph matches stroke icons.
    const Icon = ({ size = 18 }) => {
      const s = Math.max(12, Math.round(size * 0.88));
      return React.createElement('svg', { width: s, height: s, viewBox: '0 0 1024 1024', fill: 'currentColor', 'aria-hidden': true },
        React.createElement('path', { d: 'M367.806565 1019.761485H80.720626A76.293267 76.293267 0 0 1 4.217532 943.971804V80.028196C4.217532 38.188599 38.50334 4.196549 80.678661 4.196549h287.127904c42.133355 0 76.461129 33.99205 76.461129 75.831647v863.943608c0 41.797631-34.327773 75.831646-76.461129 75.831647zM116.223433 84.560469a31.767878 31.767878 0 0 0-31.683947 31.767878v791.343306c0 17.541576 14.226302 31.809844 31.683947 31.809844h216.03836c17.457645 0 31.641982-14.268268 31.641981-31.767879V116.244416a31.767878 31.767878 0 0 0-31.641981-31.767878H116.223433zM943.489201 1019.761485H584.138683c-20.39523 0-39.57346-7.973444-54.00959-22.367608a75.831646 75.831646 0 0 1-22.325642-53.967624v-359.308553c0-42.09139 34.243842-76.335232 76.377197-76.335232h359.224622c42.133355 0 76.377198 34.243842 76.377198 76.377198v359.224622c0 20.39523-7.931478 39.57346-22.325642 54.009589-14.43613 14.43613-33.572395 22.367608-53.967625 22.367608z m-323.76378-431.657063a32.019671 32.019671 0 0 0-31.600016 31.600016v288.135077c0 17.121921 14.478095 31.600016 31.600016 31.600016h288.135077a32.019671 32.019671 0 0 0 31.600016-31.600016v-288.135077a32.019671 32.019671 0 0 0-31.600016-31.600016h-288.135077z m323.721815-143.857711h-359.308553A76.587025 76.587025 0 0 1 507.803451 367.785583V80.699643C507.803451 38.482357 542.047293 4.196549 584.180648 4.196549h359.224622c42.133355 0 76.377198 34.285808 76.377198 76.461129v287.127905a76.503094 76.503094 0 0 1-76.377198 76.461128z m-323.721815-359.728208a31.683947 31.683947 0 0 0-31.600016 31.683948v216.038359a31.893775 31.893775 0 0 0 31.641982 31.641982h288.093111a31.683947 31.683947 0 0 0 31.600016-31.641982V116.202451a31.893775 31.893775 0 0 0-31.641982-31.683948h-288.093111z' }));
    };
    ctx.effect(() => () => { disposed = true; aborter.abort(); }, 'prompt-hub request lifecycle');
    ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({ name: 'main', key: 'dsh-prompt-hub' }, Page)), 'prompt-hub main');
    ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({ name: 'sidebar.panellist', id: 'dsh-prompt-hub', order: 35, label: () => t('模板库') }, Icon)), 'prompt-hub sidebar');
  });
}

return { name:"dsh-prompt-hub", inject:["slots","layout","locale","sessions","remote","conversation","uiWorkspace"], apply(ctx){return apply(ctx,React,createUI,"/* Align with DSH Plugins page + ui-primitives Modal: semantic tokens, 960 column, row list, official dialog mask. */\n.ph-root {\n  --ph-bg: var(--dsw-alias-bg-base);\n  --ph-text: var(--dsw-alias-label-primary);\n  --ph-muted: var(--dsw-alias-label-secondary);\n  --ph-caption: var(--dsw-alias-label-tertiary);\n  --ph-line: var(--dsw-alias-border-l2);\n  --ph-line-soft: var(--dsw-alias-border-l3);\n  --ph-line-input: var(--dsw-alias-border-l4);\n  --ph-brand: var(--dsw-alias-state-business-primary);\n  --ph-brand-fill: var(--dsw-alias-button-primary-fill);\n  --ph-brand-hover: var(--dsw-alias-button-primary-hover);\n  --ph-on-brand: var(--dsw-alias-label-primary-foreground);\n  --ph-error: var(--dsw-alias-state-error-primary);\n  --ph-focus: var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary));\n  --ph-inset: clamp(24px, 4vw, 48px);\n  --ph-page-top: 28px;\n  /* Scrollbar sits on the panel edge, like Plugins pageBody. */\n  --dsh-scrollbar-thumb: var(--dsw-alias-scrollbar-bg-l2);\n  --dsh-scrollbar-thumb-hover: var(--dsw-alias-scrollbar-hover-l2);\n  position: relative;\n  isolation: isolate;\n  box-sizing: border-box;\n  height: 100%;\n  min-height: 100%;\n  width: 100%;\n  padding: 0;\n  background: var(--ph-bg);\n  overflow-x: hidden;\n  overflow-y: auto;\n  container-type: inline-size;\n  color: var(--ph-text);\n  font-family: var(--dsw-font-family, -apple-system, BlinkMacSystemFont, \"PingFang SC\", \"Microsoft YaHei\", system-ui, sans-serif);\n  font-size: 14px;\n  font-weight: 400;\n  line-height: 22px;\n  color-scheme: inherit;\n}\n\n.ph-root *,\n.ph-root *::before,\n.ph-root *::after {\n  box-sizing: border-box;\n}\n\n.ph-root h1,\n.ph-root h2,\n.ph-root h3,\n.ph-root p,\n.ph-root pre {\n  margin: 0;\n}\n\n.ph-root button,\n.ph-root input,\n.ph-root textarea,\n.ph-root select {\n  font: inherit;\n}\n\n.ph-root button {\n  cursor: pointer;\n}\n\n.ph-root button:disabled {\n  cursor: not-allowed;\n  opacity: 0.4;\n}\n\n.ph-root input,\n.ph-root textarea,\n.ph-root select {\n  width: 100%;\n  min-width: 0;\n  color: var(--ph-text);\n  background: var(--dsw-alias-bg-layer-3);\n  border: 0.5px solid var(--ph-line-input);\n  border-radius: var(--dsw-radius-md, 12px);\n  padding: 0 14px;\n  outline: none;\n  line-height: 22px;\n}\n\n.ph-root input:not([type=\"checkbox\"]),\n.ph-root select {\n  height: 40px;\n}\n\n.ph-root select {\n  appearance: none;\n  padding-right: 36px;\n  background-image: url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%238b8b8b' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m7 10 5 5 5-5'/%3E%3C/svg%3E\");\n  background-repeat: no-repeat;\n  background-position: right 12px center;\n  background-size: 16px;\n  cursor: pointer;\n}\n\n.ph-root textarea {\n  padding: 10px 14px;\n  resize: vertical;\n  min-height: 100px;\n  line-height: 22px;\n}\n\n.ph-root input::placeholder,\n.ph-root textarea::placeholder {\n  color: var(--ph-caption);\n  opacity: 1;\n}\n\n.ph-root input:not([type=\"checkbox\"]):focus,\n.ph-root textarea:focus,\n.ph-root select:focus {\n  border-color: var(--ph-brand);\n  box-shadow: inset 0 0 0 0.5px var(--ph-brand);\n}\n\n.ph-root :focus-visible:not(input):not(textarea):not(select) {\n  outline: var(--dsw-focus-ring-width, 2px) solid var(--ph-focus);\n  outline-offset: 1px;\n}\n\n.ph-root input:focus-visible,\n.ph-root textarea:focus-visible,\n.ph-root select:focus-visible {\n  outline: none;\n}\n\n.ph-icon {\n  display: inline-block;\n  flex-shrink: 0;\n  vertical-align: middle;\n  pointer-events: none;\n}\n\n/* Page shell — full-bleed scroll on .ph-root; shared 960 column after the same inset */\n.ph-page {\n  display: flex;\n  flex-direction: column;\n  width: 100%;\n  min-width: 0;\n  min-height: 100%;\n}\n\n.ph-column {\n  box-sizing: border-box;\n  width: 100%;\n  max-width: 960px;\n  margin: 0 auto;\n  min-width: 0;\n}\n\n/* Title scrolls away with the page (not sticky). */\n.ph-page-lead {\n  box-sizing: border-box;\n  width: 100%;\n  padding: var(--ph-page-top) var(--ph-inset) 16px  var(--ph-inset);\n}\n\n/* Only the filter row sticks after it reaches the top. */\n.ph-filters-bar {\n  position: sticky;\n  top: 0;\n  z-index: 2;\n  box-sizing: border-box;\n  width: 100%;\n  padding: 12px var(--ph-inset);\n  background: var(--ph-bg);\n  border-bottom: 0.5px solid transparent;\n}\n\n.ph-filters-bar.is-stuck {\n  border-bottom-color: var(--dsw-alias-border-l3);\n}\n\n.ph-page-body {\n  box-sizing: border-box;\n  width: 100%;\n  padding: 8px var(--ph-inset) 48px;\n}\n\n.ph-page-body > .ph-column {\n  display: flex;\n  flex-direction: column;\n  gap: 16px;\n}\n\n.ph-page-head {\n  display: flex;\n  flex-wrap: wrap;\n  justify-content: space-between;\n  align-items: flex-start;\n  gap: 16px;\n}\n\n.ph-toolbar {\n  display: inline-flex;\n  align-items: center;\n  gap: 8px;\n  flex-wrap: wrap;\n}\n\n.ph-toolbar > .ph-btn {\n  height: 32px;\n  font-size: 13px;\n  line-height: 20px;\n  padding: 0 12px;\n}\n\n.ph-page h1 {\n  margin: 0;\n  font-size: 20px;\n  font-weight: 500;\n  line-height: 28px;\n  letter-spacing: 0;\n}\n\n.ph-subtitle {\n  margin-top: 4px !important;\n  color: var(--ph-muted);\n  font-size: 13px;\n  line-height: 20px;\n}\n\n/* Buttons — ui-primitives Button sizes */\n.ph-btn {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  gap: 4px;\n  height: 36px;\n  padding: 0 14px;\n  border: none;\n  border-radius: var(--dsw-radius-md, 12px);\n  background: transparent;\n  color: var(--ph-text);\n  font-size: 14px;\n  font-weight: 400;\n  line-height: 22px;\n  white-space: nowrap;\n  flex-shrink: 0;\n}\n\n.ph-btn:active:not(:disabled) {\n  background: var(--dsw-alias-interactive-bg-active);\n}\n\n@media (hover: hover) {\n  .ph-btn:hover:not(:disabled) {\n    background: var(--dsw-alias-interactive-bg-hover);\n  }\n}\n\n.ph-btn-primary {\n  background: var(--ph-brand-fill);\n  color: var(--ph-on-brand);\n}\n\n@media (hover: hover) {\n  .ph-btn-primary:hover:not(:disabled) {\n    background: var(--ph-brand-hover);\n  }\n}\n\n.ph-btn-primary:active:not(:disabled) {\n  background: var(--ph-brand-hover);\n}\n\n.ph-btn-quiet,\n.ph-btn-danger-quiet,\n.ph-btn-tab {\n  background: transparent;\n}\n\n.ph-btn-danger-quiet {\n  color: var(--ph-error);\n}\n\n.ph-btn-selected,\n.ph-btn-favorite {\n  background: color-mix(in srgb, var(--ph-brand) 10%, transparent);\n  color: var(--ph-brand);\n  font-weight: 500;\n}\n\n@media (hover: hover) {\n  .ph-btn-selected:hover:not(:disabled),\n  .ph-btn-favorite:hover:not(:disabled) {\n    background: color-mix(in srgb, var(--ph-brand) 14%, transparent);\n  }\n}\n\n.ph-btn-favorite .ph-icon {\n  fill: color-mix(in srgb, var(--ph-brand) 20%, transparent);\n}\n\n.ph-btn-icon {\n  width: 28px;\n  height: 28px;\n  padding: 0;\n  border-radius: var(--dsw-radius-sm, 8px);\n  color: var(--dsw-alias-label-caption, var(--ph-caption));\n}\n\n@media (hover: hover) {\n  .ph-btn-icon:hover:not(:disabled) {\n    background: var(--dsw-alias-interactive-bg-hover);\n    color: var(--ph-muted);\n  }\n}\n\n.ph-btn-variable {\n  height: 28px;\n  padding: 0 10px;\n  font-size: 12px;\n  line-height: 18px;\n  border-radius: var(--dsw-radius-sm, 8px);\n  color: var(--ph-brand);\n  box-shadow: inset 0 0 0 0.5px color-mix(in srgb, var(--ph-brand) 40%, transparent);\n}\n\n.ph-btn-variable.ph-btn-selected {\n  border-radius: var(--dsw-radius-sm, 8px);\n  font-weight: 500;\n}\n\n.ph-btn-outline {\n  box-shadow: inset 0 0 0 0.5px var(--dsw-alias-border-l3);\n}\n\n@media (hover: hover) {\n  .ph-btn-outline:hover:not(:disabled) {\n    background: var(--dsw-alias-interactive-bg-hover);\n  }\n}\n\n.ph-split {\n  display: inline-flex;\n  align-items: stretch;\n}\n\n.ph-split > .ph-btn {\n  height: 32px;\n  font-size: 13px;\n  line-height: 20px;\n  padding: 0 12px;\n  border-radius: var(--dsw-radius-md, 12px);\n}\n\n.ph-split > .ph-btn:first-child {\n  border-top-right-radius: 0;\n  border-bottom-right-radius: 0;\n}\n\n.ph-split > .ph-btn:nth-child(2) {\n  width: 32px;\n  padding: 0;\n  border-top-left-radius: 0;\n  border-bottom-left-radius: 0;\n  border-left: 0.5px solid color-mix(in srgb, var(--ph-on-brand) 30%, transparent);\n}\n\n.ph-menu-wrap {\n  position: relative;\n  flex-shrink: 0;\n}\n\n.ph-menu {\n  position: absolute;\n  z-index: 40;\n  right: 0;\n  top: calc(100% + 6px);\n  min-width: 160px;\n  padding: 4px;\n  border: 0.5px solid var(--dsw-alias-border-l3);\n  border-radius: var(--dsw-radius-lg, 16px);\n  /* Opaque surface: --dsw-menu-surface-fill is glass without MenuSurface backing. */\n  background: var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-layer-2));\n  box-shadow: var(--dsw-elevation-prominent);\n  display: flex;\n  flex-direction: column;\n  gap: 2px;\n}\n\n.ph-menu .ph-btn {\n  width: 100%;\n  justify-content: flex-start;\n  height: 36px;\n  border-radius: var(--dsw-radius-md, 12px);\n}\n\n/* Filters — segmented track, not pills */\n.ph-filters {\n  display: flex;\n  justify-content: space-between;\n  align-items: center;\n  gap: 16px;\n}\n\n.ph-tabs {\n  display: inline-flex;\n  flex-wrap: wrap;\n  align-items: center;\n  gap: 2px;\n  min-width: 0;\n  padding: 4px;\n  border-radius: var(--dsw-radius-lg, 16px);\n  background: var(--dsw-alias-bg-layer-3);\n}\n\n.ph-tabs > .ph-btn {\n  height: 28px;\n  padding: 0 12px;\n  border-radius: var(--dsw-radius-md, 12px);\n  font-size: 13px;\n  line-height: 20px;\n  color: var(--ph-muted);\n}\n\n.ph-btn-tab {\n  background: transparent;\n}\n\n.ph-tabs > .ph-btn-selected {\n  background: var(--dsw-alias-bg-layer-1);\n  color: var(--ph-text);\n  font-weight: 500;\n  box-shadow: var(--dsw-elevation-panel, none);\n}\n\n.ph-search {\n  display: flex;\n  gap: 6px;\n  align-items: center;\n  width: 200px;\n  min-width: 160px;\n  flex-shrink: 0;\n  height: 32px;\n  padding: 0 8px;\n  border: 0.5px solid var(--ph-line-input);\n  border-radius: var(--dsw-radius-md, 12px);\n  color: var(--ph-caption);\n  background: var(--dsw-alias-bg-layer-1);\n}\n\n.ph-search:focus-within {\n  border-color: var(--ph-brand);\n}\n\n.ph-search input {\n  height: auto;\n  border: 0;\n  background: transparent;\n  padding: 0;\n  box-shadow: none !important;\n  outline: none !important;\n  font-size: 14px;\n  line-height: 22px;\n}\n\n/* Three-column template cards */\n.ph-grid {\n  display: grid;\n  grid-template-columns: repeat(3, minmax(0, 1fr));\n  gap: 12px;\n  align-items: stretch;\n}\n\n.ph-card {\n  position: relative;\n  display: flex;\n  flex-direction: column;\n  min-width: 0;\n  padding: 16px;\n  border: 0.5px solid var(--dsw-alias-border-l3);\n  border-radius: var(--dsw-radius-xl, 20px);\n  background: transparent;\n  overflow: visible;\n  cursor: pointer;\n  transition: background-color var(--ds-transition-duration, 0.15s) var(--ds-ease-in-out, ease),\n    border-color var(--ds-transition-duration, 0.15s) var(--ds-ease-in-out, ease);\n}\n\n.ph-card.is-menu-open {\n  z-index: 5;\n}\n\n@media (hover: hover) {\n  .ph-card:hover {\n    background: color-mix(in srgb, var(--ph-text) 3.5%, transparent);\n    border-color: var(--dsw-alias-border-l2);\n  }\n}\n\n.ph-card:focus-visible {\n  outline: var(--dsw-focus-ring-width, 2px) solid var(--ph-focus);\n  outline-offset: 1px;\n}\n\n.ph-card-top {\n  display: flex;\n  align-items: flex-start;\n  justify-content: space-between;\n  gap: 8px;\n  margin-bottom: 8px;\n}\n\n.ph-card-title {\n  display: flex;\n  align-items: flex-start;\n  gap: 8px;\n  min-width: 0;\n  padding-top: 2px;\n  color: var(--ph-muted);\n}\n\n.ph-card-title > .ph-icon {\n  margin-top: 2px;\n}\n\n.ph-card h3 {\n  margin: 0;\n  font-size: 14px;\n  font-weight: 500;\n  line-height: 20px;\n  color: var(--ph-text);\n  overflow-wrap: anywhere;\n  min-width: 0;\n}\n\n.ph-card-top > .ph-menu-wrap {\n  margin-top: -4px;\n  margin-right: -6px;\n}\n\n.ph-card-description {\n  margin: 0 0 16px !important;\n  color: var(--ph-caption);\n  font-size: 13px;\n  line-height: 18px;\n  overflow-wrap: anywhere;\n  flex: 1;\n  display: -webkit-box;\n  -webkit-box-orient: vertical;\n  -webkit-line-clamp: 3;\n  overflow: hidden;\n}\n\n.ph-card-bottom {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 8px;\n  margin-top: auto;\n}\n\n.ph-card-bottom .ph-btn {\n  height: 28px;\n  padding: 0 10px;\n  font-size: 12px;\n  line-height: 18px;\n  border-radius: var(--dsw-radius-sm, 8px);\n}\n\n.ph-card-bottom .ph-actions {\n  gap: 6px;\n  min-height: 28px;\n}\n\n.ph-card-use {\n  opacity: 0;\n  pointer-events: none;\n  transition: opacity var(--ds-transition-duration, 0.15s) var(--ds-ease-in-out, ease);\n}\n\n@media (hover: hover) {\n  .ph-card:hover .ph-card-use,\n  .ph-card:focus-within .ph-card-use,\n  .ph-card.is-menu-open .ph-card-use {\n    opacity: 1;\n    pointer-events: auto;\n  }\n}\n\n@media (hover: none) {\n  .ph-card-use {\n    opacity: 1;\n    pointer-events: auto;\n  }\n}\n\n.ph-badge {\n  font-size: 11px;\n  line-height: 18px;\n  font-weight: 400;\n  color: var(--ph-muted);\n  background: color-mix(in srgb, var(--ph-text) 6%, transparent);\n  border-radius: var(--dsw-radius-xs, 4px);\n  padding: 0 7px;\n  max-width: 120px;\n  overflow: hidden;\n  text-overflow: ellipsis;\n  white-space: nowrap;\n}\n\n.ph-actions {\n  display: flex;\n  justify-content: flex-end;\n  align-items: center;\n  gap: 8px;\n  flex-shrink: 0;\n  flex-wrap: wrap;\n}\n\n.ph-empty {\n  padding: 72px 20px;\n  text-align: center;\n  display: flex;\n  flex-direction: column;\n  align-items: center;\n  gap: 8px;\n}\n\n.ph-empty h3 {\n  font-size: 14px;\n  font-weight: 500;\n  line-height: 20px;\n}\n\n.ph-empty p {\n  color: var(--ph-caption);\n  font-size: 13px;\n  line-height: 20px;\n  max-width: 32em;\n}\n\n.ph-empty > .ph-btn {\n  margin-top: 12px;\n  height: 32px;\n  font-size: 13px;\n  padding: 0 12px;\n  box-shadow: inset 0 0 0 0.5px var(--dsw-alias-border-l3);\n}\n\n.ph-empty-icon {\n  display: grid;\n  place-items: center;\n  width: 48px;\n  height: 48px;\n  background: var(--dsw-alias-bg-layer-3);\n  border: 0.5px solid var(--ph-line-soft);\n  border-radius: var(--dsw-radius-lg, 16px);\n  margin-bottom: 8px;\n  color: var(--ph-muted);\n}\n\n/* Match Plugins / Session search pulse: token + opacity, not a spinner. */\n.ph-card-skeleton {\n  pointer-events: none;\n  cursor: default;\n  min-height: 132px;\n}\n\n.ph-card-skeleton:hover,\n.ph-card-skeleton:focus-visible {\n  background: transparent;\n  border-color: var(--dsw-alias-border-l3);\n  outline: none;\n}\n\n.ph-skeleton-fill {\n  background: var(--dsw-alias-bg-skeleton);\n  animation: ph-skeleton 2s cubic-bezier(0.36, 0, 0.64, 1) infinite;\n}\n\n.ph-skeleton-text {\n  display: flex;\n  flex-direction: column;\n  justify-content: center;\n  gap: 8px;\n  min-width: 0;\n}\n\n.ph-skeleton-bar {\n  display: block;\n  width: 100%;\n  height: 12px;\n  border-radius: var(--dsw-radius-xs, 4px);\n}\n\n.ph-skeleton-bar-short {\n  width: 72%;\n}\n\n.ph-skeleton-icon {\n  flex: none;\n  width: 18px;\n  height: 18px;\n  margin-top: 2px;\n  border-radius: var(--dsw-radius-xs, 4px);\n}\n\n.ph-skeleton-title {\n  flex: 1;\n  height: 20px;\n}\n\n.ph-skeleton-title > .ph-skeleton-bar {\n  width: min(144px, 70%);\n}\n\n.ph-skeleton-description {\n  margin: 0 0 16px !important;\n  flex: 1;\n  min-height: 54px;\n}\n\n.ph-skeleton-badge {\n  display: block;\n  width: 48px;\n  height: 18px;\n  border-radius: var(--dsw-radius-xs, 4px);\n}\n\n@keyframes ph-skeleton {\n  0% { opacity: 1; }\n  40% { opacity: 0.6; }\n  80%, 100% { opacity: 1; }\n}\n\n.ph-alert {\n  display: flex;\n  align-items: center;\n  justify-content: space-between;\n  gap: 16px;\n  border: 0.5px solid color-mix(in srgb, var(--ph-error) 30%, transparent);\n  background: color-mix(in srgb, var(--ph-error) 8%, transparent);\n  color: var(--ph-error);\n  padding: 10px 12px;\n  border-radius: var(--dsw-radius-md, 12px);\n  font-size: 13px;\n  line-height: 20px;\n}\n\n/* Modal — ui-primitives Modal.module.css */\n.ph-overlay {\n  pointer-events: auto;\n  position: fixed;\n  inset: 0;\n  z-index: 1000;\n  display: flex;\n  align-items: center;\n  justify-content: center;\n  padding: max(24px, var(--dsh-frame-overlay-top, 24px)) 24px;\n}\n\n.ph-mask {\n  position: absolute;\n  inset: var(--dsh-frame-chrome-top, 0px) 0 0;\n  backdrop-filter: var(--dsw-mask-blur, none);\n}\n\n.ph-mask::after {\n  content: \"\";\n  position: absolute;\n  inset: 0;\n  background: var(--dsw-alias-bg-mask-1, rgba(0, 0, 0, 0.24));\n  animation: ph-modal-enter var(--ds-transition-duration, 0.2s) var(--ds-ease-in-out, ease);\n}\n\n.ph-modal {\n  box-sizing: border-box;\n  position: relative;\n  z-index: 1;\n  display: flex;\n  flex-direction: column;\n  gap: 0;\n  width: min(560px, 100%);\n  max-height: min(800px, 100%);\n  min-width: 0;\n  padding: 0 0 24px;\n  overflow: hidden;\n  border: 0;\n  border-radius: var(--dsw-radius-panel, 28px);\n  background: var(--dsw-alias-bg-layer-2);\n  box-shadow: var(--dsw-elevation-prominent);\n  outline: none;\n  color: var(--ph-text);\n  animation: ph-modal-enter var(--ds-transition-duration, 0.2s) var(--ds-ease-in-out, ease);\n}\n\n@keyframes ph-modal-enter {\n  from {\n    opacity: 0;\n  }\n  to {\n    opacity: 1;\n  }\n}\n\n.ph-modal-head {\n  display: flex;\n  align-items: flex-start;\n  justify-content: space-between;\n  gap: 8px;\n  padding: 22px 24px 12px;\n  flex-shrink: 0;\n}\n\n.ph-modal-heading {\n  min-width: 0;\n}\n\n.ph-modal-heading h2 {\n  margin: 0;\n  font-size: 16px;\n  line-height: 24px;\n  font-weight: 500;\n  overflow-wrap: anywhere;\n}\n\n.ph-modal-heading p {\n  color: var(--ph-muted);\n  margin-top: 4px;\n  font-size: 13px;\n  line-height: 20px;\n  overflow-wrap: anywhere;\n}\n\n.ph-modal-head > .ph-btn {\n  margin-top: -2px;\n  margin-right: -4px;\n}\n\n.ph-modal-body {\n  display: flex;\n  flex-direction: column;\n  min-width: 0;\n  min-height: 0;\n  margin-top: 8px;\n  padding: 0 24px;\n  overflow: auto;\n  overscroll-behavior: contain;\n}\n\n.ph-modal-foot {\n  display: flex;\n  align-items: center;\n  justify-content: flex-end;\n  gap: 8px;\n  padding: 20px 24px 0;\n  flex-shrink: 0;\n  flex-wrap: wrap;\n}\n\n.ph-modal-foot > .ph-btn,\n.ph-modal-foot .ph-actions > .ph-btn {\n  height: 36px;\n  min-width: 72px;\n  padding: 0 16px;\n}\n\n.ph-push-right {\n  margin-left: auto;\n}\n\n.ph-field {\n  display: flex;\n  flex-direction: column;\n  position: relative;\n  gap: 6px;\n  margin-bottom: 16px;\n  min-width: 0;\n  font-size: 13px;\n}\n\n.ph-field-label {\n  font-size: 13px;\n  line-height: 20px;\n  font-weight: 500;\n  color: var(--ph-text);\n}\n\n.ph-required {\n  color: var(--ph-error);\n}\n\n.ph-field-control {\n  position: relative;\n  display: block;\n  width: 100%;\n  min-width: 0;\n}\n\n.ph-field-control > input {\n  padding-right: 52px;\n}\n\n.ph-counter {\n  font-size: 12px;\n  line-height: 18px;\n  color: var(--ph-caption);\n  pointer-events: none;\n}\n\n.ph-field-control > .ph-counter {\n  position: absolute;\n  right: 12px;\n  top: 50%;\n  transform: translateY(-50%);\n  margin: 0;\n}\n\n.ph-hint {\n  font-size: 12px;\n  color: var(--ph-caption);\n  line-height: 18px;\n}\n\n.ph-field-toolbar {\n  display: flex;\n  justify-content: space-between;\n  align-items: center;\n  gap: 16px;\n}\n\n.ph-field-toolbar > .ph-btn {\n  height: 28px;\n  padding: 0 10px;\n  font-size: 12px;\n  box-shadow: inset 0 0 0 0.5px var(--dsw-alias-border-l3);\n}\n\n.ph-body-editor {\n  min-height: 160px !important;\n  line-height: 22px !important;\n}\n\n.ph-variable-bar {\n  display: flex;\n  justify-content: space-between;\n  align-items: flex-start;\n  gap: 12px;\n  margin-top: -4px;\n  margin-bottom: 8px;\n}\n\n.ph-variable-tags {\n  display: flex;\n  align-items: center;\n  flex-wrap: wrap;\n  gap: 6px;\n  min-width: 0;\n}\n\n.ph-variable-tags .ph-btn {\n  height: 28px;\n  padding: 0 8px;\n  font-size: 12px;\n  max-width: 100%;\n  white-space: normal;\n  overflow-wrap: anywhere;\n}\n\n.ph-variable-tags > .ph-hint {\n  margin-right: 4px;\n  white-space: nowrap;\n  line-height: 28px;\n}\n\n.ph-variable-settings {\n  margin-top: 8px;\n  margin-bottom: 8px;\n  padding: 12px 14px;\n  background: var(--dsw-alias-bg-layer-1);\n  border: 0.5px solid var(--ph-line-soft);\n  border-radius: var(--dsw-radius-lg, 16px);\n}\n\n.ph-variable-settings-head {\n  display: flex;\n  align-items: center;\n  gap: 10px;\n  overflow-wrap: anywhere;\n  margin-bottom: 12px;\n  font-weight: 500;\n}\n\n.ph-variable-settings .ph-field {\n  margin-bottom: 0;\n}\n\n.ph-checkboxes {\n  display: flex;\n  gap: 24px;\n  flex-wrap: wrap;\n  margin-bottom: 12px;\n  font-size: 13px;\n}\n\n.ph-checkboxes label {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n}\n\n.ph-root input[type=\"checkbox\"] {\n  appearance: auto;\n  accent-color: var(--dsw-alias-brand-primary, var(--ph-brand));\n  height: 16px;\n  width: 16px;\n  min-height: 0;\n  margin: 0;\n  padding: 0;\n  cursor: pointer;\n  border: 0;\n  background: transparent;\n  box-shadow: none;\n}\n\n.ph-error {\n  color: var(--ph-error);\n  font-size: 12px;\n  line-height: 18px;\n  margin-top: 8px !important;\n  overflow-wrap: anywhere;\n}\n\n.ph-usage {\n  width: min(720px, 100%);\n}\n\n.ph-editor {\n  width: min(640px, 100%);\n}\n\n.ph-usage-grid {\n  display: grid;\n  grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);\n  gap: 20px;\n  align-items: stretch;\n}\n\n.ph-usage-fields {\n  min-width: 0;\n}\n\n.ph-usage-fields > .ph-field:last-child {\n  margin-bottom: 0;\n}\n\n.ph-preview {\n  display: flex;\n  flex-direction: column;\n  padding: 14px 16px;\n  background: var(--dsw-alias-bg-layer-1);\n  border: 0.5px solid var(--ph-line-soft);\n  border-radius: var(--dsw-radius-lg, 16px);\n  min-width: 0;\n  height: 200px;\n  min-height: 200px;\n  max-height: 200px;\n}\n\n.ph-preview.is-editing {\n  border-color: var(--ph-brand);\n  box-shadow: inset 0 0 0 0.5px var(--ph-brand);\n}\n\n.ph-preview-label {\n  color: var(--ph-caption);\n  font-size: 12px;\n  line-height: 18px;\n  margin-bottom: 10px;\n  flex-shrink: 0;\n}\n\n.ph-preview-body,\n.ph-root .ph-preview-editor,\n.ph-preview-editor {\n  flex: 1;\n  min-height: 0;\n  height: auto;\n  margin: 0;\n  padding: 0;\n  border: 0;\n  border-radius: 0;\n  background: transparent;\n  box-shadow: none;\n  font: inherit;\n  line-height: 22px;\n  white-space: pre-wrap;\n  overflow-wrap: anywhere;\n  overflow: auto;\n  color: var(--ph-text);\n  resize: none;\n  outline: none;\n  width: 100%;\n}\n\n.ph-root .ph-preview-editor:focus,\n.ph-root .ph-preview-editor:focus-visible,\n.ph-preview-editor:focus,\n.ph-preview-editor:focus-visible {\n  border: 0;\n  box-shadow: none;\n  outline: none;\n}\n\n.ph-preview-body {\n  cursor: text;\n}\n\n.ph-preview-body:focus-visible {\n  outline: none;\n}\n\n.ph-preview-fill {\n  color: var(--ph-brand);\n  background: color-mix(in srgb, var(--ph-brand) 12%, transparent);\n  border-radius: 4px;\n  padding: 0 2px;\n  box-decoration-break: clone;\n  -webkit-box-decoration-break: clone;\n}\n\n.ph-preview-empty {\n  color: var(--ph-caption);\n  border-bottom: 1px dashed var(--ph-line);\n  padding: 0 1px;\n}\n\n.ph-preview-empty-state {\n  color: var(--ph-caption);\n}\n\n.ph-no-variables {\n  padding: 28px 12px;\n  display: flex;\n  align-items: center;\n  flex-direction: column;\n  gap: 12px;\n  text-align: center;\n  color: var(--ph-muted);\n  font-size: 13px;\n}\n\n.ph-no-variables > .ph-icon {\n  color: var(--ph-brand);\n}\n\n.ph-footer-note {\n  font-size: 12px;\n  line-height: 18px;\n  color: var(--ph-caption);\n  margin-right: auto;\n}\n\n.ph-delivery {\n  display: grid;\n  grid-template-columns: 1fr 1fr;\n  gap: 12px;\n  padding: 12px;\n  background: var(--dsw-alias-bg-layer-1);\n  border: 0.5px solid var(--ph-line-soft);\n  border-radius: var(--dsw-radius-lg, 16px);\n  margin-top: 12px;\n}\n\n.ph-categories {\n  width: min(460px, 100%);\n}\n\n.ph-category-help {\n  margin-bottom: 16px !important;\n}\n\n.ph-category-list {\n  display: flex;\n  flex-direction: column;\n  gap: 8px;\n}\n\n.ph-category-row {\n  display: flex;\n  align-items: center;\n  gap: 10px;\n  padding: 4px 0;\n}\n\n.ph-category-icon-wrap {\n  flex-shrink: 0;\n}\n\n.ph-category-icon-wrap > .ph-btn {\n  width: 36px;\n  height: 36px;\n  border-radius: var(--dsw-radius-md, 12px);\n  box-shadow: inset 0 0 0 0.5px var(--dsw-alias-border-l3);\n  color: var(--ph-text);\n}\n\n.ph-icon-menu {\n  display: grid;\n  grid-template-columns: repeat(5, 1fr);\n  gap: 2px;\n  min-width: 220px;\n  padding: 6px;\n  right: auto;\n  left: 0;\n}\n\n.ph-icon-menu > .ph-btn {\n  width: 32px;\n  height: 32px;\n  min-width: 0;\n  padding: 0;\n  justify-content: center;\n}\n\n.ph-icon-custom {\n  grid-column: 1 / -1;\n  display: flex;\n  flex-direction: column;\n  gap: 6px;\n  margin-top: 4px;\n  padding-top: 8px;\n  border-top: 0.5px solid var(--dsw-alias-border-l3);\n}\n\n.ph-icon-custom > .ph-hint {\n  margin: 0;\n}\n\n.ph-root .ph-icon-custom-input,\n.ph-icon-custom-input {\n  width: 100%;\n  min-height: 64px;\n  height: auto;\n  padding: 8px 10px;\n  font-size: 12px;\n  line-height: 18px;\n  resize: vertical;\n  background: var(--dsw-alias-bg-layer-3);\n  border: 0.5px solid var(--ph-line-input);\n  border-radius: var(--dsw-radius-sm, 8px);\n}\n\n.ph-root .ph-icon-custom-input:focus,\n.ph-icon-custom-input:focus {\n  border-color: var(--ph-brand);\n  box-shadow: inset 0 0 0 0.5px var(--ph-brand);\n}\n\n.ph-icon-custom > .ph-btn {\n  width: 100%;\n  height: 28px;\n  padding: 0 12px;\n  justify-content: center;\n  font-size: 12px;\n  line-height: 18px;\n  border-radius: var(--dsw-radius-sm, 8px);\n}\n\n.ph-icon-custom-preview {\n  display: inline-flex;\n  align-items: center;\n  justify-content: center;\n  width: 28px;\n  height: 28px;\n  color: var(--ph-text);\n  background: var(--dsw-alias-bg-layer-3);\n  border-radius: var(--dsw-radius-sm, 8px);\n  box-shadow: inset 0 0 0 0.5px var(--dsw-alias-border-l3);\n}\n\n.ph-category-row input {\n  height: 36px;\n  background: var(--dsw-alias-bg-layer-3);\n}\n\n.ph-category-row > .ph-btn {\n  color: var(--ph-error);\n  height: 28px;\n  padding: 0 8px;\n  font-size: 12px;\n}\n\n.ph-confirm {\n  width: min(380px, 100%);\n}\n\n.ph-confirm-description {\n  color: var(--ph-text);\n  font-size: 14px;\n  line-height: 22px;\n}\n\n.ph-confirm .ph-modal-body {\n  margin-top: 0;\n}\n\n.ph-toast-region {\n  pointer-events: none;\n  position: fixed;\n  left: 24px;\n  right: 24px;\n  top: max(24px, var(--dsh-frame-overlay-top, 24px));\n  z-index: 1100;\n  display: flex;\n  justify-content: center;\n}\n\n.ph-toast {\n  display: flex;\n  align-items: center;\n  gap: 8px;\n  max-width: 100%;\n  padding: 10px 16px;\n  border: 0;\n  border-radius: var(--dsw-radius-md, 12px);\n  color: var(--dsw-alias-toast-label, var(--ph-text));\n  background: var(--dsw-alias-toast-bg, var(--dsw-alias-bg-layer-2));\n  box-shadow: var(--dsw-elevation-prominent);\n  font-size: 13px;\n  line-height: 20px;\n}\n\n.ph-toast > .ph-icon {\n  color: var(--ph-brand);\n}\n\n@container (max-width: 920px) {\n  .ph-root {\n    --ph-inset: 20px;\n  }\n\n  .ph-grid {\n    grid-template-columns: repeat(2, minmax(0, 1fr));\n  }\n\n  .ph-filters {\n    align-items: flex-start;\n    flex-direction: column;\n  }\n\n  .ph-search {\n    width: 100%;\n    min-width: 0;\n  }\n}\n\n@container (max-width: 580px) {\n  .ph-page-lead {\n    padding-top: 24px;\n  }\n\n  .ph-page-head {\n    gap: 12px;\n  }\n\n  .ph-page-head .ph-split > .ph-btn:first-child .ph-icon {\n    display: none;\n  }\n\n  .ph-grid {\n    grid-template-columns: 1fr;\n  }\n\n  .ph-card {\n    padding: 14px;\n  }\n\n  .ph-usage-grid {\n    grid-template-columns: 1fr;\n    gap: 16px;\n  }\n\n  .ph-preview {\n    height: 200px;\n    min-height: 200px;\n    max-height: 200px;\n  }\n\n  .ph-overlay {\n    padding: 12px;\n  }\n\n  .ph-modal-foot {\n    gap: 8px;\n  }\n\n  .ph-footer-note {\n    width: 100%;\n    margin-right: 0;\n  }\n\n  .ph-delivery {\n    grid-template-columns: 1fr;\n    gap: 0;\n  }\n\n  .ph-variable-bar {\n    flex-wrap: wrap;\n  }\n\n  .ph-usage .ph-modal-foot .ph-actions {\n    width: 100%;\n    gap: 8px;\n  }\n}\n\n@media (max-width: 620px) {\n  .ph-overlay {\n    padding: 12px;\n  }\n\n  .ph-modal {\n    max-height: 90dvh;\n  }\n\n  .ph-usage-grid {\n    grid-template-columns: 1fr;\n  }\n}\n\n@media (pointer: coarse) {\n  .ph-root input:not([type=\"checkbox\"]),\n  .ph-root textarea,\n  .ph-root select,\n  .ph-search input {\n    font-size: 16px;\n  }\n}\n\n@media (prefers-reduced-motion: reduce) {\n  .ph-root *,\n  .ph-mask::after,\n  .ph-modal {\n    animation: none !important;\n    transition: none !important;\n  }\n}\n",{"模板已被删除，请复制内容后新建模板。":"This template was deleted. Copy your content and create a new template.","模板库已关闭，请重新打开":"The library has closed. Reopen it.","操作已取消，请重试":"The action was cancelled. Try again.","模板库已更新，编辑内容已保留；请先复制需要的内容，再关闭并重新打开。":"The library changed. Your edits are preserved. Copy anything you need, then close and reopen this dialog.","保存失败，请重试；当前编辑内容已保留":"Save failed. Your edits are preserved. Try again.","模板已保存":"Template saved","分类已保存":"Categories saved","模板库":"Template library","新建模板":"New template","编辑模板":"Edit template","全部":"All","收藏":"Favorites","未分类":"Uncategorized","网页":"Web","图片":"Images","视频":"Video","数据":"Data","办公":"Office","内容":"Content","自动化":"Automation","取消":"Cancel","关闭":"Close","保存":"Save","保存中…":"Saving…","确认":"Confirm","删除":"Delete","编辑":"Edit","使用":"Use","重试":"Retry","完成":"Done","更多模板操作":"More template options","管理分类":"Manage categories","筛选模板":"Filter templates","搜一搜模板":"Search templates","搜索标题和说明":"Search titles and descriptions","正在加载模板…":"Loading templates…","模板操作":"Template options","复制模板":"Duplicate template","已复制模板":"Template duplicated","已删除模板":"Template deleted","删除这个模板？":"Delete this template?","删除后无法恢复，请确认不再需要。":"This cannot be undone. Make sure you no longer need this template.","暂无说明":"No description","没有找到匹配的模板":"No matching templates","还没有收藏的模板":"No favorites yet","这里还没有模板":"No templates yet","换个关键词，或查看其他分类。":"Try another keyword or category.","收藏常用模板，下次更快找到。":"Favorite templates to find them faster next time.","把常用提示词存成模板，随时填写并带入会话。":"Save your prompts as templates, fill them in and bring them to a session.","清除搜索":"Clear search","标题":"Title","给模板起一个清楚的名字":"Give this template a clear name","一句话说明":"Description","选填，说明这个模板适合做什么":"Optional: explain when to use this template","提示词":"Prompt","选择分类":"Select category","设为填空":"Make variable","输入提示词，用 {{变量名}} 标记每次需要填写的内容":"Write a prompt. Use {{variable}} for values to fill in each time.","{count} 个填空":"{count} variables","变量设置":"Variable settings","必填":"Required","多行输入":"Multiline","默认值":"Default value","试填一下":"Try it out","放弃未保存的修改？":"Discard unsaved changes?","关闭后，本次修改不会保存。":"Your changes will not be saved.","请先在提示词中选中要设为填空的文字":"Select the text to turn into a variable first","选中内容已包含变量括号，请只选变量名":"Select only the variable name, without braces","请填写标题和提示词，并修正变量格式":"Enter a title and prompt, and correct any variable errors","模板分类":"Template categories","新增分类":"Add category","分类名称":"Category name","删除分类后，其中的模板将移至“未分类”。":"Templates in deleted categories move to Uncategorized.","删除这个分类？":"Delete this category?","分类中的模板会保留，并在保存后移至“未分类”。":"Its templates will be kept and moved to Uncategorized when you save.","还没有分类，点击“新增分类”创建。":"Choose Add category to create one.","放弃分类修改？":"Discard category changes?","新增、改名和删除的分类尚未保存。":"Your category changes have not been saved.","分类名不能为空、不能重复，且不超过 20 个字":"Category names must be unique, nonempty and at most 20 characters","分类保存失败，请重试":"Could not save categories. Try again.","还有 {count} 个必填项":"{count} required fields remaining","已准备就绪":"Ready to use","选填":"Optional","请输入":"Enter a value","此模板无需填写，可直接使用":"This template is ready to use without filling in any fields","复制提示词":"Copy prompt","正在带入…":"Inserting…","带入会话":"Insert into session","目标会话":"Target session","请选择会话":"Select a session","未命名会话":"Untitled session","带入方式":"Insertion mode","追加到草稿":"Append to draft","替换草稿":"Replace draft","已复制提示词":"Prompt copied","复制失败，请检查剪贴板权限":"Could not copy. Check clipboard permission.","已带入会话":"Inserted into session","会话已有草稿，请选择追加或替换；替换前会再次确认。":"This session has a draft. Choose append or replace. Replacement requires confirmation.","请选择要带入的会话":"Choose the target session","当前无法带入会话，请选择其他会话或复制提示词":"Cannot insert into this session. Choose another session or copy the prompt.","带入失败，请重试或复制提示词":"Could not insert. Try again or copy the prompt.","替换会话草稿？":"Replace session draft?","目标会话中尚未发送的草稿将被本次提示词替换。":"This prompt will replace the unsent draft in the selected session.","变量名需为 1–60 个字符，不能包含花括号或换行":"Variable names must have 1–60 characters, without braces or line breaks","变量括号不完整，请使用 {{变量名}}":"Incomplete variable braces. Use {{variable}}.","加载模板失败，请重试":"Could not load templates. Try again.","操作失败，请重试":"Action failed. Try again.","无法连接模板库，请重试":"Cannot connect to the library. Try again.","模板库返回了无效数据，请重试":"Invalid library response. Try again.","分类图标":"Category icon","收藏模板":"Favorite template","取消收藏":"Remove favorite","使用模板：{title}":"Use template: {title}","收藏夹":"Favorites","自定义：粘贴 SVG":"Custom: paste SVG","<svg>…</svg> 或 path 的 d":"<svg>…</svg> or a path d","使用此图标":"Use this icon","无效的 SVG，请粘贴包含 path 的代码":"Invalid SVG. Paste markup that includes a path.","图标过大，请换更简单的 SVG":"Icon is too large. Paste a simpler SVG.","使用提示词模板一键套用":"Use prompt templates in one click"});} };
}});
