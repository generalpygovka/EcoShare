import http from 'k6/http';
import { check, fail, sleep } from 'k6';

// Deliberately local: this lab scenario must not load-test a remote deployment.
const base = 'http://127.0.0.1:3000/api';

export const options = {
  vus: 50,
  duration: '30s',
  summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],
  thresholds: {
    'http_req_duration{route:feed}': ['p(95)<=2000'],
    'http_req_duration{route:search}': ['p(95)<=2000'],
    http_req_failed: ['rate==0'],
    checks: ['rate==1'],
  },
};

export function setup() {
  const response = http.post(`${base}/auth/login`, JSON.stringify({
    email: 'other@edu.kpi.ua',
    password: 'EcoShareDemo123!',
  }), { headers: { 'Content-Type': 'application/json' }, tags: { route: 'login' } });

  if (response.status !== 200) fail(`Demo login failed: HTTP ${response.status}`);
  const token = response.json('accessToken');
  if (typeof token !== 'string' || !token) fail('Missing access token');
  return { token };
}

export default function ({ token }) {
  const headers = { Authorization: `Bearer ${token}` };
  const feed = http.get(`${base}/listings`, { headers, tags: { route: 'feed' } });
  const search = http.get(`${base}/listings?search=${encodeURIComponent('дриль')}`, {
    headers, tags: { route: 'search' },
  });
  check(feed, { 'feed returns 200': (r) => r.status === 200 });
  check(search, { 'search returns 200': (r) => r.status === 200 });
  sleep(1);
}

export function handleSummary(data) {
  const lines = ['EcoShare: 50 VUs, 30 seconds, one shared demo session; durations in ms.'];
  for (const route of ['feed', 'search']) {
    const metric = data.metrics[`http_req_duration{route:${route}}`];
    lines.push(`${route}: ${JSON.stringify(metric)}`);
  }
  lines.push(`checks: ${JSON.stringify(data.metrics.checks)}`);
  lines.push(`http_req_failed: ${JSON.stringify(data.metrics.http_req_failed)}`);
  lines.push(`http_reqs: ${JSON.stringify(data.metrics.http_reqs)}`);
  return {
    stdout: lines.join('\n') + '\n',
    [__ENV.SUMMARY_PATH || 'load-feed-summary.json']: JSON.stringify(data, null, 2),
  };
}
