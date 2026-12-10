import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {productionBuildInfo,readMainRevision} from './production-build.mjs';
import {siteProduction as policy,legacyProductionRecovery as legacy} from './production-policy.mjs';
import {publishSite,jsonApi} from '../../scripts/publish-site-production.mjs';

const revision='b'.repeat(40), previous='a'.repeat(40);
const env={VERCEL_ENV:'production',VERCEL_GIT_PROVIDER:'github',VERCEL_GIT_COMMIT_REF:'main',VERCEL_GIT_COMMIT_SHA:revision,VERCEL_GIT_REPO_OWNER:'alejooroncoy',VERCEL_GIT_REPO_SLUG:'campus-cli'};
test('production builds require current GitHub main; local and preview builds remain usable',async()=>{
  assert.equal((await productionBuildInfo(env,async()=>revision)).revision,revision);
  for(const patch of [{VERCEL_GIT_PROVIDER:''},{VERCEL_GIT_COMMIT_REF:'codex/stale'},{VERCEL_GIT_COMMIT_SHA:''},{VERCEL_GIT_REPO_OWNER:'other'}])await assert.rejects(productionBuildInfo({...env,...patch},async()=>revision));
  await assert.rejects(productionBuildInfo(env,async()=>previous),/superseded/);
  assert.equal((await productionBuildInfo({},async()=>{throw Error('Do not query GitHub locally');})).environment,'development');
});

function fixture(options={}) {
  const mutations=[];const initialId=options.recoveryCurrent?legacy.deploymentId:'dpl_previous';let liveId=initialId,mainReads=0,aliasReads=0;
  const currentRevision=options.recoveryCurrent?legacy.revision:previous;
  const current={id:initialId,projectId:policy.projectId,target:'production',readyState:'READY',source:options.unknownCurrent?'cli':'git',
    meta:{githubCommitSha:currentRevision,githubCommitRef:'main'},gitSource:{type:'github',ref:'main',sha:currentRevision},...(options.currentDeployment??{})};
  const deployment={id:'dpl_candidate',projectId:policy.projectId,source:'git',target:'production',readyState:'READY',meta:{githubCommitRef:'main',githubCommitSha:revision,githubCommitOrg:'alejooroncoy',githubCommitRepo:'campus-cli'},...(options.deployment??{})};
  const project={autoAssignCustomDomains:false,link:{productionBranch:'main',org:'alejooroncoy',repo:'campus-cli'},...(options.project??{})};
  const run={head_sha:revision,head_branch:'main',event:'push',status:'completed',conclusion:'success',head_repository:{full_name:policy.repository},...(options.run??{})};
  const github=async path=>{
    if(path.includes('/git/ref/')){mainReads++;return {object:{sha:options.stale||options.advanceMain&&mainReads>=3?previous:revision}};}
    // El índice de GitHub para los filtros va con retraso: con status=, head_sha=, branch= o event=, una ejecución recién terminada no aparece.
    if(path.includes('/actions/')){
      if(options.indexLag&&/[?&](status|head_sha|branch|event)=/.test(path))return {workflow_runs:[]};
      // Con muchas ejecuciones de PRs, la de main puede caer en la segunda página.
      if(options.runOnPage2){const prRun={...run,head_sha:previous,event:'pull_request',head_branch:'codex/otro'};return {workflow_runs:/[?&]page=1(&|$)/.test(path)?Array(100).fill(prRun):[run]};}
      return {workflow_runs:[run]};
    }
    if(path.includes('/compare/'))return {status:options.comparison??'ahead'};
    throw Error('Unexpected GitHub request '+path);
  };
  const vercel=async(path,body)=>{
    if(body!==undefined){mutations.push({path,body});liveId=deployment.id;return {alias:body.alias};}
    if(path===`/v9/projects/${policy.projectId}`)return project;
    if(path.startsWith('/v6/deployments'))return {deployments:options.noDeployment?[]:[{uid:deployment.id,source:deployment.source,meta:deployment.meta}]};
    if(path===`/v13/deployments/${deployment.id}`)return deployment;
    if(path===`/v13/deployments/${initialId}`)return current;
    if(path.startsWith('/v4/aliases/')){aliasReads++;return {projectId:policy.projectId,deploymentId:options.concurrent&&aliasReads===2?'dpl_other':liveId};}
    throw Error('Unexpected Vercel request '+path);
  };
  return {mutations,input:{revision,github,vercel,attempts:1,wait:async()=>{},liveInfo:async()=>liveId===deployment.id
    ? {revision,branch:'main',environment:'production'} : {...{revision:legacy.revision,branch:'main',environment:'production'},...(options.legacyManifest??{})}}};
}
test('publishes a just-finished CI run that GitHub has not indexed by any filter yet',async()=>{
  const f=fixture({indexLag:true});await publishSite(f.input);
  assert.deepEqual(f.mutations,[{path:'/v2/deployments/dpl_candidate/aliases',body:{alias:'campuscli.com'}}]);
});
test('finds the main CI run beyond the first page of PR runs',async()=>{
  const f=fixture({runOnPage2:true});await publishSite(f.input);
  assert.deepEqual(f.mutations,[{path:'/v2/deployments/dpl_candidate/aliases',body:{alias:'campuscli.com'}}]);
});
test('only checked current main can move the production domain and auto-aliasing stays off',async()=>{
  const f=fixture();const result=await publishSite(f.input);
  assert.equal(result.revision,revision);
  assert.deepEqual(f.mutations,[{path:'/v2/deployments/dpl_candidate/aliases',body:{alias:'campuscli.com'}}]);
});
for(const [name,options] of [
  ['stale main',{stale:true}],['main advanced while waiting',{advanceMain:true}],
  ['CLI upload',{deployment:{source:'cli'}}],['no matching deployment',{noDeployment:true}],
  ['preview build',{deployment:{target:'preview'}}],['another project',{deployment:{projectId:'prj_other'}}],
  ['failed build',{deployment:{readyState:'ERROR'}}],['unfinished build',{deployment:{readyState:'BUILDING'}}],
  ['failed CI',{run:{conclusion:'failure'}}],['unfinished CI',{run:{status:'in_progress',conclusion:null}}],['PR CI',{run:{event:'pull_request'}}],['foreign CI',{run:{head_repository:{full_name:'other/repo'}}}],
  ['automatic domain assignment enabled',{project:{autoAssignCustomDomains:true}}],
  ['older production revision',{comparison:'behind'}],['unrelated history',{comparison:'diverged'}],
  ['unknown current provenance',{unknownCurrent:true}],['concurrent publication',{concurrent:true}],
])test(`refuses ${name} before changing any domain`,async()=>{
  const f=fixture(options);await assert.rejects(publishSite(f.input));assert.deepEqual(f.mutations,[]);
});
test('release API errors do not disclose provider bodies or forward credentials to another origin',async()=>{
  const api=jsonApi('https://api.vercel.com','PRIVATE-TOKEN',async()=>new Response('PRIVATE-TOKEN',{status:401}));
  await assert.rejects(api('/v9/projects/test'),error=>!error.message.includes('PRIVATE-TOKEN')&&error.message.includes('401'));
  await assert.rejects(api('https://untrusted.invalid/'),/origin/);
});
test('manual recovery replaces only the explicitly approved legacy CLI build and then returns to normal publication',async()=>{
  const f=fixture({recoveryCurrent:true,unknownCurrent:true});
  const result=await publishSite({...f.input,recoverLegacyDeploymentId:legacy.deploymentId});
  assert.equal(result.recoveredLegacyDeploymentId,legacy.deploymentId);
  assert.equal(f.mutations.length,1);
  const normal=await publishSite(f.input);
  assert.equal(normal.recoveredLegacyDeploymentId,undefined);
  assert.equal(f.mutations.length,1,'el mismo Git build ya publicado no cambia el dominio');
});
for(const [name,options,input] of [
  ['no manual choice',{},{}],
  ['another requested legacy ID',{}, {recoverLegacyDeploymentId:'dpl_not_approved'}],
  ['another bound deployment',{recoveryCurrent:false}, {recoverLegacyDeploymentId:legacy.deploymentId}],
  ['another project',{currentDeployment:{projectId:'prj_other'}}, {recoverLegacyDeploymentId:legacy.deploymentId}],
  ['another target',{currentDeployment:{target:'preview'}}, {recoverLegacyDeploymentId:legacy.deploymentId}],
  ['unready current deployment',{currentDeployment:{readyState:'ERROR'}}, {recoverLegacyDeploymentId:legacy.deploymentId}],
  ['changed legacy SHA',{currentDeployment:{meta:{githubCommitSha:previous,githubCommitRef:'main'}}}, {recoverLegacyDeploymentId:legacy.deploymentId}],
  ['changed source ref',{currentDeployment:{gitSource:{type:'github',ref:'other',sha:legacy.revision}}}, {recoverLegacyDeploymentId:legacy.deploymentId}],
  ['changed manifest SHA',{legacyManifest:{revision:previous}}, {recoverLegacyDeploymentId:legacy.deploymentId}],
  ['changed manifest branch',{legacyManifest:{branch:'other'}}, {recoverLegacyDeploymentId:legacy.deploymentId}],
  ['preview manifest',{legacyManifest:{environment:'preview'}}, {recoverLegacyDeploymentId:legacy.deploymentId}],
  ['failed CI',{run:{conclusion:'failure'}}, {recoverLegacyDeploymentId:legacy.deploymentId}],
  ['CLI candidate',{deployment:{source:'cli'}}, {recoverLegacyDeploymentId:legacy.deploymentId}],
  ['stale main',{stale:true}, {recoverLegacyDeploymentId:legacy.deploymentId}],
  ['older candidate',{comparison:'behind'}, {recoverLegacyDeploymentId:legacy.deploymentId}],
  ['unrelated candidate',{comparison:'diverged'}, {recoverLegacyDeploymentId:legacy.deploymentId}],
  ['concurrent publication',{concurrent:true}, {recoverLegacyDeploymentId:legacy.deploymentId}],
])test(`manual recovery refuses ${name} before changing any domain`,async()=>{
  const f=fixture({recoveryCurrent:true,unknownCurrent:true,...options});
  await assert.rejects(publishSite({...f.input,...input}));assert.deepEqual(f.mutations,[]);
});
test('publisher credentials are confined to protected main and successful push CI, never PR code or artifacts',async()=>{
  const workflow=await readFile(new URL('../../.github/workflows/site-production.yml',import.meta.url),'utf8');
  assert.match(workflow,/branches: \[main\]/);assert.match(workflow,/environment:\s+name: Production/);
  assert.match(workflow,/github\.event\.workflow_run\.event == 'push'/);
  assert.match(workflow,/github\.event\.workflow_run\.head_repository\.full_name == github\.repository/);
  assert.match(workflow,/ref: main/);assert.match(workflow,/persist-credentials: false/);
  assert.doesNotMatch(workflow,/pull_request_target|download-artifact/);
  assert.match(workflow,/SITE_RECOVER_LEGACY_DEPLOYMENT_ID: \$\{\{ github\.event_name == 'workflow_dispatch' && inputs\.legacy_deployment_id \|\| '' \}\}/);
});

test('el build verifica main por git cuando la API de GitHub responde 403',async()=>{
 const sha='a'.repeat(40),other='b'.repeat(40);
 const api=(status,body)=>async()=>new Response(JSON.stringify(body),{status});
 assert.equal(await readMainRevision({fetchImpl:api(200,{object:{sha}}),lsRemote:async()=>{throw Error('no debe usarse');}}),sha);
 assert.equal(await readMainRevision({fetchImpl:api(403,{message:'rate limit'}),lsRemote:async()=>other}),other);
 assert.equal(await readMainRevision({fetchImpl:async()=>{throw Error('red');},lsRemote:async()=>other}),other);
 assert.equal(await readMainRevision({fetchImpl:api(200,{object:{sha:'nope'}}),lsRemote:async()=>other}),other);
 await assert.rejects(readMainRevision({fetchImpl:api(403,{}),lsRemote:async()=>'basura'}),/Cannot verify main \(403/);
 await assert.rejects(readMainRevision({fetchImpl:api(500,{}),lsRemote:async()=>{throw Error('git');}}),/refusing production build/);
});
