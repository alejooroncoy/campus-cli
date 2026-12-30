import test from 'node:test';
import assert from 'node:assert/strict';
import { captureLocalLogin, capturePayload, confirmMoodleDomain, resolveLoginConnection } from '../src/relay/local-login.js';
import { readMoodle, moodleSite, parseMoodleUniversity } from '../src/providers/moodle/index.js';

const entry = { code: 'upb-bo', origin: 'https://www.upbvirtual.net', sitePath: '/upbvirtual/',
  provider: 'moodle', login: { kind: 'browser' }, sessionCookieDomains: ['www.upbvirtual.net'], local: true, hosted: false };
const UPB = parseMoodleUniversity(entry);
const site = moodleSite(UPB);
const moodleLogin = site + 'login/index.php';
const cookie = { name: 'MoodleSession', domain: 'www.upbvirtual.net', path: '/upbvirtual/', secure: true,
  value: 'fakeSession', sameSite: 'Lax' as const, expires: -1, httpOnly: true };
const session = { connection: UPB, cookies: [cookie], expiresAt: Date.now() + 60_000, universityId: UPB.id, userId: '21' };
const html = (body: string, userId = 21) => {
  const cfg = { userId, courseId: 7, sesskey: 'fakeKey', wwwroot: site.slice(0, -1) };
  return '<script>M.cfg = ' + JSON.stringify(cfg) + ';</script><body><a href="' + site +
    'login/logout.php?sesskey=fakeKey">Salir</a><span class="usertext">Perfil ficticio</span>' + body + '</body>';
};

test('UPB waits for logout, closes the temporary browser and isolates the cookie', async () => {
  let closed = false, authenticated = false;
  const page = {
    goto: async (url: string) => assert.equal(url, moodleLogin),
    locator: (selector: string) => {
      assert.match(selector, /login\/logout\.php/);
      return { first: () => ({ waitFor: async () => { authenticated = true; } }) };
    },
    url: () => site,
  };
  const result = await captureLocalLogin(UPB, new AbortController().signal, async () => ({
    close: async () => { closed = true; },
    newContext: async () => ({ newPage: async () => page, cookies: async (url: string) => {
      assert.equal(url, site);
      assert.ok(authenticated);
      return [cookie, { ...cookie, domain: '.upbvirtual.net' }, { ...cookie, name: 'MOODLEID1_' }];
    } }),
  } as any));
  assert.deepEqual(result.cookies, [cookie]);
  assert.ok(closed);
  assert.ok(result.expiresAt <= Date.now() + 2 * 3600_000);
  for (const patch of [{ path: '/' }, { name: 'BbRouter' }, { domain: 'upbvirtual.net' }, { expires: 1 }, { value: 'x; another=1' }]) {
    assert.throws(() => capturePayload([{ ...cookie, ...patch }], UPB));
  }
});

test('the dashboard read is paginated and returns no HTML, cookies, keys or custom URLs', async t => {
  const requests: string[] = [];
  t.mock.method(global, 'fetch', async (target: URL, init: RequestInit) => {
    assert.equal(new Headers(init.headers).get('cookie'), 'MoodleSession=fakeSession');
    assert.equal(init.redirect, 'manual');
    assert.equal(target.origin, UPB.origin);
    requests.push(target.pathname);
    if (target.href === site + 'my/') return new Response(html(''));
    assert.equal(init.method, 'POST');
    const [call] = JSON.parse(String(init.body));
    assert.equal(call.methodname, 'core_course_get_enrolled_courses_by_timeline_classification');
    assert.equal(target.searchParams.get('sesskey'), 'fakeKey');
    assert.equal(call.args.limit, 1);
    assert.equal(call.args.offset, 5);
    return Response.json([{ data: { courses: [{ id: 7, fullname: 'Arte', shortname: 'A', progress: 0,
      summary: 'hidden', viewurl: 'https://example.org/?sesskey=fakeKey' }], nextoffset: 6 } }]);
  });
  const profile = await readMoodle(session, 'moodle_whoami', {});
  assert.deepEqual(profile, { id: '21', name: 'Perfil ficticio', universityId: 'upb-bo', provider: 'moodle' });
  const result = await readMoodle(session, 'moodle_list_courses', { limit: 1, offset: 5 });
  assert.deepEqual(result, { nextOffset: 6, results: [{ id: '7', name: 'Arte', shortName: 'A', progress: 0,
    startDate: null, endDate: null, url: site + 'course/view.php?id=7' }] });
  assert.deepEqual(requests, ['/upbvirtual/my/', '/upbvirtual/my/', '/upbvirtual/lib/ajax/service.php']);
});

test('sections, overview and grade report preserve nesting, numeric zero, unavailable grades and UTC deadlines', async t => {
  const fixtures: Record<string, string> = {
    'course/view.php?id=7': `<section data-for="section" data-sectionname="Inicio" data-id="2">
      <div class="activity modtype_assign" data-id="11" data-for="cmitem">
        <div data-activityname="Entrega"></div><a href="${site}mod/assign/view.php?id=11&amp;sesskey=fakeKey"></a>
      </div>
      <section data-for="section" data-sectionname="Extra" data-id="3">
        <div class="activity modtype_resource" data-for="cmitem" data-id="22">
          <a href="https://example.org/"><span class="instancename">PDF<span class="visually-hidden"> Oculto</span></span></a>
        </div>
      </section>
    </section>`,
    'course/overview.php?id=7&expand%5B%5D=assign': `<table class="course-overview-table">
      <tr><th data-mdl-overview-column="submissionstatus">Estado</th></tr>
      <tr data-mdl-overview-cmid="11"><td data-mdl-overview-item="name">Entrega</td>
        <td data-mdl-overview-item="duedate" data-mdl-overview-value="1700000000"></td>
        <td data-mdl-overview-item="submissionstatus">Enviado para calificar</td></tr></table>`,
    'grade/report/user/index.php?id=7': `<table class="user-grade"><tr>
      <th class="column-itemname"><a href="${site}mod/assign/view.php?id=11">Entrega</a></th>
      <td class="column-grade">0</td><td class="column-range">0–100</td>
      <td class="column-feedback"><b>Revisar</b><script>ignored()</script></td></tr>
      <tr><th class="column-itemname">Final</th><td class="column-grade">-</td></tr></table>`,
  };
  t.mock.method(global, 'fetch', async (target: URL) => new Response(html(fixtures[target.href.slice(site.length)])));
  const read = (tool: string) => readMoodle(session, tool, { courseId: '7' }) as Promise<any>;
  const { sections } = await read('moodle_list_contents');
  assert.equal(sections[0].activities.length, 1);
  assert.equal(sections[0].activities[0].url, site + 'mod/assign/view.php?id=11');
  assert.equal(sections[1].activities[0].name, 'PDF');
  assert.equal(sections[1].activities[0].url, null);
  const { assignments } = await read('moodle_list_assignments');
  assert.equal(assignments[0].dueDate, '2023-11-14T22:13:20.000Z');
  assert.equal(assignments[0].submissionStatus, 'Enviado para calificar');
  const { grades } = await read('moodle_get_grades');
  assert.equal(grades[0].assignmentId, assignments[0].id);
  assert.equal(grades[0].range, '0–100');
  assert.equal(grades[0].grade, '0');
  assert.equal(grades[0].feedback, 'Revisar');
  assert.equal(grades[1].grade, '-');
});

test('invalid requests fail before transport and login redirects or unknown reports never look like empty results', async t => {
  const fake = t.mock.method(global, 'fetch', async () => new Response(html('')));
  await assert.rejects(readMoodle(session, 'moodle_raw_api', {}));
  await assert.rejects(readMoodle(session, 'moodle_get_grades', { courseId: '7&userid=1' }));
  await assert.rejects(readMoodle(session, 'moodle_list_courses', { limit: 101 }));
  await assert.rejects(readMoodle({ ...session, universityId: 'upc-pe' }, 'moodle_whoami', {}));
  await assert.rejects(readMoodle({ ...session, expiresAt: 1 }, 'moodle_whoami', {}));
  assert.equal(fake.mock.callCount(), 0);
  await assert.rejects(readMoodle(session, 'moodle_get_grades', { courseId: '7' }), /informe/);
  await assert.rejects(readMoodle(session, 'moodle_list_assignments', { courseId: '7' }), /tabla/);
  await assert.rejects(readMoodle(session, 'moodle_list_contents', { courseId: '123' }), /curso solicitado/);
  fake.mock.mockImplementation(async () => new Response(html('', 89)));
  await assert.rejects(readMoodle(session, 'moodle_whoami', {}), /upb-bo/);
  fake.mock.mockImplementation(async () => Response.redirect('https://example.org/'));
  await assert.rejects(readMoodle(session, 'moodle_whoami', {}), /upb-bo/);
  assert.equal(fake.mock.callCount(), 5);
});

test('a different Moodle installation resolves through the catalog and cannot share a cookie or trust an arbitrary path', async t => {
  const other = { ...entry, code: 'demo-ec', origin: 'https://aula.demo.edu', sitePath: '/', sessionCookieDomains: ['aula.demo.edu'] };
  const catalog = async () => Response.json({ universities: [entry, other] });
  const connection = await resolveLoginConnection('demo-ec', new URL('https://relay.example'), catalog, undefined, false, async candidate => {
    await confirmMoodleDomain(candidate, async url => {
      assert.equal(url.href, other.origin + '/login/index.php');
      return new Response('<script>M.cfg = {"wwwroot":"https://aula.demo.edu"};</script>'
        + '<form method="post" action="https://aula.demo.edu/login/index.php"><input name="password">'
        + '<input name="username"><input name="logintoken"></form>');
    }, async host => host === 'aula.demo.edu');
  });
  assert.equal(connection.loginKind, 'moodle');
  if (connection.loginKind !== 'moodle') throw new Error();
  const second = { ...session, connection, universityId: other.code };
  const fake = t.mock.method(global, 'fetch', async (target: URL, init: RequestInit) => {
    assert.equal(target.href, other.origin + '/my/');
    assert.equal(new Headers(init.headers).get('cookie'), 'MoodleSession=second');
    assert.ok('dispatcher' in init);
    return new Response(html('').replaceAll(site.slice(0, -1), other.origin));
  });
  await assert.rejects(readMoodle(second, 'moodle_whoami', {}));
  assert.equal(fake.mock.callCount(), 0);
  const identity = await readMoodle({ ...second, cookies: [{ ...cookie, value: 'second', domain: 'aula.demo.edu', path: '/' }] }, 'moodle_whoami', {});
  assert.equal((identity as any).universityId, 'demo-ec');
  for (const patch of [{ origin: 'https://127.0.0.1' }, { sitePath: '/../' }, { sitePath: '//other.edu/' },
    { sitePath: '/%2f/' }, { code: 'upc-pe' }, { sessionCookieDomains: ['demo.edu'] }, { hosted: true }]) {
    assert.throws(() => parseMoodleUniversity({ ...other, ...patch }));
  }
  await assert.rejects(confirmMoodleDomain(connection, async () => assert.fail(), async () => false), /cancelado/);
  await assert.rejects(confirmMoodleDomain(connection, async () => new Response(html('')), async () => true), /confirmar/);
});

test('custom Moodle cookie names stay scoped and only legacy overview 404 falls back to the student index', async t => {
  const custom = { ...cookie, name:'MoodleSession_MiCampus2' };
  const older = { ...session, cookies:[custom] };
  assert.deepEqual(capturePayload([custom], UPB).cookies, [custom]);
  for (const name of ['session', 'MoodleSession; other', 'MoodleSession=extra']) {
    assert.throws(() => capturePayload([{...cookie,name}],UPB));
  }
  const paths: string[] = [];
  let status = 404;
  t.mock.method(global, 'fetch', async (target: URL, init: RequestInit) => {
    paths.push(target.href.slice(site.length));
    assert.equal(new Headers(init.headers).get('cookie'),'MoodleSession_MiCampus2=fakeSession');
    if (target.href.startsWith(site+'course/overview.php')) return new Response('', {status});
    if (target.href === site+'course/view.php?id=7') return new Response(html(
      '<li class="section main" id="section-3"><h3 class="sectionname">Lecturas</h3>'+
      '<ul><li class="activity assign modtype_assign" id="module-8"><span class="instancename">Ensayo</span></li></ul></li>'));
    assert.equal(target.href,site+'mod/assign/index.php?id=7');
    return new Response(html('<table class="generaltable"><tr><td>1</td><td><a href="'+site+
      'mod/assign/view.php?id=8&amp;secret=discard">Ensayo</a></td><td>15 de agosto</td><td>Pendiente</td><td>-</td></tr></table>'));
  });
  const content = await readMoodle(older,'moodle_list_contents',{courseId:'7'});
  assert.ok('sections' in content);
  assert.equal(content.sections[0].activities[0].id,'8');
  const get = () => readMoodle(older,'moodle_list_assignments',{courseId:'7'});
  assert.deepEqual(await get(), {courseId:'7',assignments:[{id:'8',name:'Ensayo',dueDate:null,
    dueDateText:'15 de agosto',submissionStatus:'Pendiente',url:site+'mod/assign/view.php?id=8'}]});
  status = 403;
  await assert.rejects(get(), /403/);
  assert.equal(paths.filter(p=>p.startsWith('mod/assign/index')).length,1);
});
