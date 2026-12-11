// Boîte mail : création des mails et effets des choix
import type { Career, Mail } from '../types';
import { uid } from '../lib/util';
import { applyRep } from './reputation';
import { fiaPresident } from './meta';

export function addMail(c: Career, m: Omit<Mail, 'id' | 'year' | 'round' | 'read' | 'params'> & { params?: Mail['params'] }): Mail {
  const mail: Mail = { id: uid('mail'), year: c.year, round: c.round, read: false, params: {}, ...m } as Mail;
  c.mails.unshift(mail);
  if (c.mails.length > 200) c.mails.length = 200;
  return mail;
}

export function fiaMail(c: Career, subjectKey: string, bodyKey: string, params: Mail['params'] = {}, extra: Partial<Mail> = {}) {
  return addMail(c, { from: fiaPresident(c.year), fromRole: 'role.fiaPresident', kind: 'fia', subjectKey, bodyKey, params, ...extra });
}

export function unreadCount(c: Career): number {
  return c.mails.filter((m) => !m.read).length;
}

/** Applique le choix fait dans un mail. Retourne false si le choix est impossible. */
export function chooseMail(c: Career, mailId: string, choiceId: string, handlers: Record<string, (c: Career, m: Mail, choice: string) => void>): boolean {
  const m = c.mails.find((x) => x.id === mailId);
  if (!m || m.chosen || !m.choices?.some((ch) => ch.id === choiceId)) return false;
  m.chosen = choiceId;
  m.read = true;
  const type = m.action?.type;
  if (type && handlers[type]) handlers[type](c, m, choiceId);
  return true;
}

/** Interview presse après une décision marquante */
export function interviewEffect(c: Career, m: Mail, choice: string) {
  const team = m.teamId;
  if (choice === 'defend') {
    applyRep(c, 'fia', 1.5, 'cause.interviewDefend');
    applyRep(c, 'teams', -1, 'cause.interviewDefend', {}, { team });
  } else if (choice === 'admit') {
    applyRep(c, 'fans', 1.5, 'cause.interviewAdmit');
    applyRep(c, 'fia', -1.5, 'cause.interviewAdmit');
  } else {
    applyRep(c, 'fans', -1, 'cause.interviewNoComment');
  }
}
