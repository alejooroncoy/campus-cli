import { track } from './analytics';
import { formatThesisAuthors } from './thesis-authors';
import { setupShareAverageEditor } from './share-average-result';
import { gradeNeeded } from './grade-needed';

// `passing` es solo el valor inicial: cada universidad fija la suya y el alumno puede cambiarla.
const gradeScales = {
  '0-20': { min: 0, max: 20, passing: 13, hint: 'En la UPC es 13. Cámbiala si tu universidad usa otra.' },
  '0-5': { min: 0, max: 5, passing: 3, hint: 'En Colombia suele ser 3. Confírmala en tu reglamento.' },
  '1-7': { min: 1, max: 7, passing: 4, hint: 'En Chile suele ser 4. Confírmala en tu reglamento.' },
  '0-10': { min: 0, max: 10, passing: 6, hint: 'Es un valor de ejemplo. Escribe la de tu reglamento.' },
  '0-100': { min: 0, max: 100, passing: 70, hint: 'Es un valor de ejemplo. Escribe la de tu reglamento.' },
};
type ScaleName = keyof typeof gradeScales;
const scaleByTimeZone: Record<string, ScaleName> = {
  'America/Bogota': '0-5', 'America/Santiago': '1-7', 'America/Punta_Arenas': '1-7', 'America/Coyhaique': '1-7', 'Pacific/Easter': '1-7',
};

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
  const shareEditor = setupShareAverageEditor(calc, page.querySelector<HTMLImageElement>('.tools-campito img'));
  const campitoTip = page.querySelector<HTMLElement>('[data-campito-tip]');
  const resetCampitoTip = () => {
    if (campitoTip) campitoTip.hidden = true;
  };
  const target = calc.querySelector<HTMLElement>('[data-target]');
  const targetInput = target?.querySelector<HTMLInputElement>('input');
  const neededPrompt = calc.querySelector<HTMLElement>('[data-needed-prompt]');
  const mode = () => modeSelect?.value === 'needed' ? 'needed' : modeSelect?.value === 'percentages' ? 'percentages' : 'credits';
  const byWeight = () => mode() !== 'credits';
  const scaleSelect = calc.querySelector<HTMLSelectElement>('[data-grade-scale]');
  const scaleName = (): ScaleName => scaleSelect && scaleSelect.value in gradeScales ? scaleSelect.value as ScaleName : '0-20';
  // La página de una universidad trae su nota aprobatoria; solo vale en la escala de esa universidad.
  const { universityScale, passing: universityPassing, hint: universityHint, university, roundsFrom, roundsEachGrade } = calc.dataset;
  const revealMobileResult = () => {
    if (university || !resultCta || !window.matchMedia('(max-width: 800px)').matches) return;
    const viewport = window.visualViewport;
    const viewportBottom = (viewport?.offsetTop ?? 0) + (viewport?.height ?? window.innerHeight);
    if (resultCta.getBoundingClientRect().bottom > viewportBottom) {
      result.scrollIntoView({ block: 'start', behavior: 'instant' });
    }
  };
  const scale = () => {
    const chosen = gradeScales[scaleName()];
    return universityPassing && scaleName() === universityScale ? { ...chosen, passing: Number(universityPassing), hint: universityHint ?? chosen.hint } : chosen;
  };
  const resetShare = () => {
    shareButton.hidden = true;
    shareEditor.close();
  };
  const resetResult = () => {
    result.querySelector('strong')!.textContent = '—';
    result.querySelector('span')!.textContent = 'Completa tus datos para empezar.';
    if (resultCta) resultCta.hidden = true;
    resetCampitoTip();
    resetShare();
  };
  shareButton.addEventListener('click', () => {
    const grade = result.querySelector('strong')!.textContent;
    const current = mode();
    if (!shareButton.hidden && grade && current !== 'needed') shareEditor.open(grade, current, scale());
  });
  let nextRow = 0;
  function addRow() {
    const row = document.createElement('div'); row.className = 'calc-row';
    const index = ++nextRow;
    const name = document.createElement('input'); name.placeholder = `${byWeight() ? 'Evaluación' : 'Curso'} ${index}`; name.setAttribute('aria-label', `${byWeight() ? 'Evaluación' : 'Curso'} ${index}`);
    const grade = document.createElement('input'); grade.type = 'number'; grade.min = String(scale().min); grade.max = String(scale().max); grade.step = 'any'; grade.placeholder = '—'; grade.setAttribute('aria-label', `${byWeight() ? 'Nota de la evaluación' : 'Nota del curso'} ${index}`);
    const credits = document.createElement('input'); credits.type = 'number'; credits.min = '0'; credits.step = 'any'; credits.placeholder = '—'; credits.setAttribute('aria-label', byWeight() ? `Porcentaje de la evaluación ${index}` : `Créditos del curso ${index}`); if (byWeight()) credits.max = '100';
    const remove = document.createElement('button'); remove.type = 'button'; const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); icon.setAttribute('viewBox', '0 0 24 24'); icon.setAttribute('aria-hidden', 'true'); icon.classList.add('tools-icon'); const use = document.createElementNS('http://www.w3.org/2000/svg', 'use'); use.setAttribute('href', '/assets/lucide.svg#x'); icon.append(use); remove.append(icon); remove.className = 'remove-row'; remove.setAttribute('aria-label', `Quitar ${byWeight() ? 'evaluación' : 'curso'} ${index}`); remove.addEventListener('click', () => { if (rows.children.length > 1) { row.remove(); resetResult(); } });
    row.append(name, grade, credits, remove); rows.append(row);
  }
  const applyScale = () => {
    const { min, max, passing, hint } = scale();
    for (const row of rows.children) { const grade = row.querySelectorAll('input')[1]; grade.min = String(min); grade.max = String(max); }
    if (targetInput) { targetInput.min = String(min); targetInput.max = String(max); targetInput.value = String(passing); }
    if (target) target.querySelector('span')!.textContent = hint;
  };
  // La zona horaria se lee en el navegador y no se envía: solo deja puesta la escala más probable.
  const localScale = scaleByTimeZone[Intl.DateTimeFormat().resolvedOptions().timeZone];
  if (scaleSelect && localScale && !universityPassing) scaleSelect.value = localScale;
  const localUniversity = calc.querySelector<HTMLElement>('[data-local-university]');
  if (localUniversity) localUniversity.hidden = localScale !== '0-5';
  applyScale();
  scaleSelect?.addEventListener('change', () => { applyScale(); resetResult(); });
  addRow(); addRow(); addRow();
  modeSelect?.addEventListener('change', () => {
    rows.replaceChildren(); nextRow = 0; addRow(); addRow(); addRow(); resetResult(); started = false;
    const needed = mode() === 'needed';
    if (target) target.hidden = !needed;
    if (neededPrompt) neededPrompt.hidden = needed;
    calc.querySelector('[data-calculation-help]')!.textContent = needed ? 'Agrega solo las evaluaciones que ya tienen nota, con el peso de tu sílabo. Lo que falta para 100 % es lo que te queda por rendir.'
      : byWeight() ? 'Agrega la nota y el porcentaje de cada evaluación según tu sílabo. Los porcentajes deben sumar 100 %.' : 'Agrega la nota final y los créditos de cada curso.';
    calc.querySelector('[data-row-label]')!.textContent = byWeight() ? 'EVALUACIÓN' : 'CURSO';
    calc.querySelector('[data-weight-label]')!.textContent = byWeight() ? 'PESO (%)' : 'CRÉDITOS';
    const add = calc.querySelector('[data-add]')!; Array.from(add.childNodes).find(node => node.nodeType === Node.TEXT_NODE)!.textContent = byWeight() ? 'Añadir otra evaluación ' : 'Añadir otro curso ';
    const calculate = calc.querySelector('[data-calculate]')!; calculate.firstChild!.textContent = needed ? 'Calcular cuánto necesito ' : byWeight() ? 'Calcular nota ' : 'Calcular promedio ';
  });
  calc.querySelector('[data-needed-open]')?.addEventListener('click', () => {
    if (!modeSelect) return;
    modeSelect.value = 'needed'; modeSelect.dispatchEvent(new Event('change', { bubbles: true })); modeSelect.focus();
  });
  targetInput?.addEventListener('input', resetResult);
  calc.querySelector('[data-add]')?.addEventListener('click', addRow);
  rows.addEventListener('input', resetResult);
  calc.querySelector('[data-calculate]')?.addEventListener('click', () => {
    startTool();
    const { min, max } = scale(); const calculation_scale = scaleName();
    const outOfRange = `Ingresa notas entre ${min} y ${max}`; const scaleTip = ' Si tu universidad califica distinto, cambia la escala de notas.';
    let sum = 0; let total = 0; let count = 0; let pending = 0; let invalidReason: 'empty_field' | 'grade_range' | 'credits_range' | 'percent_sum' | 'no_rows' | undefined;
    for (const row of rows.querySelectorAll('.calc-row')) {
      const fields = row.querySelectorAll<HTMLInputElement>('input');
      if (!fields[1].value && !fields[2].value && !fields[0].value) continue;
      const grade = Number(fields[1].value), credits = Number(fields[2].value);
      // Al buscar cuánto falta, una evaluación con peso y sin nota es justo la que está pendiente.
      if (mode() === 'needed' && !fields[1].value && credits > 0) { pending += credits; continue; }
      if (!fields[1].value || !fields[2].value) { invalidReason = 'empty_field'; break; }
      if (!Number.isFinite(grade) || grade < min || grade > max) { invalidReason = 'grade_range'; break; }
      if (!Number.isFinite(credits) || credits <= 0) { invalidReason = 'credits_range'; break; }
      sum += grade * credits; total += credits; count++;
    }
    const strong = result.querySelector('strong')!; const text = result.querySelector('span')!;
    if (!invalidReason && !count) invalidReason = 'no_rows';
    if (mode() === 'needed') {
      const passing = Number(targetInput?.value);
      if (!invalidReason && (!targetInput?.value || !(passing > min && passing <= max))) invalidReason = 'grade_range';
      const declared = total + pending;
      if (!invalidReason && (total >= 100 - 0.000001 || declared > 100.000001)) invalidReason = 'percent_sum';
      resetResult();
      if (invalidReason) {
        track('campus_tool_result_invalid', { tool, calculation_mode: 'needed', calculation_scale, invalid_reason: invalidReason });
        text.textContent = invalidReason === 'percent_sum'
          ? declared > 100.000001 ? `Los porcentajes suman ${declared.toLocaleString('es-PE', {maximumFractionDigits: 2})} % y no pueden pasar de 100 %.` : 'Ya ingresaste el 100 %, no queda nada por rendir. Elige «Nota de un curso» para ver tu nota final.'
          : invalidReason === 'no_rows' ? 'Ingresa al menos una evaluación con su nota y su peso.' : `${outOfRange}, porcentajes mayores a cero y una nota para aprobar de hasta ${max}.${invalidReason === 'grade_range' ? scaleTip : ''}`;
        return;
      }
      track('campus_tool_completed', { tool, calculation_mode: 'needed', calculation_scale });
      if (resultCta) resultCta.hidden = false;
      // El redondeo es de la nota aprobatoria de la universidad: si el alumno cambia la nota o la escala, ya no aplica.
      const confirmed = university && roundsFrom && scaleName() === universityScale && passing === Number(universityPassing) ? { name: university, from: Number(roundsFrom), eachGrade: roundsEachGrade ? Number(roundsEachGrade) : undefined } : undefined;
      const answer = gradeNeeded(sum, total, passing, { min, max }, confirmed);
      strong.textContent = answer.value; text.textContent = answer.text;
      revealMobileResult();
      return;
    }
    if (!invalidReason && mode() === 'percentages' && Math.abs(total - 100) > 0.000001) invalidReason = 'percent_sum';
    if (invalidReason || !Number.isFinite(sum) || !Number.isFinite(total)) {
      if (resultCta) resultCta.hidden = true;
      resetCampitoTip();
      resetShare();
      track('campus_tool_result_invalid', { tool, calculation_mode: mode(), calculation_scale, invalid_reason: invalidReason ?? 'no_rows' });
      strong.textContent = '—';
      // Con porcentajes que no suman 100 se dice cuánto suman: es lo que más se falla y sin el dato no se sabe qué corregir.
      text.textContent = invalidReason === 'percent_sum' ? `Los porcentajes suman ${total.toLocaleString('es-PE', {maximumFractionDigits: 2})} % y deben sumar 100 %.`
        : `${outOfRange} y ${mode() === 'percentages' ? 'porcentajes mayores a cero que sumen 100 %' : 'créditos mayores a cero para cada curso'}.${invalidReason === 'grade_range' ? scaleTip : ''}`;
      return;
    }
    track('campus_tool_completed', { tool, calculation_mode: mode(), calculation_scale });
    if (resultCta) resultCta.hidden = false;
    const displayedGrade = (sum / total).toFixed(2);
    strong.textContent = displayedGrade;
    shareButton.hidden = false;
    text.textContent = mode() === 'percentages' ? `${count} evaluaciones · 100 % · Resultado antes del redondeo institucional` : `${count} ${count === 1 ? 'curso' : 'cursos'} · ${total} créditos · ${sum.toLocaleString('es-PE', {maximumFractionDigits: 2})} ÷ ${total}`;
    if (campitoTip) {
      campitoTip.textContent = (Number(displayedGrade) - min) / (max - min) < 0.7
        ? '¿Quieres reforzar un tema? Vuelve al minuto en que lo explicó el profe.'
        : '¿Quieres seguir repasando a tu ritmo? Usa los apuntes para encontrar rápido los temas que quieres repasar.';
      campitoTip.hidden = false;
    }
    revealMobileResult();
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
