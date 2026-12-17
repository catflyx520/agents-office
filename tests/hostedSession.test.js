const { createSession } = require('../server/hostedSession');

test('the website session only plays the Demo and rejects AI chat, plans, compaction and sign-in', async () => {
  const events = [];
  const session = createSession(event => events.push(event), { demoDelay: 0 });
  expect(events[0]).toMatchObject({ type: 'office_bootstrap', browserOwned: true });
  for (const type of ['chat', 'confirm_plan', 'compact', 'start_login', 'submit_login_code']) {
    await session.receive({ type, agentId: 'backend-dev', message: 'hello', language: 'en' });
  }
  const errors = events.filter(event => event.type === 'error');
  expect(errors).toHaveLength(5);
  expect(errors.every(event => event.message.includes('only plays the Demo'))).toBe(true);
  await session.receive({ type: 'set_mode', mode: 'confirm' }); // browser-only settings are ignored
  expect(events.filter(event => event.type === 'error')).toHaveLength(5);
  await session.close();
});

test('cancel stops a running Demo and leaves every teammate idle', async () => {
  const events = [];
  const session = createSession(event => events.push(event), { demoDelay: 5 });
  const running = session.receive({ type: 'start_demo', language: 'zh' });
  await new Promise(resolve => setTimeout(resolve, 30));
  await session.receive({ type: 'cancel' });
  await running;
  expect(events.filter(event => event.type === 'demo_state').at(-1)).toMatchObject({ phase: 'cancelled', busy: false });
  expect(events.at(-1)).toMatchObject({ type: 'task_state', busy: false });
  for (const id of ['pm', 'backend-dev', 'frontend-dev', 'app-dev']) {
    expect(events.filter(event => event.type === 'agent_status' && event.agentId === id).at(-1).status).toBe('idle');
  }
  await session.close();
});
