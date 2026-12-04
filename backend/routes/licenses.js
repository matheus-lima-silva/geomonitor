const createCrudRouter = require('../utils/crudFactory');
const { operatingLicenseRepository } = require('../repositories');
const { licenseCreateSchema, licenseUpdateSchema } = require('../schemas/licenseSchemas');
const { resolveApiBaseUrl } = require('../utils/hateoas');

/** Sub-recursos da licenca: condicionantes e anexos. */
function licenseSubresourceLinks(req, license) {
    const base = `${resolveApiBaseUrl(req)}/licenses/${encodeURIComponent(license.id)}`;
    return {
        conditions: { href: `${base}/conditions`, method: 'GET' },
        createCondition: { href: `${base}/conditions`, method: 'POST' },
        replaceConditions: { href: `${base}/conditions`, method: 'PUT' },
        attachments: { href: `${base}/attachments`, method: 'GET' },
        uploadAttachment: { href: `${base}/attachments`, method: 'POST' },
    };
}

const router = createCrudRouter('operatingLicenses', {
    repository: operatingLicenseRepository,
    routerName: 'licenses',
    generateId: (data) => data.id ? String(data.id).trim() : '',
    createSchema: licenseCreateSchema,
    updateSchema: licenseUpdateSchema,
    itemLinks: licenseSubresourceLinks,
});

module.exports = router;
