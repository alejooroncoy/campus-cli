import assert from 'node:assert/strict';
import {test} from 'node:test';
import {generateKeyPairSync,sign} from 'node:crypto';
import {authenticateMiupc,MiupcPortal,miupcQuerySchema,miupcWeekRange,miupcPublicLink,loadMiupcPublicConfig,type MiupcFetch} from '../src/providers/miupc/service.js';
import {MiupcLegacyClient,parseMiupcLegacyInbox} from '../src/providers/miupc/legacy.js';
import {registerMiupcTools,MIUPC_TOOLS} from '../src/providers/miupc/mcp-tools.js';
const student='U000000001';
const profile={codUsuario:student,codAlumno:'000000001',codNivel:'UG',codModalidadEstActual:'AC',codPeriodoActual:'202602',codPeriodoBanner:'202620',codPrograma:'TEST',codPeriodoBannerCatalogo:'202202',pidm:'1',idBanner:'0001',codCampus:'TEST',facultadId:'FAC',codProductoActual:'TEST',codLineaNegocio:'U',status:'STUDENT',ciclo:'08',correoPersonal:'private@example.test',documenIdentida:'private-id'};
const course={curso:{codCurso:'TEST01',seccion:'12345',periodo:'202620'},profe:[],horarios:[]};
const access={studentCode:student,accessToken:'private-token',expiresAt:Date.now()+300000};
const json=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status});const ok=(data:unknown)=>json({flag:true,data});
const config='apiKey:"public-config",baseURL:"https://mibe.upc.edu.pe/",tramiteBaseURL:"https://tramitesbe.upc.edu.pe/"';
function api(extra:(u:URL)=>Response){const seen:URL[]=[];const fetcher:MiupcFetch=async(input,init={})=>{const u=new URL(String(input));seen.push(u);assert.equal(init.method,'GET');assert.equal(init.redirect,'manual');assert.ok(['https://mibe.upc.edu.pe','https://tramitesbe.upc.edu.pe'].includes(u.origin));assert.equal(new Headers(init.headers).get('authorization'),access.accessToken);assert.equal(new Headers(init.headers).has('api-lambda-key'),u.origin==='https://mibe.upc.edu.pe');if(u.pathname.endsWith('/data_alumno'))return ok([profile]);if(u.pathname.endsWith('/MisCursos'))return ok([course]);return extra(u);};return{portal:new MiupcPortal(access,{apiKey:'public-config',fetcher}),seen};}
test('UPC profile verifies owner and omits personal identifiers',async()=>{const{portal}=api(()=>{throw Error('unexpected')});const r=await portal.query({kind:'profile'});assert.equal((r.data as any).ciclo,'08');assert.ok(!JSON.stringify(r).includes('private'));assert.equal((r.data as any).careerChangeHistory,'not_available');const bad=new MiupcPortal(access,{apiKey:'x',fetcher:async()=>ok([{...profile,codUsuario:'U000000002'}])});await assert.rejects(bad.query({kind:'profile'}),(e:any)=>e.code==='MIUPC_RECONNECT_REQUIRED');});
test('UPC never derives tardiness or turns an asynchronous absence response into zero',async()=>{for(const empty of [false,true]){const{portal,seen}=api(u=>{assert.equal(u.searchParams.get('CodPeriodo'),'202620');return empty?json({flag:false,error:{codigo_error:'CURSOSINASIS3'},data:{}}):ok({clasesProgramadas:'14',clasesAsistidas:'7',clasesInasistidas:'1',registrosInasistidas:[{fecha:'01/10/2026',hora:'10:00',estado:'INASISTIDA'}]});});const d=(await portal.query({kind:'attendance',courseCode:'test01'})).data as any;assert.equal(d.tardiness.count,null);assert.equal(d.status,empty?'not_reported':'reported');assert.equal(empty?d.summary:d.summary.clasesInasistidas,empty?null:'1');await assert.rejects(portal.query({kind:'attendance',courseCode:'OTHER'}));assert.equal(seen.filter(u=>u.pathname.endsWith('Inasistencias_Alumno')).length,1);}});
test('UPC grades preserve pending null and original weights',async()=>{const{portal}=api(()=>ok({notas:[{desTipoPrueba:'Trabajo',pesoPonderado:'20%',nota:null}],notaFinal:null,dscFormula:'TF'}));const d=(await portal.query({kind:'grades',courseCode:'TEST01'})).data as any;assert.equal(d.assessments[0].nota,null);assert.equal(d.assessments[0].pesoPonderado,'20%');assert.equal(d.finalGrade,null);});
test('UPC keeps catalogue, actual and Banner terms separate',async()=>{const{portal}=api(u=>{if(u.pathname.endsWith('Malla_Curricular_Alumno')){assert.equal(u.searchParams.get('codPeriodo'),'202202');return ok({niveles:[]});}if(u.pathname.endsWith('todoslostramites')){assert.equal(u.searchParams.get('periodo'),'202602');return ok({tramites:[]});}throw Error('unexpected');});await portal.query({kind:'curriculum'});await portal.query({kind:'procedures'});});
test('UPC procedure queries pin GET origins, validate own program and distinguish inboxes',async()=>{const{portal,seen}=api(u=>{if(u.pathname.endsWith('/programas'))return ok({programas:[{codigo:'TEST'}]});if(u.pathname.endsWith('/detalle'))return ok({precio:80,tiempoEntrega:'10 días',titulo:'Constancia'});if(u.pathname.endsWith('/solicitudes')){assert.equal(u.searchParams.get('estado'),'PENDING_PAYMENT,COMPLETED_PENDING_DOWNLOAD,PAYMENT_CONFIRMED,GENERATING_DOCUMENT');return ok([]);}throw Error('unexpected');});const d=(await portal.query({kind:'procedureDetails',procedure:'constancia_matricula'})).data as any;assert.equal(d.eligibility,'not_evaluated');await assert.rejects(portal.query({kind:'procedureDetails',procedure:'constancia_matricula',programId:'OTHER'}));assert.equal(seen.filter(u=>u.pathname.endsWith('/detalle')).length,1);const r=(await portal.query({kind:'procedureRequests',scope:'active'})).data as any;assert.equal(r.count,0);assert.equal(r.otherSystems[0].system,'mis_tramites_upc');});
test('UPC semantic failures do not masquerade as no records',async()=>{for(const kind of ['reservations','procedureRequests'] as const){const{portal}=api(()=>json({flag:false,error:{codigo:'DENIED'},message:'private-error',data:[]}));await assert.rejects(portal.query(kind==='reservations'?{kind}:{kind,scope:'active'}),(e:any)=>e.code==='MIUPC_INVALID_RESPONSE'&&!e.message.includes('private'));}});
test('UPC finance retains cancelled states and strips client IDs and private links',async()=>{const{portal}=api(u=>u.pathname.endsWith('ComprobanteParametros')?ok([{list_anios:[{anio:2025,default:false}]}]):ok([{criteria:'private',clienteNumero:'private-id',documentos:[{numeroDocumento:'TEST',estadoDocumentoDes:'ANULADO',monedaDocumento:'USD',montoTotal:10,numeroInterno:'private-id',url:'https://test/?token=private'}]}]));const d=(await portal.query({kind:'invoices'})).data as any;assert.equal(d.documents[0].estadoDocumentoDes,'ANULADO');assert.equal(d.documents[0].monedaDocumento,'USD');assert.ok(!JSON.stringify(d).includes('private'));await assert.rejects(portal.query({kind:'invoices',year:2099}));});
test('UPC input contract rejects raw APIs, another student, unsafe URLs and impossible dates',()=>{for(const q of [{kind:'raw',url:'https://evil.test'},{kind:'profile',studentCode:'U000000002'},{kind:'grades',courseCode:'../test'},{kind:'procedureDetails',procedure:'confirmar'}])assert.equal(miupcQuerySchema.safeParse(q).success,false);assert.throws(()=>miupcWeekRange('2026-02-30'));assert.deepEqual(miupcWeekRange(undefined,new Date('2026-10-26T01:00:00Z')),{start:'2026-10-19',end:'2026-10-25'});for(const u of ['https://test/?token=x','https://test/?codigoAlumno=U000000001','http://test/','https://u:p@test/'])assert.equal(miupcPublicLink(u),null);});
test('UPC public configuration pins both API origins',async()=>{assert.deepEqual(await loadMiupcPublicConfig(async()=>new Response(config)),{apiKey:'public-config'});await assert.rejects(loadMiupcPublicConfig(async()=>new Response(config.replace('mibe.upc.edu.pe','evil.test'))));});
const inbox=(who=student,rows=1)=>`<div id="img-user"></div><script>var url = 'https://intranet.upc.edu.pe/programas/Imagen/Fotos/Upc/0540${who.slice(1)}.jpg';var objeto = document.getElementById('img-user');objeto.style.backgroundImage = 'url(' + url + ')';</script><input id="hdPaginaTamanio" value="10">${Array.from({length:rows},(_,i)=>`<ul class="panel-table-row contenedor-${i+1}"><li><span>No. Solicitud: </span>${100+i}</li><li>Trámite de prueba</li><li>Fecha de Solicitud: 01/10/2026</li><li>TIEMPO MÁXIMO DE ATENCIÓN: 10 días</li><li>EN PROCESO</li></ul>`).join('')}`;
test('Mis Trámites parser verifies owner and reads hidden pagination rows without executing scripts',()=>{const r=parseMiupcLegacyInbox(inbox(student,12),student);assert.equal(r.count,12);assert.equal(r.pageSize,10);assert.equal(r.requests[0].requestedAt,'01/10/2026');assert.equal(r.completeHistory,'not_certified');assert.throws(()=>parseMiupcLegacyInbox(inbox('U000000002'),student));assert.throws(()=>parseMiupcLegacyInbox(inbox().replace('<li>EN PROCESO</li>',''),student));});
test('Mis Trámites SAML posts only to fixed ACS, isolates cookies and verifies final owner',async()=>{const seen:string[]=[];const client=new MiupcLegacyClient({universityId:'upc-pe',expectedStudentCode:student,cookies:[{name:'ESTSAUTH',value:'private-session',domain:'.login.microsoftonline.com'},{name:'OTHER',value:'never-send',domain:'.upn.edu.pe'}]},async(input,init={})=>{const u=new URL(String(input));seen.push((init.method??'GET')+' '+u.origin+u.pathname);assert.ok(!new Headers(init.headers).get('cookie')?.includes('never-send'));if(u.pathname==='/Autenticar/LoginUPC'){assert.equal(new Headers(init.headers).get('cookie'),'');return new Response(null,{status:302,headers:{location:'https://login.microsoftonline.com/0e0cb060-09ad-49f5-a005-68b9b49aa1f6/saml2'}});}if(u.hostname==='login.microsoftonline.com'){assert.equal(new Headers(init.headers).get('cookie'),'ESTSAUTH=private-session');return new Response(`<form method="post" action="https://mistramites.upc.edu.pe/Saml2/Acs"><input name="SAMLResponse" value="${Buffer.from(student.toLowerCase()+'@upc.edu.pe').toString('base64')}"><input name="RelayState" value="state"></form>`);}if(u.pathname==='/Saml2/Acs'){assert.equal(init.method,'POST');return new Response(null,{status:302,headers:{location:'/Bandeja/Index','set-cookie':'Session=local; Path=/; Secure'}});}assert.equal(init.method,'GET');assert.equal(new Headers(init.headers).get('cookie'),'Session=local');return new Response(inbox());});assert.equal((await client.read()).count,1);assert.equal(seen.filter(s=>s.startsWith('POST')).length,1);});
test('Mis Trámites rejects cross-university use and hostile redirects before any credential disclosure',async()=>{assert.throws(()=>new MiupcLegacyClient({universityId:'upn-pe',expectedStudentCode:student,cookies:[]}));const client=new MiupcLegacyClient({universityId:'upc-pe',expectedStudentCode:student,cookies:[]},async()=>new Response(null,{status:302,headers:{location:'https://evil.test/Saml2/Acs'}}));await assert.rejects(client.read());});
test('UPC tools work through MCP and retain a strict read-only contract',async()=>{const{McpServer}=await import('@modelcontextprotocol/sdk/server/mcp.js');const{Client}=await import('@modelcontextprotocol/sdk/client/index.js');const{InMemoryTransport}=await import('@modelcontextprotocol/sdk/inMemory.js');const server=new McpServer({name:'test',version:'1'});registerMiupcTools(server,{execute:async q=>({source:'miupc',universityId:'upc-pe',data:{kind:q.kind}})});const client=new Client({name:'test',version:'1'});const[a,b]=InMemoryTransport.createLinkedPair();try{await server.connect(a);await client.connect(b);const list=await client.listTools();assert.equal(list.tools.length,36);assert.equal(MIUPC_TOOLS.length,36);assert.ok(list.tools.every(t=>t.annotations?.readOnlyHint));const r=await client.callTool({name:'miupc_list_legacy_procedure_requests',arguments:{}});assert.equal(JSON.parse((r.content as any)[0].text).data.kind,'legacyRequests');assert.equal((await client.callTool({name:'miupc_get_attendance',arguments:{courseCode:'../peer'}})).isError,true);}finally{await client.close();await server.close();}});

const pair = generateKeyPairSync('rsa', { modulusLength: 2048 });
async function sso(options: { badState?: boolean; wrongStudent?: boolean; invalidSignature?: boolean; redirect?: string } = {}) {
  let nonce = ''; let codeVerifier = ''; let state = ''; const requests: URL[] = [];
  const mock: MiupcFetch = async (input, init = {}) => {
    const u = new URL(String(input)); requests.push(u);
    assert.equal(u.hostname, 'login.microsoftonline.com'); assert.equal(init.redirect, 'manual');
    if (u.pathname.endsWith('/authorize')) {
      nonce = u.searchParams.get('nonce')!; state = u.searchParams.get('state')!;
      assert.equal(u.searchParams.get('prompt'), 'none');
      assert.equal(new Headers(init.headers).get('cookie'), 'ESTSAUTH=existing-session');
      return new Response(null, { status: 302, headers: { location: options.redirect ?? `https://estudiante.upc.edu.pe/auth/#code=one-use-code&state=${options.badState ? 'wrong' : state}` } });
    }
    assert.equal(new Headers(init.headers).has('cookie'), false);
    if (u.pathname.endsWith('/token')) {
      codeVerifier = new URLSearchParams(String(init.body)).get('code_verifier')!; assert.ok(codeVerifier.length >= 43);
      const encode = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64url');
      const token = `${encode({ alg: 'RS256', kid: 'test-key' })}.${encode({ nonce, aud: '96437ad2-7878-4bf1-9418-3ddad181b672', tid: '0e0cb060-09ad-49f5-a005-68b9b49aa1f6', iss: 'https://login.microsoftonline.com/0e0cb060-09ad-49f5-a005-68b9b49aa1f6/v2.0', exp: Math.floor(Date.now()/1000)+3600, preferred_username: `${options.wrongStudent ? 'u000000002' : 'u000000001'}@upc.edu.pe` })}`;
      const signature = options.invalidSignature ? Buffer.from('invalid') : sign('RSA-SHA256', Buffer.from(token), pair.privateKey);
      return json({ access_token: access.accessToken, id_token: `${token}.${signature.toString('base64url')}`, expires_in: 3600 });
    }
    return json({ keys: [{ ...pair.publicKey.export({ format: 'jwk' }), kid: 'test-key', use: 'sig' }] });
  };
  return { result: authenticateMiupc({ universityId: 'upc-pe', expectedStudentCode: student, cookies: [{ name: 'ESTSAUTH', value: 'existing-session', domain: '.login.microsoftonline.com' }, { name: 'UPC', value: 'never-send', domain: '.upc.edu.pe' }] }, mock), requests };
}
test('UPC reuses only Microsoft cookies, validates a signed identity, and keeps PKCE private', async () => {
  const { result, requests } = await sso(); const a = await result;
  assert.equal(a.studentCode, student); assert.equal(a.accessToken, access.accessToken);
  assert.equal(requests.length, 3);
});
test('UPC rejects forged redirects, state mismatch, wrong accounts and invalid signatures', async () => {
  for (const options of [{ badState: true }, { wrongStudent: true }, { invalidSignature: true }, { redirect: 'https://estudiante.upc.edu.pe.evil.test/auth/#code=x' }]) {
    const { result } = await sso(options);
    await assert.rejects(result, (e: any) => e.code === 'MIUPC_RECONNECT_REQUIRED');
  }
});

test('Mis Trámites never follows a GET logout or application redirect disguised as auth',async()=>{for(const location of ['/Autenticar/Logout','/Saml2/Unknown','/Bandeja/Crear','https://login.microsoftonline.com/common/logout']){let calls=0;const client=new MiupcLegacyClient({universityId:'upc-pe',expectedStudentCode:student,cookies:[]},async()=>{calls++;return new Response(null,{status:302,headers:{location}});});await assert.rejects(client.read());assert.equal(calls,1);}});

test('UPC acepta códigos de alumno alfanuméricos', async () => {
  const code = 'U2024A1B2C';
  const fetcher: MiupcFetch = async input => {
    const u = new URL(String(input));
    if (u.pathname.endsWith('/data_alumno')) return ok([{ ...profile, codUsuario: code.toLowerCase(), codAlumno: code.slice(1).toLowerCase() }]);
    throw Error('unexpected ' + u.pathname);
  };
  const portal = new MiupcPortal({ ...access, studentCode: code }, { apiKey: 'x', fetcher });
  assert.equal(((await portal.query({ kind: 'profile' })).data as any).ciclo, '08');
  assert.throws(() => new MiupcPortal({ ...access, studentCode: 'U2024a1b2c' }, { apiKey: 'x', fetcher }));
});

test('UPC rol de exámenes no convierte una falla de la fuente en "sin exámenes"', async () => {
  for (const failed of [true, false]) {
    const { portal } = api(u => {
      assert.ok(u.pathname.endsWith('/RolExamenes/v1/RolExamen'));
      assert.equal(u.searchParams.get('CodigoPeriodo'), '202620');
      return failed ? json({ flag: false, data: null }) : ok([{ rol: [{ curso: 'TEST', fecha: '01/12/2026' }], consideraciones: '<p>Llegar 15 min antes</p>' }]);
    });
    const d = (await portal.query({ kind: 'examSchedule' })).data as any;
    if (failed) { assert.equal(d.status, 'unavailable'); assert.equal(d.exams, null); }
    else { assert.equal(d.status, 'reported'); assert.equal(d.exams.length, 1); assert.equal(d.considerations, 'Llegar 15 min antes'); }
  }
});

test('UPC catálogos de trámites solo publican enlaces seguros y no evalúan elegibilidad', async () => {
  const { portal } = api(u => {
    assert.ok(u.pathname.endsWith('/Tramites/v1/tramites/OtrosTramites'));
    return ok([{ titulo: 'Carta', descripcion: '<b>Solicitud</b>', url: 'https://test/?token=private' }]);
  });
  const d = (await portal.query({ kind: 'otherProcedures' })).data as any;
  assert.deepEqual(d, [{ title: 'Carta', description: 'Solicitud', url: null, externalAccessVerified: false, eligibility: 'not_evaluated' }]);
});

test('UPC lecturas adicionales: solo las registradas por el host y con su bandeja enlazada', async () => {
  const { portal: bare } = api(() => { throw Error('unexpected'); });
  await assert.rejects(bare.query({ kind: 'extension', name: 'otraBandeja' }), (e: any) => e.code === 'MIUPC_UNAVAILABLE');
  await assert.rejects(bare.query({ kind: 'extension', name: 'toString' }), (e: any) => e.code === 'MIUPC_UNAVAILABLE');
  assert.equal(miupcQuerySchema.safeParse({ kind: 'extension', name: '../x' }).success, false);
  const fetcher: MiupcFetch = async input => {
    const u = new URL(String(input));
    if (u.pathname.endsWith('/data_alumno')) return ok([profile]);
    if (u.pathname.endsWith('/solicitudes')) return ok([]);
    throw Error('unexpected ' + u.pathname);
  };
  const portal = new MiupcPortal(access, { apiKey: 'x', fetcher, extensions: {
    otraBandeja: { read: async () => ({ data: { count: 1 }, notes: ['Fuente separada.'] }), inbox: { system: 'power_apps_upc', tool: 'miupc_list_otra_bandeja' } },
  } });
  const r = await portal.query({ kind: 'extension', name: 'otraBandeja' });
  assert.deepEqual(r.data, { count: 1 });
  assert.ok((r.notes as string[]).includes('Fuente separada.'));
  const inbox = (await portal.query({ kind: 'procedureRequests', scope: 'active' })).data as any;
  assert.deepEqual(inbox.otherSystems[1], { system: 'power_apps_upc', tool: 'miupc_list_otra_bandeja', separateInbox: true });
  assert.deepEqual(inbox.otherSystems[2], { system: 'socrates', verified: false });
});

test('UPC registra tools adicionales del host sin pisar las incluidas', async () => {
  const { McpServer } = await import('@modelcontextprotocol/sdk/server/mcp.js');
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { InMemoryTransport } = await import('@modelcontextprotocol/sdk/inMemory.js');
  const duplicate = new McpServer({ name: 'test', version: '1' });
  assert.throws(() => registerMiupcTools(duplicate, { extraTools: [{ name: 'miupc_get_profile', extension: 'otraBandeja', description: 'x' }] }));
  assert.throws(() => registerMiupcTools(new McpServer({ name: 'test', version: '1' }), { extraTools: [{ name: 'upn_otra', extension: 'otraBandeja', description: 'x' }] }));
  const server = new McpServer({ name: 'test', version: '1' });
  const seen: unknown[] = [];
  registerMiupcTools(server, {
    execute: async q => { seen.push(q); return { source: 'miupc', universityId: 'upc-pe', data: {} }; },
    extraTools: [{ name: 'miupc_list_otra_bandeja', extension: 'otraBandeja', description: 'Otra bandeja.' }],
  });
  const client = new Client({ name: 'test', version: '1' });
  const [a, b] = InMemoryTransport.createLinkedPair();
  try {
    await server.connect(a); await client.connect(b);
    const tools = (await client.listTools()).tools;
    assert.equal(tools.length, 37);
    assert.ok(tools.find(t => t.name === 'miupc_list_otra_bandeja')?.annotations?.readOnlyHint);
    await client.callTool({ name: 'miupc_list_otra_bandeja', arguments: {} });
    assert.deepEqual(seen, [{ kind: 'extension', name: 'otraBandeja' }]);
  } finally { await client.close(); await server.close(); }
});

for (const [kind, code] of [['academicStatus', 'SITACAD1'], ['curriculum', 'MALLACURR1']] as const) {
  test(`${kind} preserves the portal's unavailable state without returning an empty record or private text`, async () => {
    const { portal } = api(() => json({ flag: false, data: [], error: { codigo_error: code, descripcion: 'private' } }));
    const result = await portal.query({ kind });
    assert.deepEqual(result.data, { status: 'unavailable', reason: 'upstream_error', sourceErrorCode: code });
    assert.ok(!JSON.stringify(result).includes('private'));
    for (const [codigo_error, data] of [['OTHER', []], [code, [{}]], [code, null]]) {
      const unexpected = api(() => json({ flag: false, data, error: { codigo_error } }));
      await assert.rejects(unexpected.portal.query({ kind }), { code: 'MIUPC_INVALID_RESPONSE' });
    }
  });
}

test('academic status uses the catalog term and the current Banner term', async () => {
  const { portal } = api(url => {
    assert.equal(url.searchParams.get('codPeriodo'), profile.codPeriodoBannerCatalogo);
    assert.equal(url.searchParams.get('codPeriodoActual'), profile.codPeriodoBanner);
    return ok({ requisitosEgreso: [], pidm: 'private' });
  });
  assert.deepEqual((await portal.query({ kind: 'academicStatus' })).data, { requisitosEgreso: [] });
});
