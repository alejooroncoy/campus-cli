import {execFile} from 'node:child_process';
import {writeFile} from 'node:fs/promises';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {siteProduction, validRevision} from './production-policy.mjs';

export async function productionBuildInfo(env, readMain) {
  const info = {environment:env.VERCEL_ENV ?? 'development',branch:env.VERCEL_GIT_COMMIT_REF ?? null,revision:env.VERCEL_GIT_COMMIT_SHA ?? null};
  if (info.environment !== 'production') return info;
  if (env.VERCEL_GIT_PROVIDER !== 'github' || info.branch !== siteProduction.branch
    || `${env.VERCEL_GIT_REPO_OWNER}/${env.VERCEL_GIT_REPO_SLUG}` !== siteProduction.repository
    || !validRevision(info.revision)) throw Error('Production builds require GitHub main provenance. Local uploads are not a publication path.');
  if (await readMain() !== info.revision) throw Error('Production build superseded by a newer main commit.');
  return info;
}

const run = promisify(execFile);
const lsRemoteMain = async () => {
  const {stdout} = await run('git', ['ls-remote', `https://github.com/${siteProduction.repository}.git`, 'refs/heads/main'], {timeout:15000});
  return stdout.split(/\s+/)[0];
};

/**
 * Commit actual de main. La API REST de GitHub sin token responde 403 cuando las máquinas
 * compartidas de Vercel agotan el límite por IP, y el build de producción fallaba sin motivo.
 * En ese caso se pregunta por git (ls-remote), que no tiene ese límite. Si ninguna de las dos
 * responde un SHA válido, el build se niega igual que antes.
 */
export async function readMainRevision({fetchImpl = fetch, lsRemote = lsRemoteMain} = {}) {
  let apiStatus = 'sin respuesta';
  try {
    const response = await fetchImpl(`https://api.github.com/repos/${siteProduction.repository}/git/ref/heads/main`, {
      headers:{accept:'application/vnd.github+json','cache-control':'no-cache'}, signal:AbortSignal.timeout(15000),
    });
    if (response.ok) {
      const sha = (await response.json()).object?.sha;
      if (validRevision(sha)) return sha;
      apiStatus = 'SHA inválido';
    } else apiStatus = String(response.status);
  } catch {}
  try {
    const sha = await lsRemote();
    if (validRevision(sha)) return sha;
  } catch {}
  throw Error(`Cannot verify main (${apiStatus}, git ls-remote sin SHA válido); refusing production build.`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const info = await productionBuildInfo(process.env, () => readMainRevision());
  await writeFile(new URL('../public/build-info.json', import.meta.url), JSON.stringify(info)+'\n');
  console.log(`Site build provenance: ${info.environment} ${info.branch ?? 'local'} ${info.revision ?? 'unpublished'}`);
}
