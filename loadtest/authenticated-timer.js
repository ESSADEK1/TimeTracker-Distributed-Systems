import http from 'k6/http';
import { check, sleep } from 'k6';

const base = (__ENV.BASE_URL || 'http://localhost:9090').replace(/\/$/, '');
const password = __ENV.TEST_PASSWORD || '';
const runId = __ENV.RUN_ID || String(Date.now());
const vus = Number(__ENV.VUS || 10);
export const options = { vus, duration: __ENV.DURATION || '60s', thresholds: { http_req_failed: ['rate<0.02'], http_req_duration: ['p(95)<1500'] } };

// Pre-create one isolated account/workspace per VU so a user's single running timer
// is not contended by parallel virtual users. Provisioning occurs in setup, outside
// the measured duration. Increase AUTH_RATE_LIMIT_PER_MINUTE for controlled runs.
export function setup() {
  if (!password) throw new Error('Set TEST_PASSWORD through the environment; it is never written to the repository.');
  const count = vus;
  const accounts = [];
  for (let i = 1; i <= count; i++) {
    const csrf = http.get(`${base}/api/auth/csrf`);
    if (csrf.status !== 200) throw new Error(`CSRF bootstrap failed: ${csrf.status}`);
    const token = csrf.json('csrfToken');
    const email = `k6-${runId}-${i}@example.test`;
    const res = http.post(`${base}/api/auth/register`, JSON.stringify({ name: `k6 VU ${i}`, email, password, company: `k6-${runId}-${i}` }), { headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token } });
    if (res.status !== 201 && res.status !== 200) throw new Error(`Provision ${email} failed (${res.status}): ${res.body}`);
    const ws = http.get(`${base}/api/workspaces`);
    const workspaceId = ws.json('workspaces.0.id');
    if (!workspaceId) throw new Error(`Workspace missing for ${email}`);
    accounts.push({ email, workspaceId });
  }
  return { accounts };
}

let loggedIn = false;
let csrfToken = '';
let reported = 0;

// Print only the first 3 unexpected responses of each virtual user, to keep the output readable.
function note(name, res) {
  if (res.status >= 400 && reported < 3) {
    reported++;
    console.error(`VU ${__VU}: ${name} -> HTTP ${res.status} ${String(res.body).slice(0, 160)}`);
  }
}

export default function (data) {
  const account = data.accounts[__VU - 1];
  if (!loggedIn) {
    const csrf = http.get(`${base}/api/auth/csrf`);
    csrfToken = csrf.json('csrfToken');
    const login = http.post(`${base}/api/auth/login`, JSON.stringify({ email: account.email, password }), { headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken } });
    check(login, { 'login accepted': r => r.status === 200 });
    note('login', login);
    loggedIn = login.status === 200;
    if (!loggedIn) return;
  }
  const ws = account.workspaceId;
  const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken };
  const start = http.post(`${base}/api/w/${ws}/timer/start`, JSON.stringify({ description: `load-${runId}-${__VU}` }), { headers });
  check(start, { 'timer start accepted': r => r.status === 201 });
  note('timer start', start);
  if (start.status === 201) {
    sleep(1);
    const stop = http.post(`${base}/api/w/${ws}/timer/stop`, '{}', { headers });
    check(stop, { 'timer stop returned entry': r => r.status === 200 && !!r.json('entry.id') });
    note('timer stop', stop);
  }
  const list = http.get(`${base}/api/w/${ws}/time-entries?userId=me`);
  check(list, { 'entries listed': r => r.status === 200 });
  note('entries list', list);
  sleep(0.25);
}