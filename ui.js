export function createUI(React, api) {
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
