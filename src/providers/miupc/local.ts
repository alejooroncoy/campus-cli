import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {loadSession,loadOrRefreshSession} from '../blackboard/auth/session.js';
import type {Session} from '../blackboard/types.js';
import {createClient} from '../blackboard/api/client.js';
import {getMe} from '../blackboard/api/courses.js';
import {launchPersistentContextSafe} from '../../browser-install.js';
import {authenticateMiupc,MiupcPortal,MiupcPortalError,miupcQuerySchema,loadMiupcPublicConfig,type MiupcQuery} from './service.js';
import {MiupcLegacyClient} from './legacy.js';

// Use only the authenticated Blackboard /users/me response. Microsoft must
// still sign an identity matching this code before we can query the portal.
export function miupcStudentCode(me: { studentId?: unknown; userName?: unknown; contact?: { email?: unknown } } | null) {
  const email = me?.contact?.email;
  const emailCode = typeof email === 'string' && email.toLowerCase().endsWith('@upc.edu.pe')
    ? email.slice(0, -'@upc.edu.pe'.length) : undefined;
  const codes = [me?.studentId, me?.userName, emailCode]
    .filter((value): value is string => typeof value === 'string' && value.length === 10 && /^U[A-Z0-9]{9}$/i.test(value))
    .map(value => value.toUpperCase());
  if (!codes.length || codes.some(code => code !== codes[0])) {
    throw new MiupcPortalError('MIUPC_INVALID_RESPONSE', 'No se pudo verificar un código de alumno único en Blackboard.');
  }
  return codes[0];
}

export async function queryLocalMiupc(raw:MiupcQuery){
  const query=miupcQuerySchema.parse(raw);
  let session=loadSession();
  // An expired local timestamp is not an identity assertion. The server must
  // still verify these cookies with users/me before any portal SSO is used.
  if(!session){try{const file=path.join(os.homedir(),'.blackboard-cli','session.json');if(!fs.lstatSync(file).isSymbolicLink())session=JSON.parse(fs.readFileSync(file,'utf8')) as Session;}catch{}}
  const reconnect=()=>new MiupcPortalError('MIUPC_RECONNECT_REQUIRED','Renueva tu acceso UPC con campus login --university upc-pe.');
  if(!session)throw reconnect();
  if((session.universityId??'upc-pe')!=='upc-pe')throw new MiupcPortalError('MIUPC_WRONG_UNIVERSITY','Mi UPC requiere una sesión UPC.');
  if(session.expiresAt&&session.expiresAt<=Date.now()){session=await loadOrRefreshSession();if(!session)throw reconnect();if((session.universityId??'upc-pe')!=='upc-pe')throw reconnect();}
  const me = await getMe(createClient(session)).catch(error => {
    if (error?.code === 'SESSION_EXPIRED') throw reconnect();
    throw new MiupcPortalError('MIUPC_UNAVAILABLE', 'No se pudo consultar tu identidad en Blackboard. Intenta nuevamente.');
  });
  const expectedStudentCode = miupcStudentCode(me);
  const context=await launchPersistentContextSafe(path.join(os.homedir(),'.blackboard-cli','browser-profile'),{headless:true});
  let cookies;try{cookies=await context.cookies('https://login.microsoftonline.com');}finally{await context.close();}
  const access=await authenticateMiupc({universityId:'upc-pe',cookies,expectedStudentCode});
  const config=await loadMiupcPublicConfig();
  const legacy=new MiupcLegacyClient({universityId:'upc-pe',cookies,expectedStudentCode});
  return new MiupcPortal(access,{...config,readLegacyRequests:()=>legacy.read()}).query(query);
}
