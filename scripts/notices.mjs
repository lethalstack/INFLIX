// Run after changing browser dependencies. Collect only modules in shipped chunks.
import { build } from 'vite';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
const read = (path) => readFileSync(path, 'utf8').trim();
const { output } = await build({ logLevel: 'error', build: { write: false } });
const packages = new Map();
for (const chunk of output) {
  if (chunk.type !== 'chunk') continue;
  for (const id of Object.keys(chunk.modules)) {
    const dir = id.replace(/^\0/, '').match(/^(.+\/node_modules\/(?:@[^/]+\/)?[^/]+)/)?.[1];
    if (!dir) continue;
    const { name, version, license } = JSON.parse(read(dir + '/package.json'));
    packages.set(name + ' ' + version, { dir, license });
  }
}
const sections = ['INFLIX · Third-party notices for the web app'];
for (const [title, { dir, license }] of [...packages].sort()) {
  const files = readdirSync(dir).filter((n) =>
    /^(licen[cs]e|copying|notice)(\.(txt|md))?$/i.test(n),
  );
  if (!files.length) throw Error('Missing license for ' + title);
  sections.push(
    [title + ' (' + license + ')', ...files.map((f) => read(dir + '/' + f))].join('\n\n'),
  );
}
sections.push(read('node_modules/typescript/LICENSE.txt').replaceAll('\r\n', '\n'));
sections.push(
  'Externally hosted Google Fonts (SIL Open Font License 1.1)\nDM Sans · https://github.com/google/fonts/blob/main/ofl/dmsans/OFL.txt\nManrope · https://github.com/google/fonts/blob/main/ofl/manrope/OFL.txt',
);
writeFileSync(
  'frontend/public/THIRD_PARTY_NOTICES.txt',
  sections.join('\n\n' + '='.repeat(64) + '\n\n') + '\n',
);
