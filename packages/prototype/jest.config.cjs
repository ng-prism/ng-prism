const { readFileSync } = require('fs');

// Reading the SWC compilation config for the spec files
const swcJestConfig = JSON.parse(readFileSync(`${__dirname}/.spec.swcrc`, 'utf-8'));

// Disable .swcrc look-up by SWC core because we're passing in swcJestConfig ourselves
swcJestConfig.swcrc = false;

module.exports = {
    displayName: 'prototype',
    preset: '../../jest.preset.js',
    testEnvironment: 'node',
    // Compiling a prototype runs the app's own Angular compiler, which takes its time on a cold cache.
    testTimeout: 60000,
    // The specs that drive Chromium run in their own target (test-chromium), which needs a browser installed.
    testPathIgnorePatterns: ['/node_modules/', '\\.chromium\\.spec\\.ts$'],
    transform: {
        '^.+\\.[mc]?[tj]s$': ['@swc/jest', swcJestConfig]
    },
    // The MCP SDK and zod ship ES modules that Jest would otherwise load untransformed.
    transformIgnorePatterns: ['node_modules/(?!.*\\.mjs$|@angular|@modelcontextprotocol|zod)'],
    moduleFileExtensions: ['ts', 'js', 'mjs', 'html'],
    coverageDirectory: 'test-output/jest/coverage'
};
