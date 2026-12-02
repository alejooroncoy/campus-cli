export const siteProduction = Object.freeze({
  repository: 'alejooroncoy/campus-cli',
  branch: 'main',
  projectId: 'prj_CkhlyuZVXCUt84OO6fMZ1EIaQNH0',
  teamId: 'team_mVVBjiP5PenZCKAkOxUg1EoK',
  domains: ['campuscli.com'],
});
export const validRevision = value => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value);

// Recuperación puntual autorizada el 2026-12-02. Nunca admite otro upload local.
// Solo se activa con el ID explícito en un workflow_dispatch de Production.
export const legacyProductionRecovery = Object.freeze({
  deploymentId: 'dpl_2Z2nAp8d21LKjK9yXf72zcWVxXPj',
  revision: 'eb2524d61ed79dce2f8bf21d58bf3b85db9b08fa',
});

export function assertProductionDeployment(deployment, revision) {
  const meta = deployment.meta ?? {};
  if (deployment.projectId !== siteProduction.projectId || deployment.source !== 'git'
    || deployment.target !== 'production' || deployment.readyState !== 'READY'
    || meta.githubCommitRef !== siteProduction.branch || meta.githubCommitSha !== revision
    || `${meta.githubCommitOrg}/${meta.githubCommitRepo}` !== siteProduction.repository) {
    throw Error('Publication refused: expected a ready Git deployment of current main in the Campus project.');
  }
}
