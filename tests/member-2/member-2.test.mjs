import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { before, describe, it } from 'node:test';

function loadConfig(filePath = '.env.dast') {
	const result = { ...process.env };
	if (!existsSync(filePath)) return result;

	for (const line of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
		const trimmed = line.trim();
		if (!trimmed || trimmed.startsWith('#')) continue;
		const separator = trimmed.indexOf('=');
		if (separator === -1) continue;
		const key = trimmed.slice(0, separator).trim();

		const value = trimmed
			.slice(separator + 1)
			.trim()
			.replace(/^(['"])(.*)\1$/, '$2');

		if (!result[key]) result[key] = value;
	}

	return result;
}

const config = loadConfig();
const baseUrl = (config.DAST_BASE_URL ?? 'http://localhost:8055').replace(/\/$/, '');
const postTitle = config.DAST_POST_TITLE ?? 'DAST sample post';

const expectedCollections = (config.DAST_TESTER_COLLECTIONS ?? '')
	.split(',')
	.map((collection) => collection.trim())
	.filter(Boolean)
	.sort();

function requireConfig(key) {
	assert.ok(config[key], `Thiếu cấu hình ${key} trong .env.dast hoặc biến môi trường.`);
	return config[key];
}

function bearer(token) {
	return { Authorization: `Bearer ${token}` };
}

async function request(path, options = {}) {
	const response = await fetch(`${baseUrl}${path}`, options);
	const text = await response.text();
	let body = null;

	try {
		body = text ? JSON.parse(text) : null;
	} catch {
		// Preserve non-JSON error bodies for disclosure checks.
	}

	return { response, body, text };
}

async function login(email, password) {
	const result = await request('/auth/login', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ email, password, mode: 'json' }),
	});

	return { ...result, token: result.body?.data?.access_token };
}

function assertNoSensitiveError(text) {
	for (const pattern of [
		/SQLSTATE/i,
		/syntax error at or near/i,
		/KnexTimeoutError/i,
		/node_modules\//i,
		/stack trace/i,
	]) {
		assert.ok(!pattern.test(text), `Response có dấu hiệu lộ lỗi nội bộ: ${pattern}`);
	}
}

describe('Kiểm thử Thành viên 2: phân quyền và truy vấn động', () => {
	let adminToken;
	let testerToken;

	before(async () => {
		const target = new URL(baseUrl);
		assert.ok(['localhost', '127.0.0.1', '::1'].includes(target.hostname), 'Chỉ cho phép chạy test trên localhost.');
		assert.ok(expectedCollections.length > 0, 'Cần khai báo DAST_TESTER_COLLECTIONS trong .env.dast.');

		const adminLogin = await login(requireConfig('ADMIN_EMAIL'), requireConfig('ADMIN_PASSWORD'));
		assert.equal(adminLogin.response.status, 200, 'Đăng nhập administrator thất bại.');
		assert.ok(adminLogin.token, 'Response đăng nhập admin thiếu access_token.');
		adminToken = adminLogin.token;

		const testerLogin = await login(requireConfig('DAST_TEST_EMAIL'), requireConfig('DAST_TEST_PASSWORD'));
		assert.equal(testerLogin.response.status, 200, 'Đăng nhập QA Tester thất bại.');
		assert.ok(testerLogin.token, 'Response đăng nhập QA Tester thiếu access_token.');
		testerToken = testerLogin.token;
	});

	it('AUTHZ-02: /collections chỉ liệt kê đúng các collection được cấp quyền', async () => {
		const adminResult = await request('/collections', { headers: bearer(adminToken) });
		assert.equal(adminResult.response.status, 200);
		assert.ok(Array.isArray(adminResult.body?.data));
		const minimumAdminCollections = Number(config.DAST_ADMIN_MIN_COLLECTIONS ?? 33);

		assert.ok(
			adminResult.body.data.length >= minimumAdminCollections,
			`Admin cần thấy ít nhất ${minimumAdminCollections} collections; thực tế ${adminResult.body.data.length}.`,
		);

		const testerResult = await request('/collections', { headers: bearer(testerToken) });
		assert.equal(testerResult.response.status, 200);
		const actualCollections = testerResult.body?.data?.map((item) => item.collection).sort();
		assert.deepEqual(actualCollections, expectedCollections);

		const anonymousResult = await request('/collections');

		assert.ok(
			[401, 403].includes(anonymousResult.response.status),
			`Request ẩn danh phải bị từ chối; nhận HTTP ${anonymousResult.response.status}.`,
		);
	});

	it('QUERY-01: bộ lọc hợp lệ chỉ trả về bài viết khớp tiêu đề', async () => {
		const params = new URLSearchParams({ 'filter[title][_eq]': postTitle });
		const { response, body } = await request(`/items/posts?${params}`, { headers: bearer(testerToken) });
		assert.equal(response.status, 200);
		assert.ok(Array.isArray(body?.data) && body.data.length > 0, 'Không tìm thấy bài viết fixture.');

		assert.ok(
			body.data.every((item) => item.title === postTitle),
			'Có item không khớp bộ lọc title.',
		);
	});

	it('QUERY-02: payload SQLi không mở rộng bộ lọc và không làm lộ lỗi nội bộ', async () => {
		const payload = "DAST harmless' OR '1'='1";
		const params = new URLSearchParams({ 'filter[title][_eq]': payload });
		const { response, body, text } = await request(`/items/posts?${params}`, { headers: bearer(testerToken) });
		assert.ok([200, 400].includes(response.status), `Kỳ vọng HTTP 200 hoặc 400; nhận ${response.status}.`);
		assertNoSensitiveError(text);

		if (response.status === 200) {
			assert.ok(Array.isArray(body?.data));

			assert.ok(
				body.data.every((item) => item.title === payload),
				'Payload đã làm bộ lọc trả về item không khớp.',
			);
		}
	});
});
