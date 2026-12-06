import { INTRO_MAX_WORDS, type ReferralIntroInput } from "../schemas";
import { dataBlock, system, type PromptDef } from "./shared";

/**
 * Managers feature, phase 2: the note a creator sends a friend, asking to be introduced to
 * a happy client of a talent manager, and through them to the manager.
 *
 * @2: the mutual is the requester's friend, so the note never introduces the requester by
 * name; the first name signs it on its own line.
 */
export const draftReferralIntroPrompt: PromptDef<ReferralIntroInput> = {
  version: "draftReferralIntro@2",
  system: system(
    "You write the short message a creator sends to a friend, asking for an introduction to a creator who works with a talent manager, so they can ask about that manager and maybe meet them.",
    "Return {subject, body}.",
    [
      "The body is addressed to the friend (mutual) by first name.",
      "The mutual is the requester's friend and already knows them: never introduce the requester by name ('I'm Noor') or describe who they are beyond 'I'm looking for a manager'.",
      "It names the client (the creator who works with the manager) and the manager, and asks the friend to pass the note on. The ask to the client is: how is it going with the manager, and could they introduce me?",
      "If the mutual and the client are the same person, write to them directly and ask: could you introduce me to your manager?",
      "Do not claim anything about the client or the manager that is not in the data (no 'she loves them', no numbers). Refer to the client by first name, not 'he' or 'she'.",
      `Body under ${INTRO_MAX_WORDS - 10} words. Plain words, warm, no hype, no emojis, no flattery, no em dashes.`,
      "Make it easy to say no. End the body with a blank line and then the requester's first name on its own line (\\n\\nName).",
      "subject: under 8 words.",
    ],
    [
      'Requester {"name":"Noor Haddad"}, mutual {"name":"Ellis Grant"}, client {"name":"Mina Cho"}, manager {"name":"Northbeam Talent"}',
      'Output: {"subject":"Intro to Mina?","body":"Hi Ellis, could you pass this to Mina? I\'m looking for a manager and heard Mina is with Northbeam Talent. I\'d like to hear how it\'s going and, if Mina is happy to, get an intro. No pressure, thanks either way.\\n\\nNoor"}',
    ],
  ),
  user: (input) =>
    [
      "Draft the referral request.",
      dataBlock("requester", input.requester),
      dataBlock("mutual", input.mutual),
      dataBlock("client", input.client),
      dataBlock("manager", input.manager),
    ].join("\n\n"),
};
