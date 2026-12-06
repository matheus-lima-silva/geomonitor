const { run } = require('../recomputePhotoDistances');

function deps(overrides = {}) {
    return {
        projectRepository: { list: jest.fn(async () => [{ id: 'ADRITU' }, { id: 'ADRITU2' }, { id: 'LBAPCA' }]) },
        projectGeometryRepository: { upsertFromProject: jest.fn(async () => ({ changed: true })) },
        reportDefaultsRepository: {
            getByProjectId: jest.fn(async (id) => (id === 'ADRITU' ? { faixaBufferMetersSide: 150, baseTowerRadiusMeters: 25 } : null)),
        },
        reportPhotoRepository: {
            recomputeDistancesByProject: jest.fn(async (id) => ({ updated: id === 'ADRITU' ? 4 : 0 })),
        },
        ...overrides,
    };
}

describe('scripts/recomputePhotoDistances', () => {
    it('sem --apply e dry-run e nao reconstroi a geometria', async () => {
        const d = deps();
        const log = jest.fn();
        const result = await run(['--projects=adritu,ADRITU2'], d, log);

        expect(result).toEqual({ total: 4, projects: 2 });
        expect(d.projectGeometryRepository.upsertFromProject).not.toHaveBeenCalled();
        expect(d.reportPhotoRepository.recomputeDistancesByProject).toHaveBeenCalledWith('ADRITU', {
            faixaBufferM: 150, towerRadiusM: 25, dryRun: true,
        });
        expect(d.reportPhotoRepository.recomputeDistancesByProject).toHaveBeenCalledWith('ADRITU2', {
            faixaBufferM: undefined, towerRadiusM: undefined, dryRun: true,
        });
        expect(log.mock.calls.at(-1)[0]).toContain('dry-run: 4 foto(s)');
    });

    it('--all --apply grava em todos os empreendimentos', async () => {
        const d = deps();
        const log = jest.fn();
        const result = await run(['--all', '--apply'], d, log);
        expect(result).toEqual({ total: 4, projects: 3 });
        expect(d.reportPhotoRepository.recomputeDistancesByProject).toHaveBeenCalledTimes(3);
        expect(d.reportPhotoRepository.recomputeDistancesByProject.mock.calls[0][1].dryRun).toBe(false);
        expect(log.mock.calls.at(-1)[0]).toContain('ok: 4 foto(s)');
    });

    it('--rebuild-geometry reconstroi a geometria antes de recalcular', async () => {
        const d = deps();
        await run(['--projects=ADRITU', '--rebuild-geometry', '--apply'], d, jest.fn());
        expect(d.projectGeometryRepository.upsertFromProject).toHaveBeenCalledWith('ADRITU');
        const geometryOrder = d.projectGeometryRepository.upsertFromProject.mock.invocationCallOrder[0];
        const recomputeOrder = d.reportPhotoRepository.recomputeDistancesByProject.mock.invocationCallOrder[0];
        expect(geometryOrder).toBeLessThan(recomputeOrder);
    });

    it('recusa argumentos incompletos ou empreendimento desconhecido', async () => {
        await expect(run([], deps(), jest.fn())).rejects.toThrow('--projects=A,B ou --all');
        await expect(run(['--projects=ADRITU', '--rebuild-geometry'], deps(), jest.fn())).rejects.toThrow('--apply');
        await expect(run(['--projects=NAOEXISTE'], deps(), jest.fn())).rejects.toThrow('NAOEXISTE');
    });
});
