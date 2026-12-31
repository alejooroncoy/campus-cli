import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { resolve } from 'node:path';

const browser = await chromium.launch();
try {
  for (const width of [390, 1200]) {
    const page = await browser.newPage({ viewport: { width, height: 840 }, permissions: ['clipboard-write', 'clipboard-read'] });
    page.setDefaultTimeout(5000);
    const publicPath = '/biblioteca/trabajos/ejemplo-123/';
    const works = ['published', 'pending', 'draft'].map((status, id) => ({
      id: String(id), status, publicPath, files: [], data: { title: 'Apunte ' + id }, course: { name: 'Álgebra' },
    }));
    const notes = [{ id: '1', course: 'Álgebra', recordedAt: '2026-12-07T18:00:00Z', highlights: ['Matrices', 'Ejemplo de multiplicación'], topics: [{title:'Determinantes',atMs:90000}], tasks: [{title:'Entregar práctica',due:'El viernes',detail:'Adjuntar el procedimiento'}] }];
    await page.route('**/*', async route => {
      const { pathname, hostname } = new URL(route.request().url());
      if (hostname !== 'campus.test') return route.abort();
      const json = data => route.fulfill({ json: data });
      if (pathname.includes('/session/')) return json({ authenticated: true, email: 'test@example.test', universityConfirmed: true });
      if (pathname.includes('/library/mine')) return json({ works });
      if (pathname.includes('/library/points')) return json({ downloads: {} });
      if (pathname.includes('/web/notes')) return json({ notes });
      if (pathname.includes('/library/catalog')) return json({ courses: [{ id: 1, name: 'Álgebra', university: 'UPC', code: 'MA01' }] });
      if (pathname.includes('/review-professors')) return json({ professors: [{ id: 1, name: 'María Soto' }] });
      if (pathname.startsWith('/api/')) return json({});
      const file = resolve('dist', '.' + pathname + (pathname.endsWith('/') ? 'index.html' : ''));
      return route.fulfill({ path: file }).catch(() => route.abort());
    });
    await page.goto('https://campus.test/app/mi-biblioteca/');
    await page.locator('.class-note summary').click();
    await page.getByText('Ejemplo de multiplicación').waitFor();
    const note = page.locator('.class-note');
    await note.getByRole('button', {name:/Temas/}).click();
    await note.getByText('1:30').waitFor();
    await note.getByRole('button', {name:/Tareas/}).click();
    await note.getByText('El viernes').waitFor();
    await note.getByRole('checkbox').check();
    assert.equal(await page.evaluate(() => localStorage.getItem('campu-done-1')), '[0]');
    await note.getByRole('button', {name:/Resumen/}).click();
    await note.getByText('Ejemplo de multiplicación').waitFor();
    const link = page.getByRole('link', { name: 'Ver publicación' });
    assert.equal(await link.count(), 1);
    assert.equal(await link.getAttribute('href'), 'https://campus.test' + publicPath);
    await page.getByText('Copiar enlace').click();
    await page.getByText('Enlace copiado').waitFor();
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'https://campus.test' + publicPath);
    await page.getByRole('button', { name: 'Subir', exact: true }).click();
    const course = page.getByRole('combobox', { name: 'Curso' });
    await course.fill('alg');
    await page.getByRole('option', { name: /MA01/ }).waitFor();
    await course.press('ArrowDown');
    await course.press('Enter');
    const professor = page.getByRole('combobox', { name: 'Profe' });
    await professor.focus();
    await page.getByRole('option').waitFor();
    await professor.press('Escape');
    assert.equal(await page.getByRole('option').count(), 0);
    await professor.fill('maria');
    await page.getByRole('option', { name: 'María Soto' }).click();
    assert.equal(await professor.inputValue(), 'María Soto');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    notes.length = 0;
    await page.reload();
    await page.getByText('Copiar enlace').waitFor();
    assert.equal(await page.getByText('Apuntes de Campito').count(), 0);
    await page.close();
    console.log('Mi biblioteca OK', width);
  }
} finally { await browser.close(); }
