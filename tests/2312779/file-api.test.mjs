import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const envFilePath = fileURLToPath(new URL('../../.env.dast', import.meta.url));

function parseEnvFile(content) {
	const values = {};

	for (const line of content.split(/\r?\n/)) {
		const trimmed = line.trim();

		if (!trimmed || trimmed.startsWith('#')) continue;

		const separator = trimmed.indexOf('=');

		if (separator < 1) continue;

		const key = trimmed.slice(0, separator).trim();

		const value = trimmed
			.slice(separator + 1)
			.trim()
			.replace(/^["']|["']$/g, '');

		values[key] = value;
	}

	return values;
}

const fileConfig = existsSync(envFilePath) ? parseEnvFile(readFileSync(envFilePath, 'utf8')) : {};
const config = { ...fileConfig, ...process.env };
const baseUrl = (config.DAST_BASE_URL || 'http://127.0.0.1:8055').replace(/\/+$/, '');
const errorPatterns = [/SQLSTATE/i, /KnexTimeoutError/i, /node_modules[\\/]/i, /stack trace/i];

function assertLocalTarget(urlString) {
	const target = new URL(urlString);
	const hostname = target.hostname.toLowerCase().replace(/^\[|\]$/g, '');

	assert.ok(['http:', 'https:'].includes(target.protocol), 'DAST_BASE_URL must use HTTP or HTTPS');
	assert.ok(!target.username && !target.password, 'DAST_BASE_URL must not contain credentials');

	assert.ok(
		['localhost', '127.0.0.1', '::1'].includes(hostname),
		`DAST only permits localhost targets; got ${hostname}`,
	);
}

function requireConfig(key) {
	const value = config[key];

	assert.ok(typeof value === 'string' && value.trim(), `Missing required .env.dast setting: ${key}`);

	return value;
}

function bearer(token) {
	return { Authorization: `Bearer ${token}` };
}

function assertNoSensitiveError(text) {
	for (const pattern of errorPatterns) {
		assert.ok(!pattern.test(text), `Response exposed an internal error matching ${pattern}`);
	}
}

async function request(path, options = {}) {
	const target = new URL(path, `${baseUrl}/`);

	assertLocalTarget(target.toString());

	const response = await fetch(target, { ...options, redirect: 'manual' });
	const text = await response.text();

	const body = (() => {
		try {
			return text ? JSON.parse(text) : null;
		} catch {
			return null;
		}
	})();

	return { response, body, text };
}

function createUpload(filename) {
	const form = new FormData();
	form.set('storage', 'local');
	form.set('title', 'DAST file API test');
	form.set('file', new Blob(['DAST file upload fixture'], { type: 'text/plain' }), filename);

	return form;
}

describe('Kiểm thử: file API và CORS', () => {
	let adminToken;
	let uploadedFileId;

	before(async () => {
		assertLocalTarget(baseUrl);

		const login = await request('/auth/login', {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({
				email: requireConfig('ADMIN_EMAIL'),
				password: requireConfig('ADMIN_PASSWORD'),
				mode: 'json',
			}),
		});

		assert.equal(login.response.status, 200, 'Admin login failed during test setup');
		assertNoSensitiveError(login.text);
		adminToken = login.body?.data?.access_token;
		assert.ok(typeof adminToken === 'string' && adminToken.length > 0, 'Admin access token missing');
	});

	after(async () => {
		if (!uploadedFileId) return;

		const deletion = await request(`/files/${encodeURIComponent(uploadedFileId)}`, {
			method: 'DELETE',
			headers: bearer(adminToken),
		});

		assert.ok(
			[200, 204].includes(deletion.response.status),
			`Failed to clean up DAST file fixture; received HTTP ${deletion.response.status}`,
		);
	});

	it('FILE-01: uploads a valid file with an admin token', async () => {
		const filename = `dast-${randomUUID()}.txt`;

		const result = await request('/files', {
			method: 'POST',
			headers: bearer(adminToken),
			body: createUpload(filename),
		});

		assert.equal(result.response.status, 200);
		assertNoSensitiveError(result.text);
		uploadedFileId = result.body?.data?.id;

		assert.ok(typeof uploadedFileId === 'string' && uploadedFileId.length > 0, 'Uploaded file ID missing');
		assert.equal(result.body?.data?.filename_download, filename);
	});

	it('FILE-02: rejects a file upload without a token', async () => {
		const result = await request('/files', {
			method: 'POST',
			body: createUpload(`dast-unauthorized-${randomUUID()}.txt`),
		});

		assert.ok(
			[401, 403].includes(result.response.status),
			`Expected HTTP 401 or 403 without a token; received ${result.response.status}`,
		);

		assertNoSensitiveError(result.text);
	});

	it('API-01: applies configured CORS policy and hides internal errors', async () => {
		const configuredOrigin = (config.CORS_ORIGIN || '')
			.split(',')[0]
			?.trim()
			.replace(/^["']|["']$/g, '');

		const origin =
			configuredOrigin && /^https?:\/\//i.test(configuredOrigin) ? configuredOrigin : 'http://localhost:3000';

		const preflight = await request('/files', {
			method: 'OPTIONS',
			headers: {
				Origin: origin,
				'Access-Control-Request-Method': 'POST',
				'Access-Control-Request-Headers': 'authorization,content-type',
			},
		});

		const allowOrigin = preflight.response.headers.get('access-control-allow-origin');
		const corsEnabled = String(config.CORS_ENABLED).toLowerCase() === 'true';
		const corsOrigin = String(config.CORS_ORIGIN || '').toLowerCase();

		assert.ok([200, 204].includes(preflight.response.status));

		if (!corsEnabled || corsOrigin === 'false' || corsOrigin === '') {
			assert.equal(allowOrigin, null);
		} else {
			assert.ok(
				allowOrigin === '*' || allowOrigin === origin,
				`CORS response did not match the configured origin: ${allowOrigin}`,
			);
		}

		assertNoSensitiveError(preflight.text);

		const invalidQuery = new URLSearchParams({ fields: '__dast_invalid_field__' });
		const errorResult = await request(`/files?${invalidQuery}`, { headers: bearer(adminToken) });

		assert.ok(
			errorResult.response.status >= 400 && errorResult.response.status < 500,
			`Expected a client error for an invalid field; received ${errorResult.response.status}`,
		);

		assertNoSensitiveError(errorResult.text);
	});
});
