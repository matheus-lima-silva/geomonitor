import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import CircuitCheckNotice from '../CircuitCheckNotice';

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

let container = null;
let root = null;

function mount(ui) {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => { root.render(ui); });
}

afterEach(() => {
  act(() => { root?.unmount(); });
  container?.remove();
  container = null;
  root = null;
});

describe('CircuitCheckNotice', () => {
  it('nao renderiza sem verificacao ou sem fotos marcadas', () => {
    mount(<CircuitCheckNotice check={null} />);
    expect(container.querySelector('[data-testid="circuit-check-notice"]')).toBeNull();
    act(() => { root.render(<CircuitCheckNotice check={{ total: 0, projects: [], photos: [] }} />); });
    expect(container.querySelector('[data-testid="circuit-check-notice"]')).toBeNull();
  });

  it('lista as fotos por empreendimento vizinho e explica a regra', () => {
    mount(<CircuitCheckNotice check={{
      regra: { raioTorreM: 30, fator: 2 },
      total: 4,
      projects: [
        { projectId: 'ADRITU2', nome: 'Adrianópolis - Itutinga 2', fotos: 3, torres: ['207', '210'] },
        { projectId: 'XPTO', nome: '', fotos: 1, torres: ['9'] },
      ],
    }} />);
    const notice = container.querySelector('[data-testid="circuit-check-notice"]');
    expect(notice.getAttribute('role')).toBe('status');
    expect(notice.textContent).toContain('4 fotos podem ser de outro circuito');
    const lines = [...container.querySelectorAll('[data-testid="circuit-check-line"]')].map((li) => li.textContent);
    expect(lines).toEqual([
      '3 fotos perto das torres 207, 210 de ADRITU2 (Adrianópolis - Itutinga 2)',
      '1 foto perto da torre 9 de XPTO',
    ]);
    expect(notice.textContent).toContain('a até 30 m de uma torre de outro empreendimento');
  });

  it('uma foto so usa o singular', () => {
    mount(<CircuitCheckNotice check={{ total: 1, projects: [{ projectId: 'B', fotos: 1, torres: ['1'] }] }} />);
    expect(container.textContent).toContain('1 foto pode ser de outro circuito');
    expect(container.textContent).toContain('Estão mais perto de torres de outro empreendimento');
  });
});
