import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Store } from './store.js';
import { dispatchTool, getTool } from './tools/index.js';
import { getToolsCatalog } from './registry.js';
import { parseJsonBody, validateEnvelope } from './validate.js';
import { ok, err, toErrorEnvelope, invalidRequest } from './errors.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const ACTION_LOG_PATH = path.join(ROOT, 'actions_log.jsonl');
const PORT = Number(process.env.PORT || 8000);
const MAX_BODY_BYTES = 1024 * 1024; // 1 MiB

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      if (tooLarge) return;
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        tooLarge = true;
        req.resume(); // drain so we can still send a JSON error response
        reject(invalidRequest('Request body is too large.'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) return;
      resolve(chunks.length === 0 ? '' : Buffer.concat(chunks).toString('utf8'));
    });
    req.on('error', (e) => {
      if (!tooLarge) reject(e);
    });
  });
}

function notFoundRoute() {
  return err('invalid_request', 'Route not found.');
}

export function createAppServer(store) {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      const method = (req.method || 'GET').toUpperCase();
      const pathname = url.pathname;

      if (method === 'GET' && pathname === '/health') {
        return sendJson(res, 200, { ok: true, service: 'alcovia-tool-layer', now: store.nowIso });
      }

      if (method === 'GET' && pathname === '/tools') {
        return sendJson(res, 200, getToolsCatalog());
      }

      if (method === 'POST' && pathname === '/reset') {
        // Ignore body (but consume it to avoid socket issues)
        try { await readBody(req); } catch { /* ignore */ }
        const data = await store.resetAll();
        return sendJson(res, 200, ok(data));
      }

      if (method === 'POST' && pathname.startsWith('/tools/')) {
        let toolName;
        try {
          toolName = decodeURIComponent(pathname.slice('/tools/'.length)).trim();
        } catch {
          return sendJson(res, 400, err('invalid_request', 'Tool name is not valid.'));
        }
        let raw;
        try {
          raw = await readBody(req);
        } catch (e) {
          const payload = toErrorEnvelope(e);
          return sendJson(res, 400, payload);
        }

        let body;
        try {
          body = parseJsonBody(raw);
        } catch (e) {
          const payload = toErrorEnvelope(e);
          return sendJson(res, 400, payload);
        }

        let envelope;
        try {
          envelope = validateEnvelope(body);
        } catch (e) {
          const payload = toErrorEnvelope(e);
          return sendJson(res, 400, payload);
        }

        // Unknown tool -> invalid_request (404 with envelope is acceptable per docs)
        if (!getTool(toolName)) {
          return sendJson(res, 404, err('invalid_request', `Unknown tool: ${toolName}`));
        }

        try {
          const data = await dispatchTool(store, toolName, envelope);
          return sendJson(res, 200, ok(data));
        } catch (e) {
          const payload = toErrorEnvelope(e);
          // Domain errors use 200 with envelope; but toErrorEnvelope doesn't tell us.
          // Use 200 for ToolError, 400 for malformed/unexpected.
          const status = e && e.name === 'ToolError' ? 200 : 400;
          return sendJson(res, status, payload);
        }
      }

      if (method === 'POST' && pathname === '/tools') {
        return sendJson(res, 400, err('invalid_request', 'Tool name is required in the path: POST /tools/<tool_name>'));
      }

      return sendJson(res, 404, notFoundRoute());
    } catch (e) {
      return sendJson(res, 500, err('invalid_request', 'Could not process the request.'));
    }
  });
}

async function main() {
  const store = new Store({ dataDir: DATA_DIR, actionLogPath: ACTION_LOG_PATH });
  await store.init();
  const server = createAppServer(store);
  server.listen(PORT, () => {
    console.log(`Alcovia tool layer listening on http://localhost:${PORT}`);
    console.log(`Data dir: ${DATA_DIR}`);
    console.log(`Meta now: ${store.nowIso}`);
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  main().catch((e) => {
    console.error('Failed to start server:', e.message);
    process.exit(1);
  });
}
