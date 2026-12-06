import { describe, expect, it } from 'vitest';
import {
  describeCircuitCheckProjects, formatCircuitHint, indexCircuitCheckByPhoto, summarizeCircuitCheck,
} from '../circuitCheck';

const CHECK = {
  regra: { raioTorreM: 30, fator: 2 },
  total: 4,
  projects: [
    { projectId: 'ADRITU2', nome: 'Adrianópolis - Itutinga 2', fotos: 3, torres: ['207', '210'] },
    { projectId: 'XPTO', nome: 'XPTO', fotos: 1, torres: ['9'] },
  ],
  photos: [
    { photoId: 'F1', towerId: '207', ownDistanceM: 41.4, other: { projectId: 'ADRITU2', nome: 'Adrianópolis - Itutinga 2', towerNumber: '207', distanceM: 6.2 } },
    { photoId: 'F4', towerId: '300', ownDistanceM: null, other: { projectId: 'XPTO', nome: '', towerNumber: '', distanceM: 12 } },
  ],
};

describe('circuitCheck', () => {
  it('indexa por foto', () => {
    const index = indexCircuitCheckByPhoto(CHECK);
    expect(index.get('F1').other.towerNumber).toBe('207');
    expect(index.has('F9')).toBe(false);
    expect(indexCircuitCheckByPhoto(null).size).toBe(0);
  });

  it('descreve cada empreendimento vizinho com as torres', () => {
    expect(describeCircuitCheckProjects(CHECK)).toEqual([
      { projectId: 'ADRITU2', text: '3 fotos perto das torres 207, 210 de ADRITU2 (Adrianópolis - Itutinga 2)' },
      { projectId: 'XPTO', text: '1 foto perto da torre 9 de XPTO' },
    ]);
  });

  it('corta a lista de torres longa e aceita empreendimento sem torre identificada', () => {
    const torres = Array.from({ length: 11 }, (_, i) => String(i + 1));
    const [longa, semTorre] = describeCircuitCheckProjects({
      projects: [{ projectId: 'A', fotos: 20, torres }, { projectId: 'B', fotos: 2, torres: [] }],
    });
    expect(longa.text).toBe('20 fotos perto das torres 1, 2, 3, 4, 5, 6, 7, 8 e mais 3 de A');
    expect(semTorre.text).toBe('2 fotos perto de torres de B');
    expect(describeCircuitCheckProjects(null)).toEqual([]);
  });

  it('resume para o toast e fica vazio sem fotos marcadas', () => {
    expect(summarizeCircuitCheck(CHECK)).toBe(
      '4 fotos estão mais perto de torres de ADRITU2, XPTO do que das torres deste empreendimento. Confira o circuito.',
    );
    expect(summarizeCircuitCheck({ total: 1, projects: [{ projectId: 'ADRITU2' }] })).toContain('1 foto está mais perto de uma torre de ADRITU2');
    expect(summarizeCircuitCheck({ total: 0, projects: [] })).toBe('');
    expect(summarizeCircuitCheck(null)).toBe('');
  });

  it('monta o texto da foto aberta', () => {
    expect(formatCircuitHint(CHECK.photos[0])).toBe(
      'Foto a 6 m da torre 207 de ADRITU2 (Adrianópolis - Itutinga 2); a torre mais próxima deste empreendimento está a 41 m.',
    );
    expect(formatCircuitHint(CHECK.photos[1])).toBe(
      'Foto a 12 m de uma torre de XPTO; este empreendimento não tem torres com coordenada.',
    );
    expect(formatCircuitHint({ ownDistanceM: 5294, other: { projectId: 'B', towerNumber: '1', distanceM: 10 } })).toContain('está a 5,3 km');
    expect(formatCircuitHint(undefined)).toBe('');
  });
});
