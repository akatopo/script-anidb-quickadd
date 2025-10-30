import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { toArray } from './util.js';

export function parseXml(
  xmlData,
  options = {
    ignoreAttributes: false,
    attributeNamePrefix: '',
    removeNSPrefix: true,
    textNodeName: 'text',
    parseAttributeValue: false,
    parseTagValue: false,
  },
) {
  if (!XMLValidator.validate(xmlData)) {
    throw new Error(`XML validation failed`);
  }

  const parser = new XMLParser(options);

  return parser.parse(xmlData);
}

export function transformTitleField(title, includeLang) {
  const filter =
    Array.isArray(includeLang) && includeLang.length > 0
      ? (lang) => includeLang.includes(lang)
      : () => true;
  return toArray(title)
    .filter(({ lang, type }) => type === 'main' || filter(lang))
    .map(({ lang, type, text }) => ({
      lang,
      type,
      text: text.replaceAll('`', "'"),
    }));
}
