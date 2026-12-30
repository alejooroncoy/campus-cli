const assert = require('node:assert/strict');
const pkg = require('../package.json');
const manifest = require('../server.json');

const npmPackages = manifest.packages.filter(
  entry => entry.registryType === 'npm' && entry.identifier === pkg.name,
);

assert.equal(npmPackages.length, 1, 'server.json must declare exactly one npm package matching package.json#name');
assert.equal(manifest.version, pkg.version, 'Update server.json#version to match package.json#version');
assert.equal(npmPackages[0].version, pkg.version, 'Update the npm package version in server.json to match package.json#version');

console.log(`MCP Registry manifest matches ${pkg.name}@${pkg.version}`);
