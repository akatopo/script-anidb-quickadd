#!/usr/bin/env node

import fs from 'node:fs/promises';
import path from 'node:path';

import { writeJson } from './src/fs-json.js';
import { parseXml, transformTitleField } from './src/xml.js';

const { dirname: __dirname } = import.meta;

const writeAnimeJson = (data) =>
  writeJson(
    data,
    path.join(__dirname, 'animetitles.json'),
    'Error writing the anime title json file',
  );

try {
  const res = parseXml(await readAnimeXml()).animetitles.anime;
  res.forEach((anime) => {
    anime.title = transformTitleField(anime.title, ['en', 'ja', 'x-jat']);
  });
  await Promise.all([writeAnimeJson(res), writeTitleIndexJson(res)]);
} catch (error) {
  console.error(error);
}

async function readAnimeXml() {
  const filename = 'animetitles.xml';
  const xmlPath = path.join(__dirname, filename);
  try {
    return await fs.readFile(xmlPath, 'utf8');
  } catch (error) {
    throw new Error('Error reading the XML file', { cause: error });
  }
}

function extractTitle(titles) {
  if (!titles.some(({ type }) => type === 'main')) {
    console.warn('No main title for:');
    console.table(titles);
  }

  const enTitleField =
    titles.find(({ lang, type }) => type === 'official' && lang === 'en') ??
    titles.find(({ lang, type }) => type === 'syn' && lang === 'en') ??
    titles.find(({ lang }) => lang === 'en');
  const mainTitle =
    titles.find(({ type }) => type === 'main')?.text ??
    enTitleField?.text ??
    titles.find(({ lang }) => lang === 'en')?.text ??
    titles[0]?.text ??
    '';

  const enTitle =
    enTitleField?.text.toLocaleLowerCase() === mainTitle?.toLocaleLowerCase()
      ? ''
      : (enTitleField?.text.replace(/^/, ' (').concat(')') ?? '');

  return enTitle === mainTitle ? mainTitle : `${mainTitle}${enTitle}`;
}

async function writeTitleIndexJson(data) {
  const titlesById = data.reduce((prev, cur) => {
    prev[cur.aid] = extractTitle(cur.title);
    return prev;
  }, {});

  return writeJson(
    titlesById,
    path.join(__dirname, 'dist/animetitles.title-index.json'),
    'Error writing the title index json file',
  );
}
