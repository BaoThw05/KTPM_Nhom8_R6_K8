import { randomBytes } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import process from 'node:process';

const envPath = '.env.dast';
let lines = (await readFile(envPath, 'utf8')).split(/\r?\n/);

function get(key) {
	const line = lines.find((entry) => entry.match(new RegExp(`^\\s*${key}=`)));
	return line
		?.split('=', 2)[1]
		?.trim()
		.replace(/^(['"])(.*)\1$/, '$2');
}

function set(key, value) {
	const index = lines.findIndex((entry) => entry.match(new RegExp(`^\\s*${key}=`)));
	if (index === -1) lines.push(`${key}=${value}`);
	else lines[index] = `${key}=${value}`;
}

async function save() {
	await writeFile(envPath, `${lines.join('\n').replace(/\n+$/, '')}\n`, 'utf8');
}

const baseUrl = (get('DAST_BASE_URL') || 'http://localhost:8056').replace(/\/$/, '');
const adminEmail = get('ADMIN_EMAIL');
const adminPassword = get('ADMIN_PASSWORD');
const testerEmail = get('DAST_TEST_EMAIL') || 'qa.tester@example.com';
let testerPassword = get('DAST_TEST_PASSWORD');
const testerTitle = get('DAST_POST_TITLE') || 'DAST sample post';

if (!adminEmail || !adminPassword || adminPassword.startsWith('thay-')) {
	throw new Error('Cần điền ADMIN_EMAIL và ADMIN_PASSWORD trong .env.dast.');
}

if (!testerPassword || testerPassword.startsWith('thay-')) {
	testerPassword = randomBytes(32).toString('base64url');
}

set('DAST_BASE_URL', baseUrl);
set('DAST_TEST_EMAIL', testerEmail);
set('DAST_TEST_PASSWORD', testerPassword);

async function request(path, { token, method = 'GET', body } = {}) {
	const response = await fetch(`${baseUrl}${path}`, {
		method,
		headers: {
			...(token ? { Authorization: `Bearer ${token}` } : {}),
			...(body ? { 'Content-Type': 'application/json' } : {}),
		},
		...(body ? { body: JSON.stringify(body) } : {}),
	});

	const text = await response.text();
	let payload = null;

	try {
		payload = text ? JSON.parse(text) : null;
	} catch {
		// Keep the status as the useful part of non-JSON API errors.
	}

	if (!response.ok) {
		throw new Error(`${method} ${path} trả HTTP ${response.status}.`);
	}

	return payload;
}

async function login(email, password) {
	return (await request('/auth/login', { method: 'POST', body: { email, password, mode: 'json' } })).data.access_token;
}

const adminToken = await login(adminEmail, adminPassword);
await request('/roles?limit=1', { token: adminToken });

const collection = 'posts';
const titleQuery = new URLSearchParams({ 'filter[title][_eq]': testerTitle, limit: '1' });
const fixtures = await request(`/items/${collection}?${titleQuery}`, { token: adminToken });

if (fixtures.data.length === 0) {
	await request(`/items/${collection}`, {
		token: adminToken,
		method: 'POST',
		body: {
			title: testerTitle,
			slug: 'dast-sample-post',
			content: 'Fixture for the Member 2 dynamic query tests.',
		},
	});
}

const policyName = 'Member 2 QA Read Policy';
const policyQuery = new URLSearchParams({ 'filter[name][_eq]': policyName, limit: '1' });
const policies = await request(`/policies?${policyQuery}`, { token: adminToken });

const policy =
	policies.data[0] ??
	(
		await request('/policies', {
			token: adminToken,
			method: 'POST',
			body: { name: policyName, icon: 'verified_user', admin_access: false, app_access: false },
		})
	).data;

const roleName = 'Member 2 QA Tester';
const roleQuery = new URLSearchParams({ 'filter[name][_eq]': roleName, limit: '1' });
const roles = await request(`/roles?${roleQuery}`, { token: adminToken });

const role =
	roles.data[0] ??
	(
		await request('/roles', {
			token: adminToken,
			method: 'POST',
			body: { name: roleName, icon: 'verified_user' },
		})
	).data;

const accessQuery = new URLSearchParams({ 'filter[role][_eq]': role.id, 'filter[policy][_eq]': policy.id, limit: '1' });
const accesses = await request(`/access?${accessQuery}`, { token: adminToken });

if (accesses.data.length === 0) {
	await request('/access', { token: adminToken, method: 'POST', body: { role: role.id, policy: policy.id } });
}

for (const permittedCollection of ['posts', 'directus_collections']) {
	const permissionQuery = new URLSearchParams({
		'filter[policy][_eq]': policy.id,
		'filter[collection][_eq]': permittedCollection,
		'filter[action][_eq]': 'read',
		limit: '1',
	});

	const permissions = await request(`/permissions?${permissionQuery}`, { token: adminToken });

	if (permissions.data.length === 0) {
		await request('/permissions', {
			token: adminToken,
			method: 'POST',
			body: { policy: policy.id, collection: permittedCollection, action: 'read', permissions: {}, fields: ['*'] },
		});
	}
}

const userQuery = new URLSearchParams({ 'filter[email][_eq]': testerEmail, limit: '1' });
const users = await request(`/users?${userQuery}`, { token: adminToken });

if (users.data[0]) {
	await request(`/users/${users.data[0].id}`, {
		token: adminToken,
		method: 'PATCH',
		body: { role: role.id, password: testerPassword, status: 'active' },
	});
} else {
	await request('/users', {
		token: adminToken,
		method: 'POST',
		body: {
			email: testerEmail,
			password: testerPassword,
			role: role.id,
			status: 'active',
			first_name: 'QA',
			last_name: 'Tester',
		},
	});
}

const testerToken = await login(testerEmail, testerPassword);
const visibleCollections = await request('/collections', { token: testerToken });
const actualCollections = visibleCollections.data.map(({ collection: name }) => name).sort();
set('DAST_TESTER_COLLECTIONS', actualCollections.join(','));
await save();

process.stdout.write(`Đã tạo hoặc xác nhận tài khoản QA ${testerEmail}, fixture posts và quyền đọc giới hạn.\n`);
process.stdout.write(`Danh sách /collections hiện thấy: ${actualCollections.join(',')}\n`);
process.stdout.write('Thông tin đăng nhập QA được lưu trong .env.dast; không có mật khẩu hoặc token nào được in ra.\n');
