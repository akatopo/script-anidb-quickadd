#!/usr/bin/env node

import lunr from 'lunr';
import tinyseg from 'lunr-languages/tinyseg.js';
import stemmerSupport from 'lunr-languages/lunr.stemmer.support.js';
import multi from 'lunr-languages/lunr.multi.js';
import ja from 'lunr-languages/lunr.ja.js';
import path from 'node:path';
import { readJson, writeJson } from './src/fs-json.js';

[tinyseg, stemmerSupport, multi, ja].forEach((plugin) => plugin(lunr));

const { dirname: __dirname } = import.meta;

try {
  const docs = await readJson(path.join(__dirname, 'animetitles.json'));

  const idx = lunr(function () {
    this.use(lunr.multiLanguage('en', 'ja'));
    this.ref('aid');
    this.field('title', {
      extractor: (doc) => doc.title.map(({ text }) => text).join(' '),
    });

    docs.forEach(function (doc) {
      this.add(doc);
    }, this);
  });

  await writeJson(
    idx,
    path.join(__dirname, 'dist/animetitles.index.json'),
    'Error writing the index file',
  );
} catch (error) {
  console.error(error);
}
