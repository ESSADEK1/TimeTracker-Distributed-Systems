import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  stages: [
    { duration: '30s', target: 5 },
    { duration: '30s', target: 10 },
    { duration: '30s', target: 20 },
    { duration: '15s', target: 0 },
  ],
  thresholds: {
    http_req_failed: ['rate<0.05'],
    http_req_duration: ['p(95)<500'],
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://localhost:9090';

export default function () {
  const endpoints = [
    '/api/health',
    '/api/plans',
    '/api/auth/csrf',
  ];

  for (const endpoint of endpoints) {
    const response = http.get(`${BASE_URL}${endpoint}`);

    check(response, {
      [`${endpoint} returns 2xx`]: (r) =>
        r.status >= 200 && r.status < 300,
    });
  }

  sleep(1);
}
