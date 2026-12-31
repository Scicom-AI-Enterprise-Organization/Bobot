(() => {
  const V = 6, S = ms => new Promise(r => setTimeout(r, ms));
  const Q = (s, r = document) => [...r.querySelectorAll(s)];
  const txt = e => (e?.innerText || '').replace(/\u200b/g, '').trim();
  const KIND = { OneOnOneChat: 'dm', GroupChat: 'group', MeetingChat: 'meeting', BotChat: 'bot', SelfChat: 'self', Channel: 'channel' };
  const parse = e => {
    const m = (e.getAttribute('data-fui-tree-item-value') || '').match(/OneGQL_(\w+?)Conversation\|([^/]+)$/);
    if (!m || !KIND[m[1]]) return null;
    const lb = (e.getAttribute('aria-labelledby') || '').split(' ').map(i => txt(document.getElementById(i)));
    const type = e.getAttribute('data-item-type') || '';
    return { id: m[2], kind: KIND[m[1]], title: txt(e).split('\n')[0].slice(0, 120), unread: lb.some(x => /^Unread/.test(x)), muted: /muted/.test(type) || lb.includes('Muted') };
  };
  const scroller = e => { while (e && !(e.scrollHeight > e.clientHeight + 5 && /auto|scroll/.test(getComputedStyle(e).overflowY))) e = e.parentElement; return e; };
  const items = () => Q('[role=treeitem]').map(e => [parse(e), e]).filter(x => x[0]);
  const waitFor = async (f, ms = 12000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = f(); if (v) return v; await S(200); } return null; };
  const walk = async (visit, max = 60) => {
    if (!await waitFor(() => items().length)) throw Error('no chat list: is Teams signed in?');
    const box = scroller(items()[0][1]);
    if (box) { box.scrollTop = 0; await S(300); }
    for (let i = 0, still = 0; i < max && still < 3; i++) {
      if (visit(items())) return true;
      if (!box) break;
      const y = box.scrollTop; box.scrollTop += box.clientHeight * 0.8; await S(350);
      still = box.scrollTop === y ? still + 1 : 0;
    }
    return false;
  };
  const list = async (max = 200) => {
    const seen = new Map();
    await walk(xs => { xs.forEach(([p]) => seen.has(p.id) || seen.set(p.id, p)); return seen.size >= max; });
    return [...seen.values()].slice(0, max);
  };
  const header = () => txt(document.querySelector('[data-tid="chat-title"]') || document.querySelector('[data-tid="channel-header-title"]')).split('\n')[0];
  const pane = () => document.querySelector('[data-tid="message-pane-list-viewport"]');
  const lastId = () => Q('[id^="content-"]').pop()?.id;
  // The conversation the page really shows, by its id: two chats can share a title
  const shows = id => !!document.getElementById('chat-header-' + id);
  const open = async id => {
    let el, meta;
    await walk(xs => { const h = xs.find(([p]) => p.id === id); if (h) [meta, el] = h; return !!h; });
    if (!el) throw Error('chat not in list');
    const before = lastId(), same = shows(id);
    el.scrollIntoView({ block: 'center' }); await S(150);
    (el.querySelector('[data-inp], .fui-TreeItemLayout') || el).click();
    if (!await waitFor(() => shows(id))) throw Error('the chat did not open');
    if (!same) await waitFor(() => lastId() && lastId() !== before, 6000);
    await S(700);
    return meta;
  };
  const grab = into => Q('[id^="content-"]').forEach(c => {
    const ts = +c.id.slice(8); if (!ts || into.has(ts)) return;
    const who = txt(document.getElementById('author-' + ts)); if (!who) return;
    const quoted = c.querySelector('[data-tid="quoted-reply-card"]');
    const copy = c.cloneNode(true); Q('[data-tid="quoted-reply-card"]', copy).forEach(x => x.remove());
    Q('img[alt]', copy).forEach(i => i.replaceWith(i.alt)); Q('br', copy).forEach(b => b.replaceWith('\n')); Q('p,li,div', copy).forEach(b => b.append('\n'));
    const body = copy.textContent.replace(/\u200b|\u00a0/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
    // Flat, and in short pieces: the browser tool cuts deep objects and strings over 1,000 characters
    // Whose it is, as the page shows it and not by the name: someone else can carry the same name. -1: this Teams does not show it
    const mine = c.closest('.fui-ChatMyMessage') ? 1 : c.closest('.fui-ChatMessage') ? 0 : -1;
    into.set(ts, { ts, who, mine, t0: body.slice(0, 900), t1: body.slice(900, 1800), t2: body.slice(1800, 2700), re: quoted ? txt(quoted).slice(0, 200) : '' });
  });
  const read = async (id, limit, since) => {
    const meta = await open(id), got = new Map();
    grab(got);
    // After the first time, go back to the last message known, however many there are
    const far = () => since ? Math.min(...got.keys()) <= since : got.size >= limit;
    let still = 0;
    for (let i = 0; i < (since ? 80 : 40) && !far() && still < (since ? 6 : 3); i++) {
      const p = pane(); if (!p) break;
      const n = got.size; p.scrollTop = 0; await S(900); grab(got);
      still = got.size === n ? still + 1 : 0;
    }
    if (since && !far()) throw Error('could not read back to the last known message');
    const messages = [...got.values()].filter(m => m.ts > (since || 0)).sort((a, b) => a.ts - b.ts).slice(since ? 0 : -limit);
    return { ...meta, messages };
  };
  let out = [], busy = false;
  const start = jobs => {
    if (busy) return { error: 'busy' };
    busy = true; out = [];
    (async () => {
      for (const [id, limit, since] of jobs) {
        try {
          const c = await read(id, limit, since);
          const { messages, ...meta } = c;
          out.push({ chat: id, title: meta.title, read: messages.length }, ...messages.map(m => ({ chat: id, ...m })));
        } catch (e) { out.push({ chat: id, error: String(e.message || e) }); }
      }
      busy = false;
    })();
    return { started: jobs.length };
  };
  const next = async () => {
    await waitFor(() => out.length || !busy, 20000);
    const chunk = []; let size = 0;
    while (out.length && chunk.length < 80) {
      size += JSON.stringify(out[0]).length * 1.3 + 40;
      if (size > 36000 && chunk.length) break;
      chunk.push(out.shift());
    }
    return { chunk, done: !busy && !out.length };
  };
  const send = async (id, text, me, trigger, dry) => {
    await open(id);
    const seen = () => { const g = new Map(); grab(g); return [...g.values()]; };
    // Yours count too: you may have answered by hand meanwhile
    const newer = () => seen().some(m => m.ts > trigger) && { ok: false, newer: true, error: 'The chat has newer messages than this draft' };
    // Proof that the end of the chat is on screen: the very message this answers, and nothing after it
    const end = pane(); if (end) { end.scrollTop = end.scrollHeight; await S(500); }
    const there = await waitFor(() => newer() || seen().some(m => m.ts === trigger), 8000);
    if (newer()) return newer();
    if (!there) return { ok: false, error: 'The message this answers is not in the chat now' };
    const box = document.querySelector('[data-tid="ckeditor"][contenteditable="true"]');
    if (!box) return { ok: false, error: 'no composer' };
    if (txt(box)) return { ok: false, error: 'composer holds your unsent text' };
    const editor = box.ckeditorInstance;
    if (!editor) return { ok: false, error: 'the Teams composer has changed' };
    box.focus();
    const paste = new DataTransfer(); paste.setData('text/plain', text);
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: paste, bubbles: true, cancelable: true })); await S(600);
    const norm = s => s.replace(/\s+/g, ' ').trim();
    const clear = async () => { editor.model.change(w => w.remove(w.createRangeIn(editor.model.document.getRoot()))); await S(300); };
    if (norm(txt(box)) !== norm(text)) { await clear(); return { ok: false, error: 'composer text mismatch' }; }
    const button = document.querySelector('[data-tid="sendMessageCommands-send"], [data-tid="newMessageCommands-send"]');
    if (!shows(id) || !button || button.getAttribute('data-track-thread-id') !== id) { await clear(); return { ok: false, error: 'the chat changed while typing' }; }
    if (dry) { await clear(); return { ok: true, dry: true, cleared: !txt(box) }; }
    if (window.__bobotSent) return { ok: false, error: 'this page already sent one reply', unsure: true };
    if (newer()) { const no = newer(); await clear(); return no; }
    window.__bobotSent = true;
    const old = new Set(seen().map(m => m.ts));
    button.click();
    const sent = await waitFor(() => seen().find(m => !old.has(m.ts) && m.who === me && m.mine !== 0 && norm(m.t0 + m.t1 + m.t2) === norm(text).slice(0, 2700)), 10000);
    return sent ? { ok: true, ts: sent.ts } : { ok: false, error: 'sent but not seen: check the chat', unsure: true };
  };
  window.__bobot = { v: V, list, start, next, send, header, me: async () => (await list(400)).find(c => c.kind === 'self')?.title.replace(/ \(You\)$/, '') };
  return { ready: V };
})()
