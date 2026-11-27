import { readFile, writeFile } from 'node:fs/promises';
const [ui, entry, css, translations, remote] = await Promise.all(['ui.js', 'client-entry.js', 'ui.css', 'translations.json', 'remote.js'].map(path => readFile(new URL(path, import.meta.url), 'utf8')));
if (/^import\s/m.test(ui) || /^import\s/m.test(entry)) throw new Error('Client sources must be self-contained');
const output = 'window.__ModuleLoader__.load({id:"dsh-prompt-hub",factory(require){\nconst React=require("react");\n' + remote.replaceAll('export const ', 'const ') + '\n' + ui.replace('export function createUI', 'function createUI') + '\n' + entry.replace('export function apply', 'function apply') + '\nreturn { name:"dsh-prompt-hub", inject:["slots","layout","locale","sessions","remote","conversation","uiWorkspace"], apply(ctx){return apply(ctx,React,createUI,' + JSON.stringify(css) + ',' + translations.trim() + ');} };\n}});\n';
await writeFile(new URL('client.js', import.meta.url), output);
console.log('Built client.js');
