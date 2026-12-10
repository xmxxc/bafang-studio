// Usage: pnpm generate:core-schema [local-openapi.json | URL] [output.ts]
import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { URL, pathToFileURL } from 'node:url';
import process from 'node:process';
import openapiTS, { astToString } from 'openapi-typescript';

const reference =
  'https://raw.githubusercontent.com/xmxxc/bafang-core/4cf07c7a51dfeb3be5e0773d2fe73edf813b42b3/openapi.json';
const source = process.argv[2] || reference;
const input = /^https?:\/\//.test(source) ? new URL(source) : pathToFileURL(resolve(source));
const schema = await openapiTS(input, { alphabetize: true });
const banner = '// Generated from bafang-core OpenAPI by pnpm generate:core-schema.\n';
await writeFile(process.argv[3] || 'src/core/schema.ts', banner + astToString(schema));
