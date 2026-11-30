import { randomUUID } from 'node:crypto';
import { sandbox } from '@directus/sandbox';
import {
	createDirectus,
	deleteFile,
	type DirectusClient,
	readAssetArrayBuffer,
	readFile,
	readFiles,
	rest,
	type RestClient,
	staticToken,
	uploadFiles,
} from '@directus/sdk';
import { database } from '@utils/constants.js';
import { getUID } from '@utils/getUID.js';
import { sandboxPort } from '@utils/sandbox-port.js';
import { useSandbox } from '@utils/sandbox.js';
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest';
import { LICENSE_KEYS } from '../../license/__fixtures__/licenses.js';

let directus: Awaited<ReturnType<typeof sandbox>>;
let api: DirectusClient<unknown> & RestClient<unknown>;
let apiUrl: string;

const uploadedIds: string[] = [];

async function findFileByDownloadName(filenameDownload: string) {
	const [file] = await api.request<{ id: string }[]>(
		readFiles({
			filter: { filename_download: { _eq: filenameDownload } },
			fields: ['id'],
			limit: 1,
		}),
	);

	return file;
}

beforeAll(async () => {
	directus = await useSandbox(database, {
		dev: false,
		watch: false,
		port: sandboxPort(0),
		inspect: false,
		prefix: `files-security-${getUID()}`,
		env: {
			CORS_ENABLED: 'true',
			CORS_ORIGIN: 'https://allowed.example',
			DB_FILENAME: `directus_test_${getUID()}.db`,
			LICENSE_KEY: LICENSE_KEYS.UNLIMITED,
			NODE_ENV: 'production',
		},
		docker: { keep: false },
		extras: { license: true },
		cache: false,
		knex: true,
	});

	apiUrl = `http://127.0.0.1:${directus.apis[0].port}`;
	api = createDirectus<unknown>(apiUrl).with(rest()).with(staticToken('admin'));
});

afterEach(async () => {
	while (uploadedIds.length > 0) {
		await api.request(deleteFile(uploadedIds.pop()!)).catch(() => {});
	}
});

afterAll(async () => {
	await directus?.stop();
});

describe('FILE/API security checks', () => {
	test('FILE-01: uploads a valid file and preserves its content', async () => {
		const filename = `file-01-${randomUUID()}.txt`;
		const content = Buffer.from('FILE-01 upload verification');
		const form = new FormData();
		form.set('storage', 'local');
		form.set('file', new Blob([content], { type: 'application/octet-stream' }), filename);

		const uploaded = await api.request<{ id: string }>(uploadFiles(form));
		uploadedIds.push(uploaded.id);
		expect(uploaded.id).toMatch(/^[0-9a-f-]+$/i);

		const metadata = await api.request<{ filename_download: string; storage: string; type: string }>(
			readFile(uploaded.id),
		);

		const downloaded = await api.request(readAssetArrayBuffer(uploaded.id));

		expect(metadata).toMatchObject({ filename_download: filename, storage: 'local', type: 'application/octet-stream' });
		expect(Buffer.from(downloaded)).toEqual(content);
	});

	test('FILE-02: rejects a file upload without a token and creates no file record', async () => {
		const filename = `file-02-${randomUUID()}.txt`;
		const form = new FormData();
		form.set('storage', 'local');
		form.set('file', new Blob([Buffer.from('unauthenticated upload')], { type: 'text/plain' }), filename);

		const response = await fetch(`${apiUrl}/files`, { method: 'POST', body: form });
		const responseBody = await response.text();
		const file = await findFileByDownloadName(filename);

		if (file) uploadedIds.push(file.id);

		expect([401, 403]).toContain(response.status);
		expect(responseBody).not.toMatch(/stack|node_modules|[A-Z]:\\/i);
		expect(file).toBeUndefined();
	});

	test('API-01: applies CORS policy and does not expose internals in error responses', async () => {
		const allowedOrigin = 'https://allowed.example';
		const deniedOrigin = 'https://denied.example';

		const preflightHeaders = {
			'Access-Control-Request-Method': 'GET',
			'Access-Control-Request-Headers': 'authorization,content-type',
		};

		const allowedResponse = await fetch(`${apiUrl}/server/ping`, {
			method: 'OPTIONS',
			headers: { Origin: allowedOrigin, ...preflightHeaders },
		});

		expect(allowedResponse.status).toBe(204);
		expect(allowedResponse.headers.get('access-control-allow-origin')).toBe(allowedOrigin);
		expect(allowedResponse.headers.get('access-control-allow-methods')).toContain('GET');
		expect(allowedResponse.headers.get('access-control-allow-headers')?.toLowerCase()).toContain('authorization');
		expect(allowedResponse.headers.get('access-control-allow-headers')?.toLowerCase()).toContain('content-type');

		const deniedResponse = await fetch(`${apiUrl}/server/ping`, {
			method: 'OPTIONS',
			headers: { Origin: deniedOrigin, ...preflightHeaders },
		});

		expect(deniedResponse.headers.get('access-control-allow-origin')).not.toBe(deniedOrigin);

		const errorResponse = await fetch(`${apiUrl}/files`, {
			method: 'POST',
			headers: { Origin: allowedOrigin },
		});

		const errorBody = await errorResponse.text();

		expect([400, 401, 403]).toContain(errorResponse.status);
		expect(errorResponse.headers.get('access-control-allow-origin')).toBe(allowedOrigin);
		expect(errorBody).not.toMatch(/stack|node_modules|[A-Z]:\\/i);
	});
});
