import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { before, describe, it } from 'node:test';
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

function assertLocalTarget(urlString) {
	const parsed = new URL(urlString);
	const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
	const allowedHosts = new Set(['localhost', '127.0.0.1', '::1']);

	assert.ok(['http:', 'https:'].includes(parsed.protocol), 'DAST_BASE_URL must use HTTP or HTTPS');
	assert.ok(!parsed.username && !parsed.password, 'DAST_BASE_URL must not contain credentials');
	assert.ok(allowedHosts.has(hostname), `[SAFETY ABORT] DAST only permits localhost targets; got ${hostname}`);
}

function requireConfig(key) {
	const value = config[key];

	assert.ok(typeof value === 'string' && value.trim(), `Missing required .env.dast setting: ${key}`);

	return value;
}

function bearer(token) {
	return { Authorization: `Bearer ${token}` };
}

function dataOf(body) {
	return body?.data;
}

function tokenOf(body) {
	return dataOf(body)?.access_token;
}

function assertNoSensitiveError(rawText) {
	const forbiddenPatterns = [
		/SQLSTATE/i,
		/syntax error at or near/i,
		/KnexTimeoutError/i,
		/at Function\./i,
		/node_modules\//i,
		/stack trace/i,
	];

	for (const pattern of forbiddenPatterns) {
		assert.ok(!pattern.test(rawText), `Response exposed an internal error matching ${pattern}`);
	}
}

async function requestJson(path, options = {}) {
	const target = new URL(path, `${baseUrl}/`);

	assertLocalTarget(target.toString());

	const response = await fetch(target, { ...options, redirect: 'manual' });
	const text = await response.text();
	let body;

	try {
		body = text ? JSON.parse(text) : null;
	} catch {
		body = null;
	}

	return { response, body, text };
}

async function login(email, password) {
	return requestJson('/auth/login', {
		method: 'POST',
		headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ email, password, mode: 'json' }),
	});
}

async function assertDenied(path, headers = {}) {
	const result = await requestJson(path, { headers });

	assert.ok(
		[401, 403].includes(result.response.status),
		`Expected HTTP 401 or 403 for ${path}; received ${result.response.status}`,
	);

	assertNoSensitiveError(result.text);

	return result;
}

describe('Directus DAST — Authentication and identity', () => {
	let adminToken;
	let testerToken;

	before(async () => {
		assertLocalTarget(baseUrl);

		const adminLogin = await login(requireConfig('ADMIN_EMAIL'), requireConfig('ADMIN_PASSWORD'));
		assert.equal(adminLogin.response.status, 200, 'Admin login failed during test setup');
		assertNoSensitiveError(adminLogin.text);
		adminToken = tokenOf(adminLogin.body);
		assert.ok(typeof adminToken === 'string' && adminToken.length > 0, 'Admin access token missing');

		const testerLogin = await login(requireConfig('DAST_TEST_EMAIL'), requireConfig('DAST_TEST_PASSWORD'));
		assert.equal(testerLogin.response.status, 200, 'Tester login failed during test setup');
		assertNoSensitiveError(testerLogin.text);
		testerToken = tokenOf(testerLogin.body);
		assert.ok(typeof testerToken === 'string' && testerToken.length > 0, 'Tester access token missing');
	});

	it('AUTH-01: accepts valid credentials and returns an access token', async () => {
		const result = await login(requireConfig('ADMIN_EMAIL'), requireConfig('ADMIN_PASSWORD'));

		assert.equal(result.response.status, 200);
		assert.ok(typeof tokenOf(result.body) === 'string' && tokenOf(result.body).length > 0);
		assertNoSensitiveError(result.text);
	});

	it('AUTH-02: rejects a wrong password without returning a token or internal error details', async () => {
		const wrongPassword = `invalid-${randomUUID()}`;

		const result = await login(requireConfig('DAST_TEST_EMAIL'), wrongPassword);

		assert.equal(result.response.status, 401);
		assert.equal(tokenOf(result.body), undefined);
		assertNoSensitiveError(result.text);
	});

	it('AUTHZ-01: returns matching profiles and denies missing, forged, or configured expired tokens', async () => {
		const validUsers = [
			{ email: requireConfig('ADMIN_EMAIL'), token: adminToken },
			{ email: requireConfig('DAST_TEST_EMAIL'), token: testerToken, allowIdOnly: true },
		];

		for (const user of validUsers) {
			const result = await requestJson('/users/me', { headers: bearer(user.token) });
			const profile = dataOf(result.body);

			assert.equal(result.response.status, 200);
			assert.ok(profile && typeof profile === 'object');

			if (profile.email === undefined && user.allowIdOnly) {
				assert.ok(profile.id, 'QA profile must include an ID when field permissions hide the email');
			} else {
				assert.equal(profile.email, user.email);
			}

			assertNoSensitiveError(result.text);
		}

		await assertDenied('/users/me');
		await assertDenied('/users/me', bearer(`invalid.${randomUUID()}.signature`));

		if (config.DAST_EXPIRED_TOKEN) {
			await assertDenied('/users/me', bearer(config.DAST_EXPIRED_TOKEN));
		}
	});
});
