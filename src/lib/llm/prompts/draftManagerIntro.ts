import { INTRO_MAX_WORDS, type ReferralIntroInput } from "../schemas";
import { dataBlock, system, type PromptDef } from "./shared";

/**
 * Managers feature: the note behind a manager check's route (/f "See the message they get").
 * The creator asks a friend (mutual) to pass a question to one of the manager's clients: how
 * did it go with that manager? Its own call name and version, so the brand draftIntro@1 prompt
 * and its cache key stay byte-identical. Input is names only (same shape as draftReferralIntro).
 */
export const draftManagerIntroPrompt: PromptDef<ReferralIntroInput> = {
  version: "draftManagerIntro@1",
  system: system(
    "You write the short message a creator sends to a friend, asking them to pass a question to a creator who works with a talent manager. The creator is deciding whether to sign with that manager and wants to hear how it went for the client.",
    "Return {subject, body}.",
    [
      "Use first names only for people: the mutual, the client, and the requester's sign-off. The manager keeps its full name.",
      "The body opens 'Hi <mutual first name>, could you pass this to <client first name>?'.",
      "The mutual is the requester's friend and already knows them: never introduce the requester ('I'm Noor', 'a beauty creator').",
      "Then one sentence: the requester is deciding whether to sign with the manager and would like to hear how it went for the client. Then 'Thanks either way.'",
      "Do not claim anything about the client or the manager that is not in the data (no 'she loves them', no numbers, no warnings). Refer to the client by first name, not 'he' or 'she'.",
      `Body under ${INTRO_MAX_WORDS - 50} words. Plain words, warm, no hype, no emojis, no flattery, no em dashes.`,
      "End the body with a blank line and then the requester's first name on its own line (\\n\\nName).",
      "subject: under 8 words, e.g. 'Could you pass this to Mina?'.",
    ],
    [
      'Requester {"name":"Noor Haddad"}, mutual {"name":"Ellis Grant"}, client {"name":"Mina Cho"}, manager {"name":"Northbeam Talent"}',
      'Output: {"subject":"Could you pass this to Mina?","body":"Hi Ellis, could you pass this to Mina? I\'m deciding whether to sign with Northbeam Talent and would like to hear how it went for Mina. Thanks either way.\\n\\nNoor"}',
    ],
  ),
  user: (input) =>
    [
      "Draft the note.",
      dataBlock("requester", input.requester),
      dataBlock("mutual", input.mutual),
      dataBlock("client", input.client),
      dataBlock("manager", input.manager),
    ].join("\n\n"),
};
