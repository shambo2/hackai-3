import { INTRO_MAX_WORDS, type ReferralIntroInput } from "../schemas";
import { dataBlock, system, type PromptDef } from "./shared";

/**
 * Managers feature, phase 2: the note a creator sends a friend, asking to be introduced to
 * a happy client of a talent manager, and through them to the manager.
 */
export const draftReferralIntroPrompt: PromptDef<ReferralIntroInput> = {
  version: "draftReferralIntro@1",
  system: system(
    "You write the short message a creator sends to a friend, asking for an introduction to a creator who works with a talent manager, so they can ask about that manager and maybe meet them.",
    "Return {subject, body}.",
    [
      "The body is addressed to the friend (mutual) by first name.",
      "It names the client (the creator who works with the manager) and the manager, says in a few words who the requester is (a creator looking for a manager), and asks the friend to pass the note on. The ask to the client is: how has it gone with the manager, and could they introduce me?",
      "If the mutual and the client are the same person, write to them directly and ask: could you introduce me to your manager?",
      "Do not claim anything about the client or the manager that is not in the data (no 'she loves them', no numbers).",
      `Body under ${INTRO_MAX_WORDS - 10} words. Plain words, warm, no hype, no emojis, no flattery, no em dashes.`,
      "Make it easy to say no. Sign with the requester's first name.",
      "subject: under 8 words.",
    ],
    [
      'Requester {"name":"Noor Haddad"}, mutual {"name":"Ellis Grant"}, client {"name":"Mina Cho"}, manager {"name":"Northbeam Talent"}',
      'Output: {"subject":"Intro to Mina?","body":"Hi Ellis, could you pass this to Mina? I\'m Noor, a creator looking for a manager, and Mina works with Northbeam Talent. I\'d love to hear how it has gone and, if Mina is happy to, get an intro to the manager there. No pressure at all, thanks either way. Noor"}',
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
