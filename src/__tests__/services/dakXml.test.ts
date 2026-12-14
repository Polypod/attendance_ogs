// A small strict reader stands in for an importer: it fails on unbalanced
// tags, stray markup characters or unknown entities, and gives a tree to query.
import {
  DAK_NAMESPACE,
  DakDocument,
  buildDakXml,
  countDak,
  escapeXml,
  fitText,
  splitName,
} from '../../services/reporting/dakXml';

interface XmlNode {
  name: string;
  attrs: Record<string, string>;
  children: XmlNode[];
  text: string;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const decode = (value: string): string => {
  if (/[<>]/.test(value)) throw new Error(`Unescaped markup in "${value}"`);
  return value.replace(/&([a-z]+);|&/g, (match, name: string | undefined) => {
    if (!name || !(name in ENTITIES)) throw new Error(`Bad entity in "${value}"`);
    return ENTITIES[name];
  });
};

const parseXml = (xml: string): XmlNode => {
  const token = /<\?xml[^>]*\?>|<\/([\w:]+)>|<([\w:]+)((?:\s+[\w:]+="[^"]*")*)\s*(\/?)>|([^<]+)/gy;
  const root: XmlNode = { name: '#document', attrs: {}, children: [], text: '' };
  const stack: XmlNode[] = [root];
  let match: RegExpExecArray | null;
  let consumed = 0;

  while ((match = token.exec(xml)) !== null) {
    consumed = token.lastIndex;
    const [, closing, opening, rawAttrs, selfClosing, text] = match;
    const current = stack[stack.length - 1];
    if (closing) {
      if (current.name !== closing) throw new Error(`</${closing}> closes <${current.name}>`);
      stack.pop();
    } else if (opening) {
      const attrs: Record<string, string> = {};
      for (const [, name, value] of rawAttrs.matchAll(/([\w:]+)="([^"]*)"/g)) {
        attrs[name] = decode(value);
      }
      const node: XmlNode = { name: opening, attrs, children: [], text: '' };
      current.children.push(node);
      if (!selfClosing) stack.push(node);
    } else if (text !== undefined) {
      current.text += decode(text);
    }
  }

  if (consumed !== xml.length) throw new Error(`Unparsable XML at ${consumed}`);
  if (stack.length !== 1) throw new Error(`Unclosed <${stack[stack.length - 1].name}>`);
  expect(root.children).toHaveLength(1);
  return root.children[0];
};

const all = (node: XmlNode, name: string): XmlNode[] =>
  node.children.flatMap((child) => [...(child.name === name ? [child] : []), ...all(child, name)]);

const one = (node: XmlNode, name: string): XmlNode => {
  const found = all(node, name);
  expect(found.length).toBeGreaterThan(0);
  return found[0];
};

const textOf = (node: XmlNode, name: string): string[] => all(node, name).map((child) => child.text);

const childNames = (node: XmlNode): string[] => node.children.map((child) => child.name);

const documentFixture = (): DakDocument => ({
  municipalityCode: '0126',
  association: { id: 'ogs', name: 'Goju-Ryu <Södertörn> & Co', organisationNumber: '8020001234' },
  cards: [
    {
      number: 7,
      activity: 'Karate',
      venue: 'Dojon',
      name: 'Barn',
      sessions: [
        {
          code: 'sched1-20261201',
          date: '2026-12-01',
          startTime: '17:00:00',
          stopTime: '18:00:00',
          activity: 'Karate',
          venue: 'Dojon',
          type: 'Traening',
          participants: [
            { id: 's1', present: true },
            { id: 's2', present: false },
          ],
          leaders: [{ id: 'l1', present: true }],
        },
      ],
    },
  ],
  participants: [
    { id: 's1', firstName: 'Anna', lastName: 'Andersson', personalNumber: '201212121212' },
    { id: 's2', firstName: 'Bo', lastName: 'Berg', personalNumber: '191212121212' },
  ],
  leaders: [
    {
      id: 'l1',
      firstName: 'Leif',
      lastName: 'Ledare',
      personalNumber: '197012101234',
      email: 'leif@example.com',
    },
  ],
});

describe('buildDakXml', () => {
  it('writes a well-formed DAK 2.2 document in the documented structure', () => {
    const xml = buildDakXml(documentFixture());
    expect(xml.startsWith('<?xml version="1.0" encoding="utf-8"?>')).toBe(true);
    const root = parseXml(xml);

    expect(root.name).toBe('Aktivitetskort');
    expect(root.attrs.xmlns).toBe(DAK_NAMESPACE);
    expect(childNames(root)).toEqual(['Kommun', 'DeltagarRegister', 'LedarRegister']);

    const kommun = one(root, 'Kommun');
    expect(kommun.attrs).toEqual({ kommunID: '0126', version: '2.2' });

    const foerening = one(root, 'Foerening');
    expect(foerening.attrs).toEqual({
      organisationsnummer: '8020001234',
      foereningsID: 'ogs',
      foereningsNamn: 'Goju-Ryu <Södertörn> & Co',
    });

    const card = one(root, 'Naervarokort');
    expect(card.attrs).toEqual({ NaervarokortNummer: '7' });
    expect(childNames(card)).toEqual(['Aktivitet', 'Lokal', 'NamnPaaKort', 'Sammankomster']);

    const session = one(root, 'Sammankomst');
    expect(session.attrs).toEqual({ kod: 'sched1-20261201', Datum: '2026-12-01' });
    expect(childNames(session)).toEqual([
      'StartTid',
      'StoppTid',
      'Aktivitet',
      'Lokal',
      'Typ',
      'Metod',
      'DeltagarLista',
      'LedarLista',
    ]);
    expect(textOf(session, 'StartTid')).toEqual(['17:00:00']);
    expect(textOf(session, 'Typ')).toEqual(['Traening']);
    expect(textOf(session, 'Metod')).toEqual(['Add']);

    const marks = one(session, 'DeltagarLista').children;
    expect(marks.map((mark) => mark.attrs.id)).toEqual(['s1', 's2']);
    expect(marks.map((mark) => childNames(mark))).toEqual([
      ['Handikapp', 'Naervarande'],
      ['Handikapp', 'Naervarande'],
    ]);
    expect(marks.map((mark) => textOf(mark, 'Naervarande')[0])).toEqual(['true', 'false']);
    expect(textOf(marks[0], 'Handikapp')).toEqual(['false']);

    const register = one(root, 'DeltagarRegister');
    expect(register.children.map((person) => childNames(person))[0]).toEqual([
      'Foernamn',
      'Efternamn',
      'Personnummer',
    ]);
    expect(textOf(register, 'Personnummer')).toEqual(['201212121212', '191212121212']);

    const leader = one(one(root, 'LedarRegister'), 'Ledare');
    expect(childNames(leader)).toEqual(['Foernamn', 'Efternamn', 'Personnummer', 'Epost']);
  });

  it('adds StoppDatum only for a session that ends on another day, and Lagidrott only when set', () => {
    const fixture = documentFixture();
    const session = fixture.cards[0].sessions[0];
    session.stopDate = '2026-12-02';
    session.teamSport = true;

    const root = parseXml(buildDakXml(fixture));

    expect(textOf(root, 'StoppDatum')).toEqual(['2026-12-02']);
    expect(textOf(root, 'Lagidrott')).toEqual(['true']);

    session.stopDate = '2026-12-01';
    session.teamSport = false;
    const sameDay = parseXml(buildDakXml(fixture));
    expect(all(sameDay, 'StoppDatum')).toHaveLength(0);
    expect(all(sameDay, 'Lagidrott')).toHaveLength(0);
  });

  it('leaves out an optional organisation number and association name when blank', () => {
    const fixture = documentFixture();
    fixture.association = { id: 'ogs' };

    expect(one(parseXml(buildDakXml(fixture)), 'Foerening').attrs).toEqual({ foereningsID: 'ogs' });
  });

  it('writes empty lists rather than leaving them out', () => {
    const fixture = documentFixture();
    fixture.cards[0].sessions[0].leaders = [];

    const root = parseXml(buildDakXml(fixture));

    expect(one(root, 'LedarLista').children).toEqual([]);
  });
});

describe('countDak', () => {
  it('counts sessions, participant marks, present marks and leader marks', () => {
    expect(countDak(documentFixture())).toEqual({
      sessions: 1,
      participantMarks: 2,
      presentParticipantMarks: 1,
      leaderMarks: 1,
    });
  });
});

describe('text helpers', () => {
  it('escapes markup and drops characters XML cannot hold', () => {
    expect(escapeXml(`a<b>&"c"'\u0001`)).toBe('a&lt;b&gt;&amp;&quot;c&quot;&apos;');
  });

  it('collapses whitespace and cuts to the maximum length', () => {
    expect(fitText('  Stora   salen  ', 150)).toBe('Stora salen');
    expect(fitText('x'.repeat(60), 50)).toHaveLength(50);
    expect(fitText(undefined, 5)).toBe('');
  });

  it('takes the last word as surname', () => {
    expect(splitName('Anna Maria Andersson')).toEqual({ firstName: 'Anna Maria', lastName: 'Andersson' });
    expect(splitName(' Cher ')).toEqual({ firstName: 'Cher', lastName: 'Cher' });
    expect(splitName('')).toEqual({ firstName: '', lastName: '' });
  });
});
