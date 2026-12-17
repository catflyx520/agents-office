const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { buildDelegationEvents, buildCompleteEvent } = require('./animController');
const { getShopDemo } = require('./demoShop');

// The public website only plays the scripted shop Demo: no AI provider, no visitor files, nothing kept.
// Real AI teammates run in the local version (server/index.js) on the owner's own computer.
const DEFAULT_AGENTS = [
  { id: 'pm', name: 'PM', emoji: '🧑‍💼', role: 'Project Manager', accent: '#ff8c42' },
  { id: 'backend-dev', name: 'Backend', emoji: '💻', role: 'Backend Developer', accent: '#5fb0b7' },
  { id: 'frontend-dev', name: 'Frontend', emoji: '🧑‍🎨', role: 'Frontend Developer', accent: '#cf86ae' },
  { id: 'app-dev', name: 'Mobile', emoji: '📱', role: 'App Developer', accent: '#8eaa66' },
];
const defaultAgents = () => DEFAULT_AGENTS.map(agent => ({ ...agent, sessionId: null }));

function createTask(send, request, { demoDelay = 140 } = {}) {
  const language = request.language === 'zh' ? 'zh' : 'en';
  const say = (zh, en) => language === 'zh' ? zh : en;
  const script = getShopDemo(language);
  const controller = new AbortController(), { signal } = controller;
  const progress = { id: randomUUID(), phase: 'idle', step: 0, completed: [] };
  const sessionId = agentId => `demo-${progress.id}-${agentId}`;
  const pause = () => delay(demoDelay * 6, undefined, { signal });
  const log = (text, agentId) => send({ type: 'log', ts: Date.now(), agentId,
    agent: DEFAULT_AGENTS.find(agent => agent.id === agentId)?.name || 'Office', text });
  const demoState = (busy = true) => send({ type: 'demo_state', phase: progress.phase, busy, step: progress.step,
    totalRounds: script.rounds.length, completedAgents: progress.completed });
  const showUser = text => send({ type: 'demo_user_message', agentId: 'pm', ts: Date.now(), sessionId: sessionId('pm'),
    text: `${script.sample}\n\n**${script.userLabel}**\n\n${text}` });
  async function show(agentId, content, { complete = false, keepWorking = false } = {}) {
    const text = `${script.sample}\n\n${content}`;
    send({ type: 'agent_status', agentId, status: 'working' });
    for (const part of text.match(/[\s\S]{1,180}/gu) || [text]) {
      await delay(demoDelay, undefined, { signal });
      send({ type: 'chat_chunk', agentId, text: part, done: false });
    }
    send({ type: 'chat_chunk', agentId, text: '', done: true, sessionId: sessionId(agentId) });
    if (agentId !== 'pm') send({ type: 'demo_transcript', agentId, text, ts: Date.now(), sessionId: sessionId('pm') });
    if (complete) send(buildCompleteEvent(agentId, 'Demo sample'));
    else if (!keepWorking) send({ type: 'agent_status', agentId, status: 'idle' });
  }
  async function play() {
    progress.phase = 'discussion';
    for (const task of script.tasks) send({ type: 'agent_status', agentId: task.agent, status: 'idle' });
    demoState();
    showUser(script.initialRequest);
    await pause();
    await show('pm', script.intro);
    for (const round of script.rounds) {
      await pause(); showUser(round.reply); await pause();
      await show('pm', round.pm);
      progress.step += 1; demoState();
    }
    progress.phase = 'confirmation'; demoState();
    await show('pm', `${script.plan}\n\n${script.tasks.map(task => `**${task.id}**\n${task.task}`).join('\n\n')}`);
    await pause(); showUser(script.confirmationReply); await pause();
    progress.phase = 'running'; demoState();
    await show('pm', script.assignment);
    for (const event of buildDelegationEvents(script.tasks)) send(event);
    send({ type: 'agent_status', agentId: 'pm', status: 'idle' });
    log(say('【Demo】剧情中的用户已确认，三个任务同时派发。', '[Demo] The sample user approved; all three assignments dispatched.'));
    await Promise.all(script.tasks.map(async task => {
      for (const update of task.updates) {
        log(`${script.sample}\n${update}`, task.agent);
        await show(task.agent, update, { keepWorking: true });
      }
      await show(task.agent, task.summary, { complete: true });
      progress.completed.push(task.agent);
      log(`${script.sample}\n${task.summary}`, task.agent);
      demoState();
    }));
    log(say('【Demo】三份成员总结齐全，PM 开始整体总结。', '[Demo] All three reports received. PM is preparing the final summary.'));
    await show('pm', script.finalSummary, { complete: true });
    progress.phase = 'complete';
  }
  async function run() {
    send({ type: 'task_state', busy: true });
    try { await play(); }
    catch (error) { if (!signal.aborted) throw error; }
    finally {
      if (signal.aborted) {
        progress.phase = 'cancelled';
        for (const agent of DEFAULT_AGENTS) {
          send({ type: 'chat_chunk', agentId: agent.id, text: '', done: true });
          send({ type: 'agent_status', agentId: agent.id, status: 'idle' });
        }
      }
      demoState(false);
    }
  }
  return { run, cancel: () => controller.abort() };
}

module.exports = { createTask, defaultAgents, DEFAULT_AGENTS };
