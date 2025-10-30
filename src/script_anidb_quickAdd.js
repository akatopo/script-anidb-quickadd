/* globals Notice, request, requestUrl, moment */

import sanitizeFilename from 'sanitize-filename';
import lunr from 'lunr';
import tinyseg from 'lunr-languages/tinyseg.js';
import stemmerSupport from 'lunr-languages/lunr.stemmer.support.js';
import multi from 'lunr-languages/lunr.multi.js';
import ja from 'lunr-languages/lunr.ja.js';
import { parseXml, transformTitleField } from './xml.js';
import {
  escapeSingleQuotedYamlString,
  pick,
  toArray,
  aliasIfNeeded,
} from './util.js';

[tinyseg, stemmerSupport, multi, ja].forEach((plugin) => plugin(lunr));

const notice = (msg) => new Notice(`Anidb Script: ${msg}`, 5000);
const noticeAndThrow = (msg, cause) => {
  notice(msg);
  throw new Error(msg, { cause });
};

const API_URL = 'http://api.anidb.net:9001/httpapi';

const POSTER_SAVE_PATH_OPTION = 'Vault directory path for anime posters';
const INDEX_PATH_OPTION = 'Vault directory path for index storage';
const USE_CLIPBOARD_DATA_OPTION = 'Use clipboard data for anime search';
const CLIENT_NAME = 'Anidb client name';
const CLIENT_VERSION = 'Anidb client version';

let app;
let obsidian;
let quickAddApi;

module.exports = {
  entry: start,
  settings: {
    name: 'Anidb Script',
    author: 'akatopo',
    options: {
      [INDEX_PATH_OPTION]: {
        type: 'text',
        defaultValue: '',
      },
      [POSTER_SAVE_PATH_OPTION]: {
        type: 'text',
        defaultValue: '',
        placeholder: 'ex. Anime/posters',
      },
      [USE_CLIPBOARD_DATA_OPTION]: {
        type: 'checkbox',
        defaultValue: false,
      },
      [CLIENT_NAME]: {
        type: 'text',
        defaultValue: '',
      },
      [CLIENT_VERSION]: {
        type: 'text',
        defaultValue: '',
      },
    },
  },
};

const renderListFromProp =
  (prop) =>
  (array, linkify = true) =>
    renderList(
      // keep entries unique
      Array.from(
        new Set(array?.map(prop ? (item) => item[prop] : (x) => x) ?? []),
      ),
      linkify,
    );

// const renderListFromArray = renderListFromProp();
const renderListFromNameProp = renderListFromProp('name');

// release date YYYY-MM-DD format
const getReleaseYear = (releaseDate) =>
  releaseDate ? +moment(releaseDate).format('YYYY') : ' ';

const getReleaseYearString = (releaseYear) =>
  typeof releaseYear === 'number' ? ` (${releaseYear})` : '';

async function start(params, settings) {
  ({ app, obsidian, quickAddApi } = params);

  const {
    [INDEX_PATH_OPTION]: indexBasePath,
    [POSTER_SAVE_PATH_OPTION]: posterBasePath,
    [USE_CLIPBOARD_DATA_OPTION]: shouldUseClipboard,
    [CLIENT_NAME]: clientName,
    [CLIENT_VERSION]: clientVersion,
  } = settings;

  if (!clientName) {
    notice('Anidb client name not set, please add it in the settings');
  }

  if (!clientVersion) {
    notice('Anidb client version not set, please add it in the settings');
  }

  if (!clientName || !clientVersion) {
    return;
  }

  const { getClipboard } = quickAddApi.utility;

  const queryPlaceholders = [
    'Azumanga Daiou The Animation',
    'Love Hina',
    'Akira',
    'Death Note',
    'Hellsing (2006)',
  ];
  const queryPlaceholder =
    queryPlaceholders[
      Math.floor(Math.random() * (queryPlaceholders.length - 1))
    ];

  const query = await quickAddApi.inputPrompt(
    'Enter anime title: ',
    `ex. ${queryPlaceholder}`,
    shouldUseClipboard ? (await getClipboard()).trim() : '',
  );
  if (!query) {
    notice('No query entered.');
    return;
  }

  const { results: searchResults } = await searchIndex(indexBasePath, query);

  if (!Array.isArray(searchResults) || searchResults.length === 0) {
    notice('No results found.');
    return;
  }

  const selectedAnime = await quickAddApi.suggester(
    searchResults.map(({ title }) => title),
    searchResults,
  );

  if (!selectedAnime) {
    notice('No choice selected.');
    return;
  }

  console.table(selectedAnime);
  let anime;
  try {
    ({ anime } = await fetchAnime(selectedAnime.id, {
      clientName,
      clientVersion,
    }));
    console.log(anime);
  } catch (error) {
    return;
  }

  anime.titles.title = transformTitleField(anime.titles.title);

  const transformers = {
    title: (_, { titles: { title: titleArrayOrObject } }) =>
      `'${escapeSingleQuotedYamlString(getMainTitle(titleArrayOrObject))}'`,
    templateTitle: (_, { titles: { title: titleArrayOrObject } }) =>
      getMainTitle(titleArrayOrObject),
    posterUrl: (_, { picture }) =>
      picture ? `http://img7.anidb.net/pics/anime/${picture}` : ' ',
    anidbId: 'id',
    anidbUrl: (_, { id }) => `https://anidb.net/anime/${id}`,
    fileName: (_, { startdate }) => {
      const { title } = selectedAnime;
      const releaseYearStr = getReleaseYearString(getReleaseYear(startdate));

      return sanitizeFilename(`${title}${releaseYearStr}`);
    },
    keywords: (_, { tags: { tag: tagArrayOrObject } }) =>
      renderListFromNameProp(toArray(tagArrayOrObject)),
    aliases: (_, { startdate, titles: { title: titleArrayOrObject } }) => {
      const { title } = selectedAnime;
      const releaseYearStr = getReleaseYearString(getReleaseYear(startdate));
      return renderListFromProp('text')(
        [...toArray(titleArrayOrObject), { text: `${title}${releaseYearStr}` }],
        false,
      );
    },
    creators: (_, { creators: { name: creatorArrayOrObject } }) =>
      renderCreatorList(toArray(creatorArrayOrObject)),
    templateCreators: (_, { creators: { name: creatorArrayOrObject } }) =>
      renderTemplateCreators(toArray(creatorArrayOrObject)),
    year: (_, { startdate }) => getReleaseYear(startdate),
    releaseDate: 'startdate',
    templateDescription: (_, { description }) =>
      description ? renderDescription(description) : ' ',
  };

  const variables = pick(anime, transformers);
  const { posterUrl, templateTitle } = variables;

  const posterPath =
    (await tryDownloadPoster({
      posterUrl,
      animeName: templateTitle,
      basePath: posterBasePath,
    })) || ' ';

  params.variables = {
    original: anime,
    ...variables,
    posterPath,
    templatePoster: posterPath.trim()
      ? `![[${posterPath}]]`
      : `![](${posterUrl})`,
  };
}

function renderTemplateCreators(list) {
  const directors = list.filter(({ type }) => type === 'Direction');
  let animationWork = list.filter(({ type }) => type === 'Animation Work');
  if (animationWork.length === 0) {
    animationWork = list.filter(({ type }) => type === 'Work');
  }

  return [...directors, ...animationWork].map(({ text }) => text).join(', ');
}

function renderCreatorList(list, linkify = true) {
  return renderList(list, linkify, ({ text, type }, l) => {
    const normalized = text.trim().replaceAll('`', "'");

    return l
      ? `'[[${escapeSingleQuotedYamlString(`${sanitizeFilename(normalized)}|${normalized.replaceAll('|', '')} (${type})`)}]]'`
      : `'${escapeSingleQuotedYamlString(`${normalized} (${type})`)}'`;
  });
}

function renderList(list, linkify = true, decorateFn) {
  if (list.length === 0 || list[0] === 'N/A') {
    return ' ';
  }
  const decorate =
    decorateFn ??
    ((s, l) => {
      const normalized = s.trim().replaceAll('`', "'");

      return l
        ? `'[[${escapeSingleQuotedYamlString(aliasIfNeeded(sanitizeFilename(normalized), normalized))}]]'`
        : `'${escapeSingleQuotedYamlString(normalized)}'`;
    });

  return `\n${list.map((item) => `  - ${decorate(item, linkify)}`).join('\n')}`;
}

function getMainTitle(titleArrayOrObject) {
  return toArray(titleArrayOrObject)
    .find(({ type }) => type === 'main')
    ?.text.replaceAll('`', "'");
}

async function searchIndex(indexBasePath, query) {
  try {
    const titleIndex = await readTitleIndex(indexBasePath);
    const index = await readIndex(indexBasePath);

    const lunarIndex = lunr.Index.load(index);

    return {
      results: lunarIndex
        .search(query)
        .slice(0, 20)
        .map((r) => ({
          title: titleIndex[r.ref],
          id: r.ref,
        })),
    };
  } catch (cause) {
    noticeAndThrow('Error when trying to search the index', cause);
  }
}

async function fetchAnime(
  id,
  { clientName, clientVersion, protocolVersion = 1 },
) {
  try {
    const res = await request(
      `${API_URL}?request=anime&aid=${id}&clientver=${clientVersion}&client=${clientName}&protover=${protocolVersion}`,
    );
    const anime = parseXml(res);

    return anime;
  } catch (cause) {
    noticeAndThrow('Error when fetching anime from anidb', cause);
  }
}

async function readTitleIndex(indexBasePath) {
  const { vault } = app;
  const { normalizePath } = obsidian;
  try {
    const res = await vault.adapter.read(
      normalizePath(`${indexBasePath}/animetitles.title-index.json`),
    );
    return JSON.parse(res);
  } catch (cause) {
    noticeAndThrow('Failed to read the title index', cause);
  }
}

async function readIndex(indexBasePath) {
  const { vault } = app;
  const { normalizePath } = obsidian;
  try {
    const res = await vault.adapter.read(
      normalizePath(`${indexBasePath}/animetitles.index.json`),
    );
    return JSON.parse(res);
  } catch (cause) {
    noticeAndThrow('Failed to read the index', cause);
  }
}

async function tryDownloadPoster({ posterUrl, animeName, basePath = '' }) {
  const { normalizePath } = obsidian;
  const { vault } = app;

  const lastSlashIndex = posterUrl.lastIndexOf('/');
  if (lastSlashIndex === -1) {
    return false;
  }

  const filename = posterUrl.slice(posterUrl.lastIndexOf('/'));
  const [name, ext] = filename.split(/\.(?!.*\.)/).map(sanitizeFilename);
  if (!name || !ext) {
    return false;
  }

  let sanitizedBasePath = basePath.trim();
  // strip last path separator if it exists
  sanitizedBasePath =
    sanitizedBasePath.length > 0 &&
    sanitizedBasePath[sanitizedBasePath.length - 1] === '/'
      ? sanitizedBasePath.slice(0, sanitizedBasePath.length - 1)
      : sanitizedBasePath;
  sanitizedBasePath = normalizePath(
    sanitizedBasePath
      .split('/')
      .map((segment) => sanitizeFilename(segment))
      .join('/'),
  );

  const basePathExists = await vault.adapter.exists(sanitizedBasePath);
  const targetPath = normalizePath(
    `${sanitizedBasePath}/${sanitizeFilename(animeName)}-${name}.${ext}`,
  );
  const targetPathExists = await vault.adapter.exists(targetPath);
  if (targetPathExists) {
    // assume that poster is already downloaded at this point
    return targetPath;
  }

  try {
    const { arrayBuffer } = await requestUrl({
      url: posterUrl,
      method: 'GET',
      cache: 'no-cache',
    });
    if (!basePathExists) {
      await vault.adapter.mkdir(sanitizedBasePath);
    }
    await vault.adapter.writeBinary(targetPath, arrayBuffer);
    return targetPath;
  } catch (e) {
    console.error(e);
    return false;
  }
}

function renderDescription(desc) {
  return String(desc)
    .trim()
    .replaceAll(/ ?([^\s]+) \[(.*?)\]/g, ' [$2]($1)') // <url> [text] to [text](<url>)
    .replaceAll('`', "'") // backticks create code spans
    .replaceAll(/(?<!\n)\* /g, '\\*') // escape asterisks that are not part of lists
    .replaceAll(/\n((?!\n+)(?!\*))/g, '\n\n'); // paragraphs breaks for single newlines that are not part of lists
}
