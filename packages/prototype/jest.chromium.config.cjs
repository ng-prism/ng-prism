const { readFileSync } = require('fs');

// Reading the SWC compilation config for the spec files
const swcJestConfig = JSON.parse(readFileSync(`${__dirname}/.spec.swcrc`, 'utf-8'));

// Disable .swcrc look-up by SWC core because we're passing in swcJestConfig ourselves
swcJestConfig.swcrc = false;

// The specs that show the view of the prototypes in Chromium, in a host simulated with Playwright (src/__test-utils__/
// host-sim.ts). They run as their own target, `test-chromium`, and not in `test`, as the core's do: in CI, `test` runs
// on Nx Cloud agents that have no Chromium. Like `test`, they run the app's real toolchain (see jest.config.cjs).
module.exports = {
    displayName: 'prototype:chromium',
    preset: '../../jest.preset.js',
    testEnvironment: 'node',
    testMatch: ['**/*.chromium.spec.ts'],
    // Each spec compiles prototypes with the app's own Angular compiler and loads them in Chromium.
    testTimeout: 60000,
    transform: {
        '^.+\\.[mc]?[tj]s$': ['@swc/jest', swcJestConfig]
    },
    transformIgnorePatterns: ['node_modules/(?!.*\\.mjs$|@angular|@modelcontextprotocol|zod)'],
    moduleFileExtensions: ['ts', 'js', 'mjs', 'html'],
    coverageDirectory: 'test-output/jest/coverage'
};
