import { getLanguage } from './i18n.js';
import { setupAgentModels } from './agentModels.js';
import { setupBrowserState } from './browserState.js';

// Rebuild Markdown into an allowlist of DOM nodes; never insert model HTML.
export function renderMarkdown(element, source) {
  if (!window.marked?.parse) { element.textContent = source; return; }
  const parsed = new DOMParser().parseFromString(window.marked.parse(source), 'text/html');
  const tags = new Set('P BR STRONG EM CODE PRE UL OL LI A BLOCKQUOTE H1 H2 H3 H4 H5 H6 TABLE THEAD TBODY TR TD TH HR DEL'.split(' '));
  function clean(node) {
    if (node.nodeType === Node.TEXT_NODE) return document.createTextNode(node.textContent);
    if (node.nodeType !== Node.ELEMENT_NODE) return document.createTextNode('');
    if (!tags.has(node.tagName)) return document.createTextNode(node.textContent);
    const output = document.createElement(node.tagName.toLowerCase());
    if (node.tagName === 'A') {
      try {
        const url = new URL(node.getAttribute('href'), location.href);
        if (['https:', 'http:', 'mailto:'].includes(url.protocol)) {
          output.href = url.href; output.target = '_blank'; output.rel = 'noopener noreferrer';
        }
      } catch { /* Invalid links remain plain text. */ }
    }
    for (const child of node.childNodes) output.appendChild(clean(child));
    return output;
  }
  element.replaceChildren(...[...parsed.body.childNodes].map(clean));
}

// Runs for both servers. The local version (server/index.js) uses the model dropdown; everything else waits
// for `hosted_state`, which only the website (server/publicServer.js) triggers. The website plays the Demo only.
export function setupHostedOffice(office) {
  office.browserState = setupBrowserState(office);
  office.modelPicker = setupAgentModels(office);
  const originalHeader = office._renderHeader.bind(office);
  office._renderHeader = () => { originalHeader(); office.modelPicker.renderHeader(); };
  const $ = id => document.getElementById(id);
  const text = (zh, en) => getLanguage() === 'zh' ? zh : en;
  let website = false, connected = true, busy = false, demoGuide = null;
  // Two notice boards (Demo + action, tutorial + local-version note) pinned beside the controls sign
  // when the wall has room, otherwise a strip under the toolbar.
  const bar = document.createElement('section');
  bar.id = 'og-wall-board'; bar.hidden = true;
  bar.innerHTML = `<div class="wall-board" id="og-board-mode">
      <b class="wall-board-label">Demo</b>
      <button id="og-demo-run" type="button" class="wall-board-primary"></button>
      <span id="og-mode-hint" class="wall-board-note" aria-live="polite"></span></div>
    <div class="wall-board" id="og-board-help">
      <button id="og-help-btn" type="button" class="wall-board-secondary"></button>
      <span id="og-local-note" class="wall-board-note"></span>
      <div id="og-connection-label" role="status"></div></div>`;
  const BOARDS_WIDTH = 170 + 12 + 162; // Matches the board widths and gap in hosted.css.
  const wall = $('og-wall-left');
  function placeBoard() {
    if (bar.hidden) return;
    const onWall = bar.parentElement === wall;
    // Width the other wall items need, plus the boards and the 16px flex gap.
    const others = wall.scrollWidth - (onWall ? bar.offsetWidth + 16 : 0);
    // The wall row is padded 18px each side and keeps a 16px gap before the door.
    const room = wall.parentElement.clientWidth - 36 - 16 - $('og-door').offsetWidth;
    const fits = others + BOARDS_WIDTH + 16 <= room;
    if (fits === onWall) return;
    bar.classList.toggle('board-top', !fits);
    if (fits) wall.append(bar); else $('og-toolbar').after(bar);
  }
  const watchWall = new ResizeObserver(placeBoard);
  for (const id of ['og-map', 'og-board-weather', 'og-usage-boards']) watchWall.observe($(id));
  $('og-toolbar').after(bar); bar.classList.add('board-top');
  const welcomeKey = 'vo_welcome_seen_v1';
  let welcomeDemo = false;
  const welcome = document.createElement('div');
  welcome.id = 'og-welcome'; welcome.hidden = true;
  welcome.setAttribute('role', 'dialog'); welcome.setAttribute('aria-modal', 'true'); welcome.setAttribute('aria-labelledby', 'og-welcome-title');
  welcome.innerHTML = `<div class="welcome-card"><h2 id="og-welcome-title">Agents Office</h2><p id="og-welcome-lead"></p>
    <ul id="og-welcome-points"></ul><div class="welcome-actions"><button id="og-welcome-demo" type="button"></button>
    <button id="og-welcome-skip" type="button"></button></div></div>`;
  document.body.appendChild(welcome);
  function drawWelcome() {
    $('og-welcome-lead').textContent = text('一个可视化的 AI 团队办公室：你把需求交给 PM，PM 拆分任务，再分派给 Backend、Frontend、Mobile 同事并行完成。',
      'A visual office for an AI team: give a request to the PM, who breaks it into tasks and hands them to Backend, Frontend and Mobile teammates working in parallel.');
    $('og-welcome-points').replaceChildren(...[
      text('这里是 Demo：预设剧情，免费观看，不调用 AI。', 'This is a Demo: a scripted walkthrough. Free, no AI calls.'),
      text('要让 AI 同事真正改代码，请在自己电脑上运行本地版（见 GitHub）。', 'To have AI teammates work on real code, run the local version on your own computer (see GitHub).'),
    ].map(line => Object.assign(document.createElement('li'), { textContent: line })));
    $('og-welcome-demo').textContent = text('▶ 观看演示', '▶ Watch the demo');
    $('og-welcome-skip').textContent = text('我自己看看', 'Explore on my own');
  }
  function openWelcome() { drawWelcome(); welcome.hidden = false; $('og-welcome-demo').focus(); }
  function closeWelcome() {
    welcome.hidden = true;
    try { localStorage.setItem(welcomeKey, '1'); } catch { /* The card may show again next visit. */ }
  }
  function runDemoIfReady() {
    if (!welcomeDemo || !website || office.ws.ws.readyState !== WebSocket.OPEN) return;
    welcomeDemo = false; $('og-demo-run').click();
  }
  $('og-welcome-demo').onclick = () => { closeWelcome(); welcomeDemo = true; runDemoIfReady(); };
  $('og-welcome-skip').onclick = closeWelcome;
  welcome.onclick = event => { if (event.target === welcome) closeWelcome(); };
  welcome.onkeydown = event => { if (event.key === 'Escape') closeWelcome(); };
  $('og-help-btn').onclick = openWelcome;
  function draw() {
    if (!website) return;
    const phase = demoGuide?.phase || 'idle';
    const working = busy || demoGuide?.busy || ['discussion', 'confirmation', 'running'].includes(phase);
    const completed = demoGuide?.completedAgents?.length || 0;
    const rounds = demoGuide?.totalRounds || 1, round = `${Math.min((demoGuide?.step || 0) + 1, rounds)}/${rounds}`;
    $('og-demo-run').disabled = !!working || office.ws.ws.readyState !== WebSocket.OPEN;
    $('og-demo-run').textContent = working
      ? phase === 'running'
        ? (completed === 3 ? text('PM 正在汇总…', 'PM is summarizing…') : text('团队执行中…', 'Team working…'))
        : phase === 'confirmation' ? text('正在播放用户确认…', 'Playing sample approval…')
          : text('正在播放需求讨论…', 'Playing discussion…')
      : ['complete', 'cancelled'].includes(phase) ? text('↻ 重新播放商城示例', '↻ Replay shop sample')
        : text('▶ 开始商城示例', '▶ Start shop sample');
    $('og-mode-hint').textContent = phase === 'discussion' ? text(`需求讨论 ${round}`, `Discussion ${round}`)
      : phase === 'confirmation' ? text('示例用户确认中', 'Sample approval')
        : phase === 'running' ? text(`成员报告 ${completed}/3`, `Reports ${completed}/3`)
          : phase === 'complete' ? text('播放完成', 'Playback complete')
            : phase === 'cancelled' ? text('播放已停止', 'Playback stopped')
              : text('免费 · 不调用 AI', 'Free · no AI calls');
    $('og-help-btn').textContent = text('使用教程', 'Tutorial');
    $('og-local-note').textContent = text('真实 AI 协作请用本地版', 'Real AI work: run it locally');
    $('og-connection-label').textContent = connected ? '' : text('连接已断开 · 操作页面时自动重连', 'Disconnected · reconnects when you use the page');
    if (!welcome.hidden) drawWelcome();
  }
  $('og-demo-run').onclick = () => {
    if (demoGuide?.busy || ['discussion', 'confirmation', 'running'].includes(demoGuide?.phase)) return;
    office.activeId = 'pm'; office._renderHeader(); office._renderChat();
    $('og-demo-run').disabled = true;
    if (!office.ws.send({ type: 'start_demo' })) {
      draw(); office._toast(text('连接已断开，请刷新页面。', 'Connection closed. Refresh the page.'));
    }
  };
  office.ws.addEventListener('demo_state', event => { demoGuide = event.detail; draw(); });
  office.ws.addEventListener('task_state', event => { busy = !!event.detail.busy; draw(); });
  function appendDemoMessage(message, role) {
    if (!website) return;
    office._hist('pm').push({ role, text: message.text, ts: message.ts, sessionId: message.sessionId, isDemoTranscript: true });
    office._saveHistories();
    if (office.activeId === 'pm') { office._renderChat(); office._renderHeader(); }
  }
  office.ws.addEventListener('demo_user_message', event => appendDemoMessage(event.detail, 'user'));
  office.ws.addEventListener('demo_transcript', event => appendDemoMessage({ ...event.detail,
    text: `**${office._name(event.detail.agentId)} · ${text('任务执行记录', 'Task execution record')}**\n\n${event.detail.text}` }, 'assistant'));
  office.ws.addEventListener('hosted_state', () => {
    const first = !website;
    website = true; connected = true; bar.hidden = false; document.body.classList.add('hosted-office');
    // The website only plays the Demo: typing to a teammate explains where real work happens instead.
    office._send = () => office._toast(text('网站只提供 Demo 演示。要让 AI 同事真正干活，请在自己电脑上运行本地版。',
      'This website only plays the Demo. To have AI teammates do real work, run the local version on your own computer.'));
    if (first) office._toggleConsole(true);
    draw();
    if (first) { let seen = null; try { seen = localStorage.getItem(welcomeKey); } catch { /* Show the card. */ } if (!seen) openWelcome(); }
    placeBoard();
    runDemoIfReady();
  });
  office.ws.addEventListener('disconnected', () => {
    if (!website) return;
    connected = false; busy = false; office.pending = {}; office.streamMsg = {};
    draw(); office._renderChat();
  });
  // The website drops connections idle for 15 minutes and restarts on each release; the local server can restart
  // too. Reconnect when the visitor returns instead of asking for a refresh.
  const reconnect = () => { if (!document.hidden) office.ws.connect(); };
  for (const name of ['pointermove', 'pointerdown', 'keydown', 'focus']) window.addEventListener(name, reconnect, { passive: true });
  document.addEventListener('visibilitychange', reconnect);
  window.addEventListener('office-language', draw);
}
