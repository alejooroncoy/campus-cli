import { track } from './analytics';
import { formatThesisAuthors } from './thesis-authors';
import { shareAverageResult } from './share-average-result';

function setupStudentTools() {
const page = document.querySelector<HTMLElement>('[data-tool]');
if (!page || page.dataset.toolsBound) return;
page.dataset.toolsBound = 'true';
const tool = ({ 'promedio-ponderado': 'average', 'citar-tesis-apa-7': 'thesis', 'citar-figura-apa-7': 'figure', 'estudiar-pdf': 'study', 'cursos-verano-electivos': 'courses' } as Record<string, string>)[page?.dataset.tool ?? ''];
let started = false;
function startTool() { if (tool && !started) { started = true; track('campus_tool_started', { tool }); } }
page?.addEventListener('input', event => { if ((event.target as Element)?.closest('#herramienta')) startTool(); });
const calc = page?.querySelector<HTMLElement>('[data-calculator]');
if (calc) {
  const rows = calc.querySelector<HTMLElement>('[data-rows]')!;
  const result = calc.querySelector<HTMLElement>('[data-result]')!;
  const modeSelect = calc.querySelector<HTMLSelectElement>('[data-calculation-mode]');
  const resultCta = calc.querySelector<HTMLElement>('[data-tool-result-cta]');
  const shareButton = calc.querySelector<HTMLButtonElement>('[data-share-result]')!;
  const shareStatus = calc.querySelector<HTMLElement>('[data-share-status]')!;
  const campitoImage = page.querySelector<HTMLImageElement>('.tools-campito img');
  const campitoTip = page.querySelector<HTMLElement>('[data-campito-tip]');
  const resetCampitoTip = () => {
    if (campitoTip) campitoTip.hidden = true;
  };
  const mode = () => modeSelect?.value === 'percentages' ? 'percentages' : 'credits';
  const resetShare = () => {
    shareButton.hidden = true;
    shareStatus.textContent = '';
  };
  const resetResult = () => {
    result.querySelector('strong')!.textContent = '—';
    result.querySelector('span')!.textContent = 'Completa tus datos para empezar.';
    if (resultCta) resultCta.hidden = true;
    resetCampitoTip();
    resetShare();
  };
  shareButton.addEventListener('click', async () => {
    const grade = result.querySelector('strong')!.textContent;
    if (shareButton.hidden || !grade) return;
    shareStatus.textContent = '';
    shareButton.disabled = true;
    try {
      await shareAverageResult(grade, mode(), campitoImage);
    } catch {
      if (!shareButton.hidden) shareStatus.textContent = 'No pudimos preparar la imagen. Inténtalo de nuevo.';
    } finally {
      shareButton.disabled = false;
    }
  });
  let nextRow = 0;
  function addRow() {
    const row = document.createElement('div'); row.className = 'calc-row';
    const index = ++nextRow;
    const name = document.createElement('input'); name.placeholder = `${mode() === 'percentages' ? 'Evaluación' : 'Curso'} ${index}`; name.setAttribute('aria-label', `${mode() === 'percentages' ? 'Evaluación' : 'Curso'} ${index}`);
    const grade = document.createElement('input'); grade.type = 'number'; grade.min = '0'; grade.max = '20'; grade.step = 'any'; grade.placeholder = '—'; grade.setAttribute('aria-label', `${mode() === 'percentages' ? 'Nota de la evaluación' : 'Nota del curso'} ${index}`);
    const credits = document.createElement('input'); credits.type = 'number'; credits.min = '0'; credits.step = 'any'; credits.placeholder = '—'; credits.setAttribute('aria-label', mode() === 'percentages' ? `Porcentaje de la evaluación ${index}` : `Créditos del curso ${index}`); if (mode() === 'percentages') credits.max = '100';
    const remove = document.createElement('button'); remove.type = 'button'; const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); icon.setAttribute('viewBox', '0 0 24 24'); icon.setAttribute('aria-hidden', 'true'); icon.classList.add('tools-icon'); const use = document.createElementNS('http://www.w3.org/2000/svg', 'use'); use.setAttribute('href', '/assets/lucide.svg#x'); icon.append(use); remove.append(icon); remove.className = 'remove-row'; remove.setAttribute('aria-label', `Quitar ${mode() === 'percentages' ? 'evaluación' : 'curso'} ${index}`); remove.addEventListener('click', () => { if (rows.children.length > 1) { row.remove(); resetResult(); } });
    row.append(name, grade, credits, remove); rows.append(row);
  }
  addRow(); addRow(); addRow();
  modeSelect?.addEventListener('change', () => {
    rows.replaceChildren(); nextRow = 0; addRow(); addRow(); addRow(); resetResult(); started = false;
    calc.querySelector('[data-calculation-help]')!.textContent = mode() === 'percentages' ? 'Agrega la nota y el porcentaje de cada evaluación según tu sílabo. Los porcentajes deben sumar 100 %.' : 'Agrega la nota final y los créditos de cada curso.';
    calc.querySelector('[data-row-label]')!.textContent = mode() === 'percentages' ? 'EVALUACIÓN' : 'CURSO';
    calc.querySelector('[data-weight-label]')!.textContent = mode() === 'percentages' ? 'PESO (%)' : 'CRÉDITOS';
    const add = calc.querySelector('[data-add]')!; Array.from(add.childNodes).find(node => node.nodeType === Node.TEXT_NODE)!.textContent = mode() === 'percentages' ? 'Añadir otra evaluación ' : 'Añadir otro curso ';
    const calculate = calc.querySelector('[data-calculate]')!; calculate.firstChild!.textContent = mode() === 'percentages' ? 'Calcular nota ' : 'Calcular promedio ';
  });
  calc.querySelector('[data-add]')?.addEventListener('click', addRow);
  rows.addEventListener('input', resetResult);
  calc.querySelector('[data-calculate]')?.addEventListener('click', () => {
    startTool();
    let sum = 0; let total = 0; let count = 0; let invalidReason: 'empty_field' | 'grade_range' | 'credits_range' | 'percent_sum' | 'no_rows' | undefined;
    for (const row of rows.querySelectorAll('.calc-row')) {
      const fields = row.querySelectorAll<HTMLInputElement>('input');
      if (!fields[1].value && !fields[2].value && !fields[0].value) continue;
      const grade = Number(fields[1].value), credits = Number(fields[2].value);
      if (!fields[1].value || !fields[2].value) { invalidReason = 'empty_field'; break; }
      if (!Number.isFinite(grade) || grade < 0 || grade > 20) { invalidReason = 'grade_range'; break; }
      if (!Number.isFinite(credits) || credits <= 0) { invalidReason = 'credits_range'; break; }
      sum += grade * credits; total += credits; count++;
    }
    const strong = result.querySelector('strong')!; const text = result.querySelector('span')!;
    if (!invalidReason && !count) invalidReason = 'no_rows';
    if (!invalidReason && mode() === 'percentages' && Math.abs(total - 100) > 0.000001) invalidReason = 'percent_sum';
    if (invalidReason || !Number.isFinite(sum) || !Number.isFinite(total)) {
      if (resultCta) resultCta.hidden = true;
      resetCampitoTip();
      resetShare();
      track('campus_tool_result_invalid', { tool, calculation_mode: mode(), invalid_reason: invalidReason ?? 'no_rows' });
      strong.textContent = '—';
      // Con porcentajes que no suman 100 se dice cuánto suman: es lo que más se falla y sin el dato no se sabe qué corregir.
      text.textContent = invalidReason === 'percent_sum' ? `Los porcentajes suman ${total.toLocaleString('es-PE', {maximumFractionDigits: 2})} % y deben sumar 100 %.`
        : mode() === 'percentages' ? 'Ingresa notas entre 0 y 20 y porcentajes mayores a cero que sumen 100 %.' : 'Ingresa notas entre 0 y 20 y créditos mayores a cero para cada curso.';
      return;
    }
    track('campus_tool_completed', { tool, calculation_mode: mode() });
    if (resultCta) resultCta.hidden = false;
    const displayedGrade = (sum / total).toFixed(2);
    strong.textContent = displayedGrade;
    shareButton.hidden = false;
    text.textContent = mode() === 'percentages' ? `${count} evaluaciones · 100 % · Resultado antes del redondeo institucional` : `${count} ${count === 1 ? 'curso' : 'cursos'} · ${total} créditos · ${sum.toLocaleString('es-PE', {maximumFractionDigits: 2})} ÷ ${total}`;
    if (campitoTip) {
      campitoTip.textContent = Number(displayedGrade) < 14
        ? '¿Quieres reforzar un tema? Vuelve al minuto en que lo explicó el profe.'
        : '¿Quieres seguir repasando a tu ritmo? Usa los apuntes para encontrar rápido los temas que quieres repasar.';
      campitoTip.hidden = false;
    }
  });
}
const thesis = page?.querySelector<HTMLElement>('[data-thesis]');
if (thesis) {
  const thesisForm = thesis.querySelector<HTMLFormElement>('[data-thesis-form]');
  const authorInput = thesisForm?.querySelector<HTMLInputElement>('[name="author"]');
  authorInput?.addEventListener('input', () => authorInput.setCustomValidity(''));
  const hideStaleReference = () => { thesis.querySelector<HTMLElement>('[data-citation]')!.hidden = true; };
  thesisForm?.addEventListener('input', hideStaleReference);
  thesisForm?.addEventListener('change', hideStaleReference);
  thesisForm?.addEventListener('submit', (event) => {
    event.preventDefault(); startTool(); const form = event.currentTarget as HTMLFormElement; const data = new FormData(form);
    const authorText = formatThesisAuthors(String(data.get('author') || ''));
    if (authorText === null) {
      authorInput?.setCustomValidity('Escribe cada autor y usa punto y coma solo para separarlos.');
      authorInput?.reportValidity();
      return;
    }
    const output = thesis.querySelector<HTMLElement>('[data-citation]')!; output.replaceChildren();
    const label = document.createElement('small'); label.textContent = 'REFERENCIA PARA REVISAR';
    const p = document.createElement('p'); const title = document.createElement('em'); title.textContent = String(data.get('title') || '').trim();
    p.append(`${authorText} (${String(data.get('year')).trim()}). `, title, ` [Tesis de ${data.get('degree')}, ${String(data.get('university')).trim()}]. ${String(data.get('repository')).trim()}. ${String(data.get('url')).trim()}`);
    const button = document.createElement('button'); button.type = 'button'; button.textContent = 'Copiar referencia'; button.addEventListener('click', async () => { try { await navigator.clipboard.writeText(p.textContent || ''); button.textContent = 'Copiada'; track('campus_tool_copied', { tool }); } catch { button.textContent = 'Selecciona el texto para copiar'; } });
    track('campus_tool_completed', { tool });
    output.append(label, p, button); output.hidden = false;
  });
}
const figure = page?.querySelector<HTMLElement>('[data-figure]');
if (figure) {
  const answers: Record<string, [string, string]> = {
    propia: ['Presenta tu figura con número y título.', 'Agrega una nota si se necesita explicar su contenido. Consulta los criterios de tu institución sobre la atribución.'],
    tomada: ['Identifica y atribuye la fuente original.', 'Incluye una nota bajo la figura y la referencia correspondiente. Comprueba si necesitas permiso para reproducirla.'],
    adaptada: ['Indica que tu figura está adaptada.', 'Identifica la obra original en la nota y en la lista de referencias. Revisa las condiciones de uso y los requisitos de tu institución.'],
  };
  figure.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach(button => button.addEventListener('click', () => {
    startTool(); track('campus_tool_completed', { tool });
    figure.querySelectorAll('[data-kind]').forEach(item => item.setAttribute('aria-pressed', String(item === button)));
    const answer = figure.querySelector<HTMLElement>('[data-figure-answer]')!; const [title, detail] = answers[button.dataset.kind || 'propia']; answer.querySelector('strong')!.textContent = title; answer.querySelector('p')!.textContent = detail;
  }));
}

}
setupStudentTools();
document.addEventListener('astro:page-load', setupStudentTools);
