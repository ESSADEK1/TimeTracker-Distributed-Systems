import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE = __ENV.BASE_URL || 'http://api:8080';

export const options = {
  stages: [
    { duration: '10s', target: 10 },
    { duration: '30s', target: 10 },
    { duration: '10s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500'],
  },
};

export default function () {
  const health = http.get(`${BASE}/api/health`);
  check(health, { 'health is 200': (r) => r.status === 200 });

  const plans = http.get(`${BASE}/api/plans`);
  check(plans, { 'plans is 200': (r) => r.status === 200 });

  sleep(0.1);
}