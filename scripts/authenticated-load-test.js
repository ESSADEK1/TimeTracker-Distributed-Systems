import http from 'k6/http';
import { check, sleep } from 'k6';

const BASE_URL = __ENV.BASE_URL;
const ACCESS = __ENV.TT_ACCESS_COOKIE;
const WS = encodeURIComponent(__ENV.TT_WORKSPACE_ID);

export const options = {
    stages: [
        { duration: '30s', target: 5 },
        { duration: '30s', target: 10 },
        { duration: '30s', target: 15 },
        { duration: '15s', target: 0 },
    ],
    thresholds: {
        http_req_failed: ['rate<0.05'],
        http_req_duration: ['p(95)<1000'],
    },
};

const headers = {
    headers: {
        Cookie: `tt_access=${ACCESS}`,
    },
};

export default function () {
    const endpoints = [
        '/api/me',
        '/api/workspaces',
        '/api/timer',
        `/api/w/${WS}/`,
        `/api/w/${WS}/dashboard`,
        `/api/w/${WS}/projects`,
        `/api/w/${WS}/tasks`,
        `/api/w/${WS}/time-entries`,
        `/api/w/${WS}/reports/summary`,
        `/api/w/${WS}/distributed-report`,
    ];

    for (const endpoint of endpoints) {
        const response = http.get(`${BASE_URL}${endpoint}`, headers);

        check(response, {
            [`${endpoint} returns 2xx`]: (r) =>
                r.status >= 200 && r.status < 300,
        });
    }

    sleep(1);
}
