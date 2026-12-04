const { z } = require('zod');

// Query de GET /api/tower-risk/rain-alerts: sem projectId = alertas de todas as
// linhas; com projectId = todas as torres daquela linha (ilustracao).
const rainAlertsQuerySchema = z.object({
    projectId: z.string().trim().min(1).max(64).regex(/^[A-Za-z0-9_-]+$/, 'projectId invalido').optional(),
});

module.exports = { rainAlertsQuerySchema };
