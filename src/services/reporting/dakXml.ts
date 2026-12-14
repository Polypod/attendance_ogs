// src/services/reporting/dakXml.ts - DAK file (Digitalt Aktivitetskort, version 2.2)
//
// The format is published by Sveriges Föreningssystem ("DAK-formatet-
// dokumentation-v2.2.pdf") and is what grant systems import for LOK-stöd.
// This module only turns an already gathered document into XML; collecting
// attendance and checking it is DakExportService's job.
//
// Element order follows the documentation's example file, since importers
// validate against an XML schema whose sequences fix the order.
import type { DakSessionType } from '../../models/DakSettings';

export const DAK_VERSION = '2.2';
export const DAK_NAMESPACE = 'http://sverigesforeningssystem.se/importSchema.xsd';

/** Maximum lengths from the DAK documentation. */
export const DAK_LIMITS = {
  id: 50,
  activity: 150,
  venue: 150,
  cardName: 50,
  firstName: 50,
  lastName: 50,
  email: 150,
  mobile: 50,
} as const;

export interface DakMark {
  /** Id in DeltagarRegister or LedarRegister. */
  id: string;
  present: boolean;
  disability?: boolean;
}

export interface DakSession {
  /** Unique, stable code for the session (kod). */
  code: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM:SS */
  startTime: string;
  /** HH:MM:SS */
  stopTime: string;
  /** YYYY-MM-DD, only when the session ends on another day. */
  stopDate?: string;
  activity: string;
  venue: string;
  type: DakSessionType;
  teamSport?: boolean;
  participants: DakMark[];
  leaders: DakMark[];
}

export interface DakCard {
  number: number;
  activity: string;
  venue: string;
  name: string;
  sessions: DakSession[];
}

export interface DakPerson {
  id: string;
  firstName: string;
  lastName: string;
  /** Twelve digits, YYYYMMDDNNNN. */
  personalNumber: string;
}

export interface DakLeader extends DakPerson {
  email?: string;
  mobile?: string;
}

export interface DakDocument {
  municipalityCode: string;
  association: {
    id: string;
    name?: string;
    organisationNumber?: string;
  };
  cards: DakCard[];
  participants: DakPerson[];
  leaders: DakLeader[];
}

/** The counts DAK asks an exporting system to show the user. */
export interface DakCounts {
  sessions: number;
  participantMarks: number;
  presentParticipantMarks: number;
  leaderMarks: number;
}

export const countDak = (document: DakDocument): DakCounts => {
  const counts: DakCounts = {
    sessions: 0,
    participantMarks: 0,
    presentParticipantMarks: 0,
    leaderMarks: 0,
  };

  for (const card of document.cards) {
    for (const session of card.sessions) {
      counts.sessions += 1;
      counts.participantMarks += session.participants.length;
      counts.presentParticipantMarks += session.participants.filter((mark) => mark.present).length;
      counts.leaderMarks += session.leaders.length;
    }
  }

  return counts;
};

// Characters XML 1.0 does not allow at all, even escaped.
// eslint-disable-next-line no-control-regex
const INVALID_XML_CHARS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g;

export const escapeXml = (value: string): string =>
  value
    .replace(INVALID_XML_CHARS, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/** Trim, collapse whitespace and cut to the format's maximum length. */
export const fitText = (value: string | null | undefined, maxLength: number): string =>
  (value ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLength).trim();

/**
 * Split a full name into first and last name: the last word is the surname.
 * Students only have one name field, and the grant systems identify people by
 * personal identity number, so a double surname split wrongly is harmless.
 */
export const splitName = (fullName: string): { firstName: string; lastName: string } => {
  const words = fitText(fullName, 200).split(' ').filter(Boolean);
  if (words.length === 0) return { firstName: '', lastName: '' };
  if (words.length === 1) return { firstName: words[0], lastName: words[0] };
  return {
    firstName: fitText(words.slice(0, -1).join(' '), DAK_LIMITS.firstName),
    lastName: fitText(words[words.length - 1], DAK_LIMITS.lastName),
  };
};

const element = (name: string, value: string): string => `<${name}>${escapeXml(value)}</${name}>`;

const attributes = (values: Record<string, string | undefined>): string =>
  Object.entries(values)
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([name, value]) => ` ${name}="${escapeXml(value as string)}"`)
    .join('');

const markXml = (tag: 'Deltagare' | 'Ledare', mark: DakMark, indent: string): string[] => [
  `${indent}<${tag}${attributes({ id: mark.id })}>`,
  `${indent}  ${element('Handikapp', String(Boolean(mark.disability)))}`,
  `${indent}  ${element('Naervarande', String(mark.present))}`,
  `${indent}</${tag}>`,
];

const sessionXml = (session: DakSession, indent: string): string[] => {
  const lines = [
    `${indent}<Sammankomst${attributes({ kod: session.code, Datum: session.date })}>`,
    `${indent}  ${element('StartTid', session.startTime)}`,
    `${indent}  ${element('StoppTid', session.stopTime)}`,
  ];
  if (session.stopDate && session.stopDate !== session.date) {
    lines.push(`${indent}  ${element('StoppDatum', session.stopDate)}`);
  }
  lines.push(
    `${indent}  ${element('Aktivitet', session.activity)}`,
    `${indent}  ${element('Lokal', session.venue)}`,
    `${indent}  ${element('Typ', session.type)}`,
    `${indent}  ${element('Metod', 'Add')}`
  );
  if (session.teamSport) {
    lines.push(`${indent}  ${element('Lagidrott', 'true')}`);
  }

  lines.push(`${indent}  <DeltagarLista>`);
  for (const mark of session.participants) lines.push(...markXml('Deltagare', mark, `${indent}    `));
  lines.push(`${indent}  </DeltagarLista>`);

  lines.push(`${indent}  <LedarLista>`);
  for (const mark of session.leaders) lines.push(...markXml('Ledare', mark, `${indent}    `));
  lines.push(`${indent}  </LedarLista>`);

  lines.push(`${indent}</Sammankomst>`);
  return lines;
};

export const buildDakXml = (document: DakDocument): string => {
  const lines: string[] = [
    '<?xml version="1.0" encoding="utf-8"?>',
    '<Aktivitetskort xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ' +
      `xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns="${DAK_NAMESPACE}">`,
    `  <Kommun${attributes({ kommunID: document.municipalityCode, version: DAK_VERSION })}>`,
    `    <Foerening${attributes({
      organisationsnummer: document.association.organisationNumber,
      foereningsID: document.association.id,
      foereningsNamn: document.association.name,
    })}>`,
  ];

  for (const card of document.cards) {
    lines.push(
      `      <Naervarokort${attributes({ NaervarokortNummer: String(card.number) })}>`,
      `        ${element('Aktivitet', card.activity)}`,
      `        ${element('Lokal', card.venue)}`,
      `        ${element('NamnPaaKort', card.name)}`,
      '        <Sammankomster>'
    );
    for (const session of card.sessions) lines.push(...sessionXml(session, '          '));
    lines.push('        </Sammankomster>', '      </Naervarokort>');
  }

  lines.push('    </Foerening>', '  </Kommun>', '  <DeltagarRegister>');
  for (const person of document.participants) {
    lines.push(
      `    <Deltagare${attributes({ id: person.id })}>`,
      `      ${element('Foernamn', person.firstName)}`,
      `      ${element('Efternamn', person.lastName)}`,
      `      ${element('Personnummer', person.personalNumber)}`,
      '    </Deltagare>'
    );
  }
  lines.push('  </DeltagarRegister>', '  <LedarRegister>');
  for (const leader of document.leaders) {
    lines.push(
      `    <Ledare${attributes({ id: leader.id })}>`,
      `      ${element('Foernamn', leader.firstName)}`,
      `      ${element('Efternamn', leader.lastName)}`,
      `      ${element('Personnummer', leader.personalNumber)}`
    );
    if (leader.email) lines.push(`      ${element('Epost', leader.email)}`);
    if (leader.mobile) lines.push(`      ${element('MobilNr', leader.mobile)}`);
    lines.push('    </Ledare>');
  }
  lines.push('  </LedarRegister>', '</Aktivitetskort>', '');

  return lines.join('\n');
};
