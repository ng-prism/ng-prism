const { readFileSync } = require('fs');

// Reading the SWC compilation config for the spec files
const swcJestConfig = JSON.parse(readFileSync(`${__dirname}/.spec.swcrc`, 'utf-8'));

// Disable .swcrc look-up by SWC core because we're passing in swcJestConfig ourselves
swcJestConfig.swcrc = false;

module.exports = {
    displayName: 'mcp',
    preset: '../../jest.preset.js',
    testEnvironment: 'node',
    transform: {
        '^.+\\.[mc]?[tj]s$': ['@swc/jest', swcJestConfig]
    },
    // The MCP SDK and zod ship ES modules that Jest would otherwise load untransformed.
    transformIgnorePatterns: ['node_modules/(?!.*\\.mjs$|@angular|@modelcontextprotocol|zod)'],
    moduleFileExtensions: ['ts', 'js', 'mjs', 'html'],
    coverageDirectory: 'test-output/jest/coverage'
};
