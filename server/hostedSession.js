const { createTask, defaultAgents, DEFAULT_AGENTS } = require('./officeTask');

// One visitor connection on the public website. It plays the scripted Demo and nothing else:
// AI chat, sign-in and project files belong to the local version (server/index.js).
const DEMO_ONLY = ['chat', 'confirm_plan', 'compact', 'start_login', 'submit_login_code'];
function createSession(send, options = {}) {
  let task = null, running = null, closed = false;
  const reject = (msg, zh, en) => send({ type: 'error', message: msg.language === 'zh' ? zh : en, agentId: msg.agentId });
  async function receive(msg) {
    if (closed || !msg || typeof msg !== 'object') return;
    if (msg.type === 'cancel') { task?.cancel(); return; }
    if (DEMO_ONLY.includes(msg.type)) {
      return reject(msg, '网站只提供 Demo 演示，点击「开始商城示例」观看。要让 AI 同事真正干活，请在自己电脑上运行本地版（npm start）。',
        'This website only plays the Demo. Click Start shop sample to watch. To have AI teammates do real work, run the local version on your own computer (npm start).');
    }
    if (msg.type !== 'start_demo') return; // Settings stay in the browser.
    if (task) return reject(msg, '请等待当前演示结束，或先取消。', 'Wait for the current demo to finish, or cancel it first.');
    const current = task = createTask(send, msg, options);
    try { running = current.run(); await running; }
    catch { reject(msg, '演示未能完成，请重试。', 'The demo could not finish. Please retry.'); }
    finally {
      if (task === current) { task = null; running = null; }
      send({ type: 'task_state', busy: false });
    }
  }
  send({ type: 'office_bootstrap', agents: defaultAgents(), browserOwned: true });
  return { receive,
    async close() {
      closed = true; task?.cancel();
      if (running) await running.catch(() => {});
    },
  };
}
module.exports = { createSession, DEFAULT_AGENTS };
