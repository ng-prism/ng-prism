import { builtinModules } from 'node:module';
import { join } from 'node:path';
import js from '@eslint/js';
import globals from 'globals';
import angular from 'angular-eslint';
import tseslint from 'typescript-eslint';
import stylistic from '@stylistic/eslint-plugin';
import unusedImports from 'eslint-plugin-unused-imports';
import importPlugin from 'eslint-plugin-import';
import prettierRecommended from 'eslint-plugin-prettier/recommended';

// Test-only code inside packages/: specs and the folders the builds leave out
// (see `exclude` in each tsconfig.lib.json). The project rules below skip it.
const TEST_ONLY = ['**/*.spec.ts', '**/__fixtures__/**', '**/__mocks__/**', '**/__test-utils__/**'];

/**
 * Rules no plugin ships. `deprecated-format` keeps every `@deprecated` tag in
 * the shape AGENTS.md asks for (since and removal version), so a consumer
 * reading the IDE tooltip knows how long the old API stays. Comments are not
 * part of the AST, so `no-restricted-syntax` cannot express it.
 */
const prism = {
    rules: {
        'deprecated-format': {
            meta: {
                type: 'suggestion',
                schema: [],
                messages: {
                    format: 'Start the @deprecated text with "Deprecated since X.Y.Z, removed in X.Y.Z." on the same line.'
                }
            },
            create(context) {
                return {
                    Program() {
                        for (const comment of context.sourceCode.getAllComments()) {
                            if (comment.type !== 'Block') continue;

                            // A tag starts a comment line; `@deprecated` inside prose or backticks is not one.
                            for (const match of comment.value.matchAll(/^[\s*]*@deprecated\b(.*)$/gm)) {
                                if (/^\s+Deprecated since \d+\.\d+\.\d+, removed in \d+\.\d+\.\d+\./.test(match[1])) continue;

                                // comment.value starts after the opening `/*`.
                                const start = comment.range[0] + 2 + match.index + match[0].indexOf('@');

                                context.report({
                                    loc: { start: context.sourceCode.getLocFromIndex(start), end: context.sourceCode.getLocFromIndex(start + match[0].trim().length) },
                                    messageId: 'format'
                                });
                            }
                        }
                    }
                };
            }
        }
    }
};

// Every Node built-in, with and without `node:`, and its subpaths (`fs/promises`). Depending on the Node version,
// `builtinModules` leaves out the ones that only exist with the prefix, such as `node:test`, or lists them with it:
// `node:` covers them either way. Anchored, because a gitignore-style pattern `util` would also match `./util/x.js`.
const NODE_BUILTIN_NAMES = [...new Set(builtinModules.map((name) => name.replace(/^node:/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))];
const NODE_BUILTINS = `^(?:node:.+|(?:${NODE_BUILTIN_NAMES.join('|')})(?:/.+)?)$`;

export default [
    {
        // Each entry is either root-anchored (only <workspaceRoot>/<name>)
        // or prefixed with `**/` for any depth, depending on where the
        // generated directory is created. In flat-config ignores a bare name
        // without `**/` matches only at the root, unlike .gitignore:
        // `nx build` writes to packages/*/dist, Jest to
        // packages/*/test-output/jest/coverage. Both would slip through
        // without `**/`.
        ignores: [
            // Generated build/test output, per package, hence `**/`.
            '**/dist',
            '**/out-tsc',
            '**/node_modules',
            '**/coverage',
            // Angular build cache, created per Angular workspace, here
            // test-workspace/.angular.
            '**/.angular',
            // `join(workspaceRoot, 'ng-prism-cache')` (see
            // builder/shared/prism-pipeline.ts): never per package, but per
            // workspace, and since test-workspace is linted too there are
            // two: the generated prism-manifest.ts also lives under
            // test-workspace/ng-prism-cache/, not only at the repo root.
            '**/ng-prism-cache',

            // Fixed directories at the workspace root. Nothing creates them
            // per package, so root-anchored without `**/`.
            '.nx',
            '.claude',
            '.superpowers',
            '.posts',
            // Verdaccio local-registry storage, always tmp/local-registry/
            // storage at the repo root. Same reasoning as the `/tmp` entry in
            // .prettierignore; unlike dist/out-tsc/coverage above, not per
            // package.
            'tmp',

            // Generated or fixed-shape CommonJS tooling. ESLint never went
            // beyond `**/*.ts`/`**/*.html` here, so no rule ever hit these
            // files; that was an accident, now it is a decision (an earlier
            // autofix silently removed a `/* eslint-disable */` from
            // jest.config.cjs because it had no effect). jest.preset.js and
            // the seven jest.config.cjs files are Nx-generated boilerplate; a
            // Node rule set for them would be undone by the next Nx generator
            // run. eslint.config.mjs is the lint config itself.
            // scripts/check-declared-deps.mjs is not ignored (see its `files`
            // block below): it is hand-written logic, not boilerplate, and
            // runs in `npm run check` and CI.
            'jest.preset.js',
            '**/jest.config.cjs',
            'eslint.config.mjs',

            '**/plugin-registry.ts',
            '**/.DS_Store'
        ]
    },

    // ──── TypeScript ────
    { ...js.configs.recommended, files: ['**/*.ts'] },
    { ...importPlugin.flatConfigs.recommended, files: ['**/*.ts'] },
    { ...prettierRecommended, files: ['**/*.ts'] },
    ...tseslint.configs.recommended.map((config) => ({ ...config, files: ['**/*.ts'] })),
    ...angular.configs.tsRecommended.map((config) => ({
        ...config,
        files: ['**/*.ts'],
        processor: angular.processInlineTemplates
    })),
    {
        files: ['**/*.ts'],
        plugins: {
            '@stylistic': stylistic,
            'unused-imports': unusedImports
        },
        settings: {
            'import/resolver': {
                typescript: {
                    // Absolute, anchored at this file. Every target inferred by
                    // @nx/eslint/plugin runs with `cwd: <projectRoot>`, where
                    // relative paths resolve to nothing
                    // (`packages/ng-prism/packages/*/tsconfig.lib.json`). The
                    // resolver then finds nothing, import/order puts the
                    // affected specifiers in a different group, and the same
                    // file lints differently depending on where it is run from.
                    // Seen on test-ui-kit-prism/src/main.ts: clean from the repo
                    // root, an import/order finding from inside test-workspace.
                    project: [join(import.meta.dirname, 'tsconfig.base.json'), join(import.meta.dirname, 'packages/*/tsconfig.lib.json')],
                    noWarnOnMultipleProjects: true
                },
                node: true
            }
        },
        rules: {
            // no-unsafe-optional-chaining and no-case-declarations are `error`
            // in js.configs.recommended and stay there; they are not style
            // rules. no-unsafe-optional-chaining catches `(a?.b).c`, a
            // guaranteed TypeError once the optional short-circuits;
            // no-case-declarations catches a `const` in a `case` that leaks
            // into the whole switch block. With `--max-warnings 0`,
            // downgrading to `warn` would only turn the message yellow; the run
            // fails either way, so keep the severity that fits.

            // unused-imports/no-unused-vars covers the same case, also
            // autofixes unused imports and already honours the `_` prefix
            // convention (see below). With both rules on, every unused value
            // is reported twice with different ignore patterns:
            // @typescript-eslint/no-unused-vars does not know the `_` prefix
            // and fires on correctly named parameters too.
            '@typescript-eslint/no-unused-vars': 'off',
            '@typescript-eslint/no-unused-expressions': 'off',
            '@typescript-eslint/no-non-null-assertion': 'off',
            '@typescript-eslint/no-explicit-any': 'off',
            '@typescript-eslint/no-empty-function': ['warn', { allow: ['arrowFunctions'] }],
            '@angular-eslint/no-output-on-prefix': 'off',
            '@angular-eslint/prefer-standalone': 'off',
            '@angular-eslint/prefer-on-push-component-change-detection': ['warn'],

            // Cross-package resolution goes through npm workspaces and
            // customConditions: ["@org/source"], which the resolver does not
            // follow. The typecheck target covers it.
            'import/no-unresolved': 'off',

            // ──── Stylistic ────
            //
            // Only rules that eslint-config-prettier does not turn off, i.e.
            // the ones Prettier has no opinion on. Everything
            // eslint-config-prettier (via eslint-plugin-prettier/recommended,
            // spread above) disables stays disabled: this config comes after
            // that spread, so any rule set here would re-enable it.
            //
            // Measured: with the 17 rules that used to be here
            // (array-bracket-spacing, arrow-parens, semi, eol-last,
            // object-curly-spacing, padded-blocks, etc.), `eslint --fix` over
            // the whole tree changes the same zero files as without them. They
            // enforce what prettier/prettier already enforces, as a second
            // fixer on the same spot. That class of rule has bitten before:
            // array-element-newline and object-property-newline had to be
            // removed after `eslint --fix` logged "Circular fixes detected
            // ... conflicting rules in your configuration", mangled the file
            // and left errors behind. No gain against a real risk, so only
            // these four remain.
            '@stylistic/curly-newline': ['warn', { consistent: true }],
            '@stylistic/spaced-comment': ['warn', 'always', { exceptions: ['*'] }],
            '@stylistic/multiline-comment-style': 'off',
            '@stylistic/padding-line-between-statements': [
                'warn',
                { blankLine: 'always', prev: ['const', 'let', 'var'], next: '*' },
                { blankLine: 'any', prev: ['const', 'let', 'var'], next: ['const', 'let', 'var'] }
            ],

            // ──── Imports ────
            'unused-imports/no-unused-imports': 'warn',
            'unused-imports/no-unused-vars': [
                'warn',
                {
                    vars: 'all',
                    varsIgnorePattern: '^_',
                    args: 'after-used',
                    argsIgnorePattern: '^_'
                }
            ],
            'import/no-absolute-path': 'warn',
            'import/no-useless-path-segments': 'warn',
            'import/first': 'warn',
            'import/newline-after-import': 'warn',
            'import/no-duplicates': 'warn',
            'import/order': [
                'warn',
                {
                    named: true,
                    alphabetize: { order: 'asc', caseInsensitive: true },
                    'newlines-between': 'never'
                }
            ]
        }
    },

    // ──── Fixtures and mocks ────
    //
    // The files under __fixtures__ are scanner input, not production
    // components: they carry foreign selectors like my-button or lib-button
    // because that is what the tests cover. Unused parameters and locals are
    // part of their purpose (they declare a shape nobody reads), so
    // no-unused-vars is off here. In specs (below) the same finding is a
    // real defect.
    {
        files: ['**/__fixtures__/**/*.ts', '**/__mocks__/**/*.ts'],
        rules: {
            '@angular-eslint/prefer-on-push-component-change-detection': 'off',
            '@typescript-eslint/no-empty-function': 'off',
            'unused-imports/no-unused-vars': 'off'
        }
    },

    // ──── @ng-prism/mcp ────
    //
    // The server talks to its client over stdout, so a console.log anywhere in the package breaks the protocol. bin.ts
    // writes its usage and errors to process.stderr, the only output besides the protocol.
    {
        files: ['packages/mcp/src/**/*.ts'],
        rules: {
            'no-console': 'error'
        }
    },

    // ──── @ng-prism/mcp, template checker ────
    //
    // packages/mcp/src/check/ is the template checker. It runs in the MCP server (Node) and is meant to run in a browser
    // as well, depending on nothing but the template parser of @angular/compiler. A Node built-in would tie it to Node,
    // and nothing but a browser build would show that, so the lint run does. The rest of the package (discovery, the
    // server) is Node code and may import them, hence a rule for this folder alone. Specs are left out: they run in
    // Node and may read a fixture from disk.
    {
        files: ['packages/mcp/src/check/**/*.ts'],
        ignores: ['**/*.spec.ts', '**/__fixtures__/**'],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    patterns: [
                        {
                            regex: NODE_BUILTINS,
                            message: 'The template checker takes no Node built-ins: it gets what it needs as arguments, so that it does not depend on where it runs.'
                        }
                    ]
                }
            ]
        }
    },

    // ──── @ng-prism/prototype ────
    //
    // Same as @ng-prism/mcp: the server talks to Claude Desktop over stdout, so a console.log anywhere in the package
    // breaks the protocol. The rule covers src/view/ as well, which only a browser runs, so that nobody has to tell
    // which file is which.
    {
        files: ['packages/prototype/src/**/*.ts'],
        rules: {
            'no-console': 'error'
        }
    },

    // ──── @ng-prism/prototype, view ────
    //
    // packages/prototype/src/view/ is the page that the chat shows, bundled for the browser. It imports from its own
    // folder, from ../shared/ and from @modelcontextprotocol/ext-apps, and from nothing else:
    //   - No Node: a built-in, or any other package that is not in the bundle, would only fail in the browser, and
    //     nothing but opening the page in Claude Desktop would show that. ext-apps is the one package that is bundled in.
    //   - No server code: the folder is flat and takes only ../shared/ from above it, so that no module that imports
    //     Node is pulled into the bundle by a relative path. A `..` anywhere but at the start (`./../app/x`,
    //     `../shared/../app/x`) is a way out of the folder as well.
    // Specs run in Node and are left out.
    {
        files: ['packages/prototype/src/view/**/*.ts'],
        ignores: ['**/*.spec.ts'],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    patterns: [
                        {
                            regex: NODE_BUILTINS,
                            message: 'The view runs in the browser and takes no Node built-ins.'
                        },
                        {
                            // Not relative (`.`, `..`, `./x`, `../x`) and not ext-apps or a subpath of it: any other package, built-in or URL.
                            regex: '^(?!\\.{1,2}(?:/|$))(?!@modelcontextprotocol/ext-apps(?:/|$))',
                            message: 'The view imports only from its own folder, from ../shared/ and from @modelcontextprotocol/ext-apps.'
                        },
                        {
                            // `..` and `../x` that is not `../shared/…`.
                            regex: '^\\.\\.(?:/(?!shared/)|$)',
                            message: 'The view imports from its own folder and from ../shared/ only: the rest of the package is server code.'
                        },
                        {
                            // A `..` segment after the first one: `./../x`, `./a/../../x`, `../shared/../x`.
                            regex: '(?<=/)\\.\\.(?:/|$)',
                            message: 'The view must not climb out of its folder by a path that goes up again: only ../shared/ is allowed above it.'
                        }
                    ]
                }
            ]
        }
    },

    // ──── Specs ────
    //
    // Specs are ordinary code. An unused local or an unused parameter without
    // the `_` prefix is a defect here like anywhere else, so there is no
    // blanket `unused-imports/no-unused-vars: 'off'` as for fixtures/mocks
    // above. The general rule and the `_` convention apply unchanged.
    {
        files: ['**/*.spec.ts'],
        rules: {
            '@angular-eslint/prefer-on-push-component-change-detection': 'off',
            '@typescript-eslint/no-empty-function': 'off',

            // A couple of specs spy on a built-in module (e.g.
            // `jest.spyOn(require('node:fs'), 'readFileSync')`) to observe
            // calls the source file under test makes. That needs the exact
            // module object Node's require cache hands out; the source
            // files import the same built-in via static ESM `import`, which
            // after SWC's transform is a distinct object, so spying on it
            // does not see those calls (verified: swapping the require()
            // for a static import makes the spy-based assertion fail). No
            // static import reaches the live, requireable object here, so
            // require() stays.
            '@typescript-eslint/no-require-imports': 'off'
        }
    },

    // ──── Project rules ────
    //
    // Rules from AGENTS.md that a machine can check. Test-only code (TEST_ONLY)
    // is exempt throughout: its stubs use @Input() on purpose (signal inputs
    // cannot render in the JIT test setup), and its helpers run in Node.
    {
        files: ['packages/*/src/**/*.ts'],
        ignores: TEST_ONLY,
        plugins: { prism },
        rules: {
            // Signal APIs only. prefer-inject already comes with tsRecommended.
            '@angular-eslint/prefer-signals': 'warn',
            '@angular-eslint/prefer-output-emitter-ref': 'warn',
            'prism/deprecated-format': 'warn',

            // The packages build with bare ngc, which inlines a stylesheet
            // verbatim: SCSS would reach the browser unparsed.
            'no-restricted-syntax': [
                'error',
                {
                    selector: 'Property[key.name=/^styleUrls?$/] Literal[value=/\\.s[ac]ss$/]',
                    message: 'Stylesheets under packages/ are plain .css: ngc inlines them verbatim, without a preprocessor.'
                }
            ]
        }
    },
    {
        // src/app/ is the styleguide in the browser; src/builder/ runs in Node
        // at build time. The builder may reuse framework-free helpers from
        // app/, never the other way round. basePath is absolute for the same
        // reason as the resolver's `project` above: Nx lints with
        // `cwd: <projectRoot>`.
        files: ['packages/ng-prism/src/app/**/*.ts'],
        ignores: TEST_ONLY,
        rules: {
            'import/no-restricted-paths': [
                'error',
                {
                    basePath: import.meta.dirname,
                    zones: [
                        {
                            target: './packages/ng-prism/src/app',
                            from: './packages/ng-prism/src/builder',
                            message: 'src/app/ runs in the browser and never imports from src/builder/ (AGENTS.md › Architecture).'
                        }
                    ]
                }
            ],
            'import/no-nodejs-modules': 'error',
            'no-restricted-imports': [
                'error',
                {
                    paths: [{ name: 'typescript', message: 'The TypeScript compiler belongs to the builder, not to the styleguide app in the browser.' }]
                }
            ]
        }
    },

    // ──── Node scripts ────
    //
    // scripts/ is plain hand-written ESM with no Angular or browser code.
    // builder/ is different: Node and browser code share directories there,
    // so a directory override would be wrong in both directions, and a Node
    // context override for builder/ is out of scope. scripts/ has no such
    // problem and gets a small real rule set instead of an ignore.
    // test-workspace/*.mjs are the two measurement scripts (measure-pipeline,
    // measure-watch-rebuilds), same case. So are the build scripts of a package
    // (packages/*/scripts: bundle-dist.mjs of the prototype server) and the
    // helper scripts under .agents/: the ones agent skills ship next to their
    // SKILL.md and the screenshot script of the Claude Code plugin
    // (.agents/plugins/claude).
    //
    // globals.nodeBuiltin instead of a hand-kept list: the scripts only need
    // process and console today, but a list with just those would flag the
    // first Buffer, URL or fetch as no-undef, which looks like a real
    // finding and isn't.
    {
        ...js.configs.recommended,
        files: ['scripts/**/*.mjs', 'packages/*/scripts/**/*.mjs', 'test-workspace/*.mjs', '.agents/**/*.mjs'],
        languageOptions: {
            sourceType: 'module',
            ecmaVersion: 'latest',
            globals: globals.nodeBuiltin
        }
    },

    // ──── Angular templates ────
    //
    // Covers two things: the external templates under packages/, and the
    // virtual .html files that `angular.processInlineTemplates` (on the
    // **/*.ts block above) creates from every inline `template:`. Those live
    // under a path segment ending in .ts, so they match the same `**/*.html`
    // globs. That is the only reason inline templates get formatted at all.
    //
    // The three real .html files in the tree are not Angular templates:
    // docs/index.html is the docsify page, the two index.html files are the
    // app shells of test-lib-prism and test-ui-kit-prism. ESLint has no
    // parser for full HTML documents (the Angular template parser fails on
    // `<!doctype html>`), and formatted with `parser: 'angular'` they would
    // differ from what the Prettier CLI produces for the same file, so
    // `nx format:check` and this run would disagree forever. They go through
    // the Prettier entry in lint-staged instead.
    ...angular.configs.templateRecommended.map((config) => ({
        ...config,
        files: ['packages/**/*.html', 'test-workspace/**/*.html'],
        ignores: ['**/index.html']
    })),
    { ...prettierRecommended, files: ['packages/**/*.html', 'test-workspace/**/*.html'], ignores: ['**/index.html'] },
    {
        files: ['packages/**/*.html', 'test-workspace/**/*.html'],
        ignores: ['**/index.html'],
        rules: {
            'prettier/prettier': ['error', { parser: 'angular' }]
        }
    }
];
