import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

const UNSAFE_MESSAGE = 'sql.unsafe is banned: use postgres.js tagged templates (sql`... ${value}`) and sql(identifier) for dynamic identifiers.';
const UNSAFE_SELECTORS = [
    { selector: "MemberExpression[property.name='unsafe']", message: UNSAFE_MESSAGE },
    { selector: "MemberExpression[computed=true][property.value='unsafe']", message: UNSAFE_MESSAGE },
    { selector: "MemberExpression[computed=true][property.quasis.0.value.cooked='unsafe']", message: UNSAFE_MESSAGE },
    { selector: "ObjectPattern > Property[key.name='unsafe']", message: UNSAFE_MESSAGE },
    { selector: "ObjectPattern > Property[key.value='unsafe']", message: UNSAFE_MESSAGE },
];

// Database drivers and the db client, reachable only from src/server/{db,repositories}.
const DRIVER_RE = '^(postgres|pg|better-sqlite3)(/.*)?$';
const DB_CLIENT_RE = '(^@/|/)server/db(/|$)';
const DB_IMPORT_MESSAGE = 'Database access is limited to src/server/repositories: import a repository instead.';
// esquery regex literals cannot contain '/', so it is written as \x2F.
const toSelectorRegex = (re) => `/${re.replaceAll('/', '\\x2F')}/`;
const DYNAMIC_IMPORT_SELECTORS = [DRIVER_RE, DB_CLIENT_RE].flatMap((re) => [
    { selector: `ImportExpression[source.value=${toSelectorRegex(re)}]`, message: DB_IMPORT_MESSAGE },
    { selector: `CallExpression[callee.name='require'][arguments.0.value=${toSelectorRegex(re)}]`, message: DB_IMPORT_MESSAGE },
]);

const eslintConfig = defineConfig([
    ...nextVitals,
    ...nextTs,
    {
        // Standalone CommonJS Node scripts, not part of the Next.js app bundle.
        files: ['scripts/**/*.js'],
        rules: {
            '@typescript-eslint/no-require-imports': 'off',
        },
    },
    {
        // SQL injection guard: values must go through postgres.js tagged templates, never sql.unsafe().
        files: ['src/**/*.{ts,tsx,js,jsx,mjs,cjs}', 'scripts/**/*.{js,mjs,cjs}'],
        rules: {
            'no-restricted-syntax': ['error', ...UNSAFE_SELECTORS],
        },
    },
    {
        // Containment: database access only from the repository layer. Repeats UNSAFE_SELECTORS because this
        // block's no-restricted-syntax replaces the one above for the files it matches.
        files: ['src/**/*.{ts,tsx,js,jsx,mjs,cjs}'],
        ignores: ['src/server/repositories/**', 'src/server/db/**'],
        rules: {
            'no-restricted-imports': [
                'error',
                {
                    patterns: [
                        { regex: DRIVER_RE, message: DB_IMPORT_MESSAGE },
                        { regex: DB_CLIENT_RE, message: DB_IMPORT_MESSAGE },
                    ],
                },
            ],
            'no-restricted-syntax': ['error', ...UNSAFE_SELECTORS, ...DYNAMIC_IMPORT_SELECTORS],
        },
    },
    // Override default ignores of eslint-config-next.
    globalIgnores([
        // Default ignores of eslint-config-next:
        '.next/**',
        'out/**',
        'build/**',
        'next-env.d.ts',
    ]),
]);

export default eslintConfig;
