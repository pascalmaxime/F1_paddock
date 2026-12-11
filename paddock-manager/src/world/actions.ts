import type { Career, Mail } from '../types';
import { offerHandler, derogationHandler, newTeamHandler } from './fictional';
import { interviewEffect } from './mails';

/** Effets des choix proposés dans les mails */
export const MAIL_HANDLERS: Record<string, (c: Career, m: Mail, choice: string) => void> = {
  offer: offerHandler,
  derogation: derogationHandler,
  newteam: newTeamHandler,
  interview: interviewEffect
};
