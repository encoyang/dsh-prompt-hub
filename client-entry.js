export function apply(ctx, React, createUI, css, en) {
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
