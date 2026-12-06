import AppIcon from '../../../components/AppIcon';
import { describeCircuitCheckProjects } from '../utils/circuitCheck';

/**
 * Aviso de circuito vizinho: fotos do workspace dentro do raio de torre de outro
 * empreendimento e bem mais longe das torres deste. So informa; a decisao de
 * mover a foto e do usuario.
 */
export default function CircuitCheckNotice({ check }) {
  const total = Number(check?.total) || 0;
  if (total === 0) return null;
  const lines = describeCircuitCheckProjects(check);
  const raio = Number(check?.regra?.raioTorreM);
  return (
    <div
      className="rounded-xl border border-warning-border bg-warning-light p-3"
      role="status"
      data-testid="circuit-check-notice"
    >
      <p className="m-0 flex items-center gap-1.5 text-xs font-semibold text-slate-800">
        <AppIcon name="alert" className="w-4 h-4" aria-hidden="true" />
        {total === 1 ? '1 foto pode ser de outro circuito' : `${total} fotos podem ser de outro circuito`}
      </p>
      <ul className="m-0 mt-1.5 flex list-none flex-col gap-1 p-0 text-xs text-slate-700">
        {lines.map((line) => (
          <li key={line.projectId} data-testid="circuit-check-line">{line.text}</li>
        ))}
      </ul>
      <p className="m-0 mt-1.5 text-2xs text-slate-600">
        {Number.isFinite(raio) && raio > 0
          ? `Estão a até ${Math.round(raio)} m de uma torre de outro empreendimento e pelo menos duas vezes mais longe das torres deste.`
          : 'Estão mais perto de torres de outro empreendimento do que das torres deste.'}
        {' '}Abra a foto para ver a torre vizinha.
      </p>
    </div>
  );
}
