import { validateUniversityRequest } from '../lib/university-request.mjs';

export function universityRequest(box: HTMLDialogElement): void {
  const title = box.querySelector<HTMLElement>('#unis-t')!;
  const list = box.querySelector<HTMLElement>('[data-unis-list]')!;
  const open = box.querySelector<HTMLButtonElement>('[data-unis-request]')!;
  const back = box.querySelector<HTMLButtonElement>('[data-unis-back]')!;
  const form = box.querySelector<HTMLFormElement>('[data-unis-form]')!;
  const sent = box.querySelector<HTMLElement>('[data-unis-sent]')!;
  const submit = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
  const error = form.querySelector<HTMLElement>('[data-unis-error]')!;
  const fields = form.querySelector('fieldset')!;
  const optional = form.querySelector<HTMLElement>('[data-unis-optional]')!;
  const hint = form.querySelector<HTMLElement>('#uni-portal-hint')!;
  const platform = form.querySelector<HTMLSelectElement>('select')!;
  const other = form.querySelector<HTMLElement>('[data-unis-other]')!;
  const custom = other.querySelector('input')!;
  const listTitle = title.textContent;
  const submitText = submit.textContent;

  function show(view: 'list' | 'request' | 'sent'): void {
    list.hidden = view !== 'list';
    form.hidden = back.hidden = view !== 'request';
    sent.hidden = view !== 'sent';
    title.textContent = view === 'list' ? listTitle : view === 'request' ? open.textContent : 'Solicitud enviada';
    box.scrollTop = 0;
    if (box.open) (view === 'list' ? open : title).focus();
  }

  function syncPlatform(): void {
    optional.hidden = !platform.value || platform.value === 'No sé';
    hint.hidden = !optional.hidden;
    const active = platform.value === 'Otra';
    other.hidden = custom.disabled = !active;
    custom.required = active;
  }
  platform.addEventListener('change', syncPlatform);
  syncPlatform();
  open.addEventListener('click', () => show('request'));
  back.addEventListener('click', () => show('list'));
  box.addEventListener('close', () => show('list'));

  // El enlace solo abre el formulario. Ningún dato del estudiante viaja en la URL.
  const params = new URLSearchParams(window.location.search).getAll('pedir-universidad');
  const entry = params.length === 1 ? params[0] : '';
  const source = entry === 'todostudents' ? 'todostudents' : 'campus';
  if (entry === '1' || source === 'todostudents') {
    show('request');
    box.showModal();
    title.focus();
  }

  function clearError(): void {
    error.hidden = true;
    const invalid = form.querySelector('[aria-invalid]');
    invalid?.removeAttribute('aria-invalid');
    invalid?.removeAttribute('aria-errormessage');
  }
  form.addEventListener('input', clearError);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (submit.disabled) return;
    clearError();
    const input = Object.fromEntries(new FormData(form));
    const { data, field, message } = validateUniversityRequest(input);
    if (!data) {
      const invalid = form.elements.namedItem(field!) as HTMLElement;
      invalid.setAttribute('aria-invalid', 'true');
      invalid.setAttribute('aria-errormessage', error.id);
      error.textContent = message!;
      error.hidden = false;
      invalid.focus();
      return;
    }
    fields.disabled = submit.disabled = back.disabled = true;
    submit.textContent = 'Enviando…';
    try {
      const response = await fetch(form.action, {
        method: 'POST', credentials: 'omit', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...data, source, website: input.website }), signal: AbortSignal.timeout(12000),
      });
      const result = await response.json().catch(() => null);
      if (response.ok && result?.ok === true) {
        form.reset();
        syncPlatform();
        if (box.open) show('sent');
        return;
      }
      error.textContent = response.status === 429 ? 'Espera unos minutos antes de volver a enviar la solicitud.'
        : response.status === 400 ? 'Revisa los datos del formulario e inténtalo de nuevo.'
        : 'No pudimos enviar tu solicitud. Tus datos siguen aquí. Inténtalo de nuevo en unos minutos.';
    } catch {
      error.textContent = 'No pudimos confirmar el envío. Revisa tu conexión y vuelve a intentarlo.';
    } finally {
      fields.disabled = submit.disabled = back.disabled = false;
      submit.textContent = submitText;
    }
    error.hidden = false;
  });
}
