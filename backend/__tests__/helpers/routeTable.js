// Tabela de rotas da API a partir dos routers reais (montagem lida do server.js)
// e verificacao de que os _links de uma resposta apontam para rotas existentes,
// com o metodo certo. Usado pelo teste de contrato HATEOAS.
const fs = require('fs');
const path = require('path');

const BACKEND_DIR = path.resolve(__dirname, '..', '..');

function readMounts() {
    const src = fs.readFileSync(path.join(BACKEND_DIR, 'server.js'), 'utf8');
    const modules = {};
    for (const m of src.matchAll(/const (\w+) = require\('\.\/routes\/(\w+)'\);/g)) {
        modules[m[1]] = { file: m[2], prop: null };
    }
    for (const m of src.matchAll(/const \{([^}]+)\} = require\('\.\/routes\/(\w+)'\);/g)) {
        m[1].split(',').map((part) => part.trim()).filter(Boolean).forEach((part) => {
            const [prop, alias] = part.split(':').map((x) => x.trim());
            modules[alias || prop] = { file: m[2], prop };
        });
    }
    const mounts = [];
    for (const m of src.matchAll(/app\.use\('([^']+)',\s*(\w+)\)/g)) {
        if (modules[m[2]]) mounts.push({ mountPath: m[1], ...modules[m[2]] });
    }
    return mounts;
}

/** [{ method, path, regex }] de todas as rotas montadas. */
function buildRouteTable() {
    const table = [];
    readMounts().forEach(({ mountPath, file, prop }) => {
        // eslint-disable-next-line global-require, import/no-dynamic-require
        const mod = require(path.join(BACKEND_DIR, 'routes', file));
        const router = prop ? mod[prop] : mod;
        (router?.stack || []).forEach((layer) => {
            if (!layer.route) return;
            const routePath = String(layer.route.path);
            const full = `${mountPath}${routePath === '/' ? '' : routePath}`;
            const pattern = full
                .split('/')
                .map((seg) => (seg.startsWith(':') ? '[^/]+' : seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
                .join('/');
            Object.keys(layer.route.methods).forEach((method) => {
                table.push({ method: method.toUpperCase(), path: full, regex: new RegExp(`^${pattern}/?$`) });
            });
        });
    });
    return table;
}

/** Todos os links { rel, href, method } de um corpo de resposta (recursivo). */
function collectLinks(body, out = []) {
    if (Array.isArray(body)) {
        body.forEach((item) => collectLinks(item, out));
    } else if (body && typeof body === 'object') {
        Object.entries(body).forEach(([key, value]) => {
            if (key === '_links' && value && typeof value === 'object') {
                Object.entries(value).forEach(([rel, link]) => {
                    if (link && typeof link.href === 'string') out.push({ rel, href: link.href, method: link.method || 'GET' });
                });
            } else {
                collectLinks(value, out);
            }
        });
    }
    return out;
}

/**
 * Links que nao batem com nenhuma rota (caminho + metodo). So considera hrefs da
 * propria API (`apiPrefix`); URLs externas (ex.: URL assinada do S3) ficam de fora.
 */
function findBrokenLinks(body, table, { apiPrefix = '/api' } = {}) {
    return collectLinks(body).filter(({ href, method }) => {
        let pathname;
        try {
            pathname = new URL(href, 'http://localhost').pathname;
        } catch {
            return true;
        }
        if (!pathname.startsWith(`${apiPrefix}/`)) return false;
        return !table.some((r) => r.method === String(method).toUpperCase() && r.regex.test(decodeURIComponent(pathname)));
    });
}

module.exports = { buildRouteTable, collectLinks, findBrokenLinks };
